// Starts Dream Mode and the archiving on the server, and gives a bot its members for them.
import {
	type Caller,
	type Context,
	type Ctx,
	contribute,
	type FacetHost,
	invalid,
	type PiRoamPrincipal,
	reportError,
	type Self,
	type SessionId,
	sleep,
	type ThingId,
	ThingPlace,
	withAbortSignal,
} from "@earendil-works/pi-roam/v1";
import { callerOfPrincipal, ServerRuntime, serveSelections } from "@earendil-works/pi-roam/v1/server";
import type { BotId, By, CoordinatorId } from "../contract.ts";
import { botsPlugin } from "../plugin.ts";
import { peopleOnly } from "../src/people.ts";
import { attachDreams, attachHeld, givenAt } from "../src/roles.ts";
import { archiveIdle, followRestored } from "./archive.ts";
import { DreamNotes } from "./contract.ts";
import { dream, startDue, TRIES_MAX } from "./dream.ts";
import { DreamNotesStore, serveDreamNotes } from "./notes.ts";
import { AllBots, AllSessions, AllSettings, botsNow, SettingsAnywhere, settingsAt } from "./places.ts";
import { AllMachines, serveSessionPrograms } from "./programs.ts";
import { serveDreamSession } from "./session.ts";
import { DreamStore, serveDreamStore } from "./store.ts";

const LOOK_MS = 60_000;
const ARCHIVE_MS = 10 * 60_000;
const RUN_MS = 10 * 60_000;
const AGAIN_MS = 3_000;

let bell = Promise.withResolvers<void>();
const ring = () => {
	bell.resolve();
	bell = Promise.withResolvers();
};

/** A bot's `dreams` and `dreamNow`. */
export function dreamMembers(
	self: Self<PiRoamPrincipal>,
	{ thing, caller, by, paused }: { thing: BotId | CoordinatorId; caller: Caller; by: By; paused: () => boolean },
) {
	const store = self.get(DreamStore, {});
	const runtime = self.registry(ServerRuntime);
	const id = thing as ThingId;
	return {
		dreams: () => {
			const stored = self.derive([self.liveQuery(store.rows.of, { thing: id }, { first: 1 })], ([{ rows }]) => {
				const { open = null, runs = [] } = rows[0] ?? {};
				return {
					open: open && { id: open.id, startedAt: open.startedAt, sessions: open.sessions },
					runs,
				};
			});
			return self.follow(attachDreams(() => runtime.value.host, { thing, caller, stored }));
		},
		dreamNow: async (ctx: Ctx<PiRoamPrincipal>) => {
			// As the server, from where the bot lives: a caller may hold it from below, and not see the settings.
			const above = await runtime.value.host.root(async (root) => {
				const place = await root.get(ThingPlace, { thing: id });
				return settingsAt(place.workspace.value, root);
			}, ctx);
			if (paused() || above.paused) throw invalid("args", "bots: the bot is paused");
			await store.start({ thing: id, by }, ctx);
			ring();
			return null;
		},
	};
}

export async function dreamGone(thing: string, ctx: Ctx<PiRoamPrincipal>): Promise<void> {
	await (await ctx.get(DreamStore, {})).gone({ thing: thing as ThingId }, ctx);
	await (await ctx.get(DreamNotesStore, {})).gone({ thing: thing as ThingId }, ctx);
}

export function serveDreams(host: FacetHost<PiRoamPrincipal>): void {
	serveDreamStore(host);
	serveDreamNotes(host);
	host.serve(
		DreamNotes,
		({ workspace, thing }, principal, _admitted, self) => {
			const caller = callerOfPrincipal(principal);
			const runtime = self.registry(ServerRuntime);
			const stored = self.liveQuery(self.get(DreamNotesStore, {}).notes.of, { thing }, { first: 1 });
			return {
				notes: self.follow(
					attachHeld(
						() => runtime.value.host,
						stored,
						async ({ rows }, holds, server, live) => {
							const given = (await givenAt(holds, server, workspace, caller, live))?.[thing];
							return given?.ticks.includes("read") === true ? [...(rows[0]?.notes ?? [])] : [];
						},
					),
				),
			};
		},
		peopleOnly,
	);
	serveDreamSession(host);
	serveSessionPrograms(host);
	serveSelections(host, [AllBots, AllSettings, SettingsAnywhere, AllSessions, AllMachines]);
	contribute(host, botsPlugin.id("dream-loop"), (self) => {
		const runtime = self.registry(ServerRuntime);
		const work = <A>(act: (ctx: Ctx<PiRoamPrincipal>) => Promise<A>, live: Context) =>
			runtime.value.host.root(act, live);
		const attempt = async (what: string, act: (ctx: Ctx<PiRoamPrincipal>) => Promise<void>, live: Context) => {
			try {
				await work(act, live);
			} catch (error) {
				live.abortSignal?.throwIfAborted();
				reportError(`bots: ${what}`, error, live);
			}
		};
		self.onLive(async (live) => {
			try {
				await Promise.all([dreaming(live), archiving(live), restoring(live)]);
			} catch (error) {
				if (live.abortSignal?.aborted !== true) throw error;
			}
		});
		async function dreaming(live: Context): Promise<void> {
			for (;;) {
				const rung = bell.promise;
				await attempt("starting the dreams that are due", (ctx) => startDue(Date.now(), ctx), live);
				let cut = false;
				const run = async (ctx: Ctx<PiRoamPrincipal>) => {
					cut = await openRuns(ctx);
				};
				await attempt("dreaming", run, live);
				await Promise.race([rung, sleep(cut ? AGAIN_MS : LOOK_MS, live)]);
			}
		}
		/** One after the other; answers whether one was cut off and stays open. */
		async function openRuns(ctx: Ctx<PiRoamPrincipal>): Promise<boolean> {
			const store = await ctx.get(DreamStore, {});
			const { items } = await store.rows.open.page({}, 100, ctx);
			let cut = false;
			for (const { thing, open, read } of items) {
				const run = await store.begin({ thing, id: open!.id }, ctx);
				if (run === null) continue;
				const end = (error: string) =>
					store.finish({ thing, id: run.id, sessions: run.sessions, tokens: 0, error, read: [] }, ctx);
				if (run.tries > TRIES_MAX) {
					await end("it was cut off too often");
					continue;
				}
				const signal = AbortSignal.any([
					AbortSignal.timeout(RUN_MS),
					...(ctx.abortSignal === undefined ? [] : [ctx.abortSignal]),
				]);
				try {
					await work(
						async (inner) => {
							const bot = (await botsNow(inner)).find((one) => one.thing === thing);
							if (bot === undefined) await dreamGone(thing, inner);
							else await dream(bot, run, read, inner);
						},
						withAbortSignal(signal, ctx),
					);
				} catch (error) {
					ctx.abortSignal?.throwIfAborted();
					if (run.tries === TRIES_MAX) await end((error as Error).message);
					else cut = true;
				}
			}
			return cut;
		}
		async function restoring(live: Context): Promise<void> {
			const known = {};
			for (;;) {
				await attempt("following restored sessions", (ctx) => followRestored(known, ctx), live);
				await sleep(AGAIN_MS, live);
			}
		}
		async function archiving(live: Context): Promise<void> {
			const asked = new Map<SessionId, number>();
			for (;;) {
				await attempt("archiving idle sessions", (ctx) => archiveIdle(Date.now(), asked, ctx), live);
				await sleep(ARCHIVE_MS, live);
			}
		}
	});
}
