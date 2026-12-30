// Notices on the server: a person's own devices, the loop that sends, and the service worker's file.
import { createHash } from "node:crypto";
import {
	allow,
	type Context,
	type Ctx,
	constant,
	contribute,
	deny,
	type FacetHost,
	invalid,
	type PiRoamPrincipal,
	reportError,
	sleep,
} from "@earendil-works/pi-roam/v1";
import { Http, PersonsRemoved, ServerRuntime } from "@earendil-works/pi-roam/v1/server";
import { botsPlugin } from "../plugin.ts";
import { peopleOnly } from "../src/people.ts";
import { DEVICES_MAX, MyNotices, OnScreen } from "./contract.ts";
import { messages } from "./messages.ts";
import { pushAddress } from "./push/address.ts";
import { validKeys } from "./push/encrypt.ts";
import { NoticeStore, serveNoticeStore } from "./store.ts";
import { NoticeWork, serveNoticeWork } from "./work.ts";
import { WORKER_PATH, WORKER_SOURCE } from "./worker-file.ts";

const TICK_MS = 15_000;

/** The sign-in a call comes from, without which nothing would end the device's notices, and its page's address. */
function from(ctx: Ctx<PiRoamPrincipal>): { signIn: string; contact: string } {
	const { principal } = ctx;
	if (principal?.kind !== "person" || principal.signIn === undefined)
		throw invalid("args", "bots: notices need a sign-in of Pi's own", { message: messages.message("noSignIn") });
	return { signIn: principal.signIn, contact: ctx.admittedOrigin ?? "" };
}

export function serveNotices(host: FacetHost<PiRoamPrincipal>): void {
	serveNoticeStore(host);
	serveNoticeWork(host);
	host.serve(OnScreen, () => ({}), peopleOnly);
	host.serve(
		MyNotices,
		(_params, _principal, { person }, self) => {
			const store = self.get(NoticeStore, {});
			const work = self.get(NoticeWork, {});
			const devices = self.liveQuery(store.devices.of, { person }, { first: DEVICES_MAX });
			const details = self.liveQuery(store.details.of, { person }, { first: 1 });
			const every = self.liveQuery(store.everySince.of, { person }, { first: 1 });
			return {
				devices: self.derive([devices], ([{ rows }]) =>
					rows.map(({ device, name, endpoint, addedAt, problem }) => ({
						...{ device, name, addedAt, problem },
						mark: createHash("sha256").update(endpoint).digest("base64url"),
					})),
				),
				details: self.derive([details], ([{ rows }]) => rows[0] ?? false),
				every: self.derive([every], ([{ rows }]) => rows.length > 0),
				key: (_args, ctx) => work.publicKey({}, ctx),
				add: ({ endpoint, p256dh, auth, name }, ctx) => {
					if (pushAddress(endpoint) === undefined)
						throw invalid("args", "bots: not the address of a push service", {
							message: messages.message("badService"),
						});
					if (!validKeys({ p256dh, auth })) throw invalid("args", "bots: not a subscription's keys");
					return store.add({ person, endpoint, p256dh, auth, name, ...from(ctx) }, ctx);
				},
				here: ({ endpoint }, ctx) => store.here({ person, endpoint, ...from(ctx) }, ctx),
				remove: ({ device }, ctx) => store.remove({ person, device }, ctx),
				test: ({ device }, ctx) => work.test({ person, device }, ctx),
				showDetails: ({ details }, ctx) => store.showDetails({ person, details }, ctx),
				tellEvery: ({ every }, ctx) => store.tellEvery({ person, every }, ctx),
				saw: async ({ keys }, ctx) => {
					// Nobody is told anything without a device, so nothing need be kept.
					if (devices.value.rows.length === 0) return null;
					await work.seen({ person, keys }, ctx);
					return store.tell({ person, keys, at: Date.now() as never, sent: false }, ctx);
				},
			};
		},
		{
			admit: (_params, principal) =>
				constant(principal.kind === "person" ? allow({ person: principal.person }) : deny("bots: people only")),
		},
	);
	contribute(host, botsPlugin.id("notice-loop"), (self) => {
		const store = self.get(NoticeStore, {});
		const work = self.get(NoticeWork, {});
		const runtime = self.registry(ServerRuntime);
		self.contribute(PersonsRemoved, async (persons, ctx) => {
			await store.forget({ persons: [...persons] }, ctx);
		});
		const source = new TextEncoder().encode(WORKER_SOURCE);
		self.contribute(Http, {
			routes: {
				// Public: a browser fetches a worker without the page's sign-in, and it holds nothing private. As a download: a
				// worker served to be shown gets a sandbox that takes its windows away.
				[`GET ${WORKER_PATH}`]: {
					public: true,
					handler: async () => ({
						kind: "bytes",
						mime: "text/javascript; charset=utf-8",
						size: source.length,
						read: async (offset, length) => source.slice(offset, offset + length),
						download: "worker.js",
						headers: { "Cache-Control": "no-cache" },
					}),
				},
			},
		});
		self.onLive(async (live) => {
			try {
				await telling(live);
			} catch (error) {
				if (live.abortSignal?.aborted !== true) throw error;
			}
		});
		async function telling(live: Context): Promise<void> {
			for (;;) {
				try {
					await runtime.value.host.root((ctx) => work.step({ now: Date.now() }, ctx), live);
				} catch (error) {
					live.abortSignal?.throwIfAborted();
					reportError("bots: looking for what to tell", error, live);
				}
				await sleep(TICK_MS, live);
			}
		}
	});
}
