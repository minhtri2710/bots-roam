// Adapted from Alerts by Jan Bureš, MIT (https://github.com/jan-bures/pi-roam-plugins, b8b2aee): THIRD_PARTY_NOTICES.md.
// One push message sent to one browser's push service (RFC 8030).

import { request } from "node:https";
import { publicLookup, pushAddress } from "./address.ts";
import { encrypt, type PushKeys } from "./encrypt.ts";

const ANSWER_MS = 10_000;

/** Where a message goes. `contact` is this Pi's address as that browser opened it. */
export type Subscription = PushKeys & { readonly endpoint: string; readonly contact: string };

/**
 * What came of a push: taken by the service, `gone` (the browser no longer has the subscription), or failed, `why` a
 * status or a system's code, never the address.
 */
export type Pushed =
	| { readonly kind: "sent" }
	| { readonly kind: "gone" }
	| { readonly kind: "failed"; readonly why: string };

export type Post = (
	url: URL,
	body: Buffer,
	headers: Readonly<Record<string, string>>,
	signal?: AbortSignal,
) => Promise<number>;

/** Sends `body` and answers the status. A redirect isn't followed. */
export const post: Post = (url, body, headers, signal) =>
	new Promise((resolve, reject) => {
		const timeout = AbortSignal.timeout(ANSWER_MS);
		const sent = request(
			url,
			{
				method: "POST",
				// Its own connection each time: a kept one would skip the lookup's check.
				agent: false,
				lookup: publicLookup,
				signal: signal === undefined ? timeout : AbortSignal.any([signal, timeout]),
				headers: { ...headers, "Content-Length": body.length },
			},
			(response) => {
				response.resume();
				response.on("error", () => {});
				resolve(response.statusCode ?? 0);
			},
		);
		sent.on("error", reject);
		sent.end(body);
	});

type Sending = {
	readonly keepS: number;
	readonly sign: (url: URL, contact: string) => string;
	readonly by: Post;
	readonly signal?: AbortSignal;
};

/** Sends `payload` to `to` with `by`; the service keeps it `keepS` seconds for a browser that is offline. */
export async function push(to: Subscription, payload: string, { keepS, sign, by, signal }: Sending): Promise<Pushed> {
	const url = pushAddress(to.endpoint);
	if (url === undefined) return { kind: "failed", why: "address" };
	let status: number;
	try {
		const headers = {
			Authorization: sign(url, to.contact),
			"Content-Encoding": "aes128gcm",
			"Content-Type": "application/octet-stream",
			TTL: String(keepS),
			// A phone asleep shows it now, not at its next wake.
			Urgency: "high",
		};
		status = await by(url, encrypt(Buffer.from(payload), to), headers, signal);
	} catch (error) {
		return { kind: "failed", why: codeOf(error) };
	}
	if (status >= 200 && status < 300) return { kind: "sent" };
	return status === 404 || status === 410 ? { kind: "gone" } : { kind: "failed", why: String(status) };
}

function codeOf(error: unknown): string {
	if (!(error instanceof Error)) return "error";
	if (error.name === "TimeoutError") return "timeout";
	return "code" in error && typeof error.code === "string" ? error.code : error.name;
}
