// Adapted from Alerts by Jan Bureš, MIT (https://github.com/jan-bures/pi-roam-plugins, b8b2aee): THIRD_PARTY_NOTICES.md.
// The server's identity to push services (VAPID, RFC 8292): a P-256 key made once. Browsers bind a subscription to its
// public half, so only this Pi can push to them.

import { createPrivateKey, generateKeyPairSync, type KeyObject, sign } from "node:crypto";

/** How long a signed header is good for (the RFC allows a day at most), and is used: Apple wants no new one each time. */
const LASTS_MS = 12 * 3_600_000;
const USED_MS = 6 * 3_600_000;
const KEPT_MAX = 100;

/** A key ready to sign with, and its public half as browsers take it (`applicationServerKey`), base64url. */
export type VapidKey = { readonly privateKey: KeyObject; readonly publicKey: string };

/** A new key's private half as stored: its JWK as JSON. */
export function newVapidJwk(): string {
	return JSON.stringify(generateKeyPairSync("ec", { namedCurve: "P-256" }).privateKey.export({ format: "jwk" }));
}

/** The key whose stored JWK is `text`. */
export function vapidKey(text: string): VapidKey {
	const jwk = JSON.parse(text) as { x: string; y: string };
	const point = Buffer.concat([Buffer.from([4]), Buffer.from(jwk.x, "base64url"), Buffer.from(jwk.y, "base64url")]);
	return { privateKey: createPrivateKey({ key: jwk, format: "jwk" }), publicKey: point.toString("base64url") };
}

/**
 * Makes the `Authorization` header for a push to `endpoint` at `now` (ms). `contact`, this Pi's https address, is whom a
 * push service may turn to; one without https is left out, as services refuse it.
 */
export function vapidSigner(key: VapidKey): (endpoint: URL, contact: string, now: number) => string {
	const made = new Map<string, { readonly header: string; readonly at: number }>();
	return (endpoint, contact, now) => {
		const id = `${endpoint.origin} ${contact}`;
		const last = made.get(id);
		if (last !== undefined && now >= last.at && now - last.at < USED_MS) return last.header;
		const claims = {
			aud: endpoint.origin,
			exp: Math.floor((now + LASTS_MS) / 1000),
			...(contact.startsWith("https://") ? { sub: contact } : {}),
		};
		const body = `${encoded({ typ: "JWT", alg: "ES256" })}.${encoded(claims)}`;
		const signature = sign("sha256", Buffer.from(body), { key: key.privateKey, dsaEncoding: "ieee-p1363" });
		const header = `vapid t=${body}.${signature.toString("base64url")}, k=${key.publicKey}`;
		if (made.size >= KEPT_MAX) made.clear();
		made.set(id, { header, at: now });
		return header;
	};
}

function encoded(value: object): string {
	return Buffer.from(JSON.stringify(value)).toString("base64url");
}
