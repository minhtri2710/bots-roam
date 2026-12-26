// The reminder on the server: its loop, and what each person sees and sets of their own.
import { contribute, type FacetHost, type PiRoamPrincipal, reportError, sleep } from "@earendil-works/pi-roam/v1";
import { callerOfPrincipal, PersonsRemoved, ServerRuntime } from "@earendil-works/pi-roam/v1/server";
import { botsPlugin } from "../plugin.ts";
import { peopleOnly } from "../src/people.ts";
import { EVERY } from "../src/store.ts";
import { refused } from "../src/stored.ts";
import { RemindMe } from "./contract.ts";
import { remindAll } from "./remind.ts";
import { RemindStore, serveRemindStore } from "./store.ts";

const TICK_MS = 60_000;

export function serveRemind(host: FacetHost<PiRoamPrincipal>): void {
	serveRemindStore(host);
	host.serve(
		RemindMe,
		(_params, principal, _admitted, self) => {
			const caller = callerOfPrincipal(principal);
			if (caller.kind !== "person") throw refused(new Error("people only"));
			const { person } = caller;
			const store = self.get(RemindStore, {});
			const who = self.liveQuery(store.who.of, { person }, { first: 1 });
			const open = self.liveQuery(store.told.open, { person }, { first: EVERY });
			return {
				hours: self.derive([who], ([{ rows }]) => rows[0]?.hours ?? 0),
				requests: self.derive([who, open], ([{ rows }, told]) =>
					rows[0] === undefined || rows[0].hushed ? [] : told.rows.map(({ request }) => request),
				),
				set: ({ hours }, ctx) => store.set({ person, hours }, ctx),
				close: ({ requests }, ctx) => store.close({ person, requests }, ctx),
			};
		},
		peopleOnly,
	);
	contribute(host, botsPlugin.id("remind"), (part) => {
		const runtime = part.registry(ServerRuntime);
		const store = part.get(RemindStore, {});
		part.contribute(PersonsRemoved, async (persons, context) => {
			await store.gone({ persons: [...persons] }, context);
		});
		part.onLive(async (live) => {
			while (live.abortSignal?.aborted !== true) {
				try {
					const server = runtime.value.host;
					await server.root((ctx) => remindAll(Date.now(), server, ctx), live);
				} catch (error) {
					if (live.abortSignal?.aborted) return;
					reportError("bots: reminding people", error, live);
				}
				await sleep(TICK_MS, live).catch(() => undefined);
			}
		});
	});
}
