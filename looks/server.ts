// Looks on the server: the loop, and a coordinator's members for them.
import {
	type Caller,
	type Context,
	type Ctx,
	contribute,
	type FacetHost,
	type Host,
	invalid,
	type PiRoamPrincipal,
	type RequestId,
	reportError,
	type Self,
	type SessionId,
	type Static,
	sleep,
	ThingPlace,
	type Watchable,
	type WorkspaceId,
	withCancel,
} from "@earendil-works/pi-roam/v1";
import { ServerRuntime } from "@earendil-works/pi-roam/v1/server";
import { clearLeft } from "../calendar/left.ts";
import { BotProjects, type CoordinatorId } from "../contract.ts";
import { heldBot, rowsOf } from "../dream/places.ts";
import { answered, holds, isSeen } from "../jobs/follow.ts";
import { botsPlugin } from "../plugin.ts";
import { attachHeld, givenAt } from "../src/roles.ts";
import { followWaits } from "../waits/follow.ts";
import { WaitStore } from "../waits/store.ts";
import type { Looks, Mute } from "./contract.ts";
import { look } from "./look.ts";
import { askPerson, followMatters } from "./matters.ts";
import { spentOf } from "./spent.ts";
import { LookStore, serveLookStore } from "./store.ts";
import { serveLookWork } from "./work.ts";

type Call = Ctx<PiRoamPrincipal>;
type Runtime = Watchable<{ readonly host: Pick<Host<PiRoamPrincipal>, "root" | "hold"> }>;

const TICK_MS = 30_000;
/** A page shows this many projects and wakes. */
const SHOWN = 200;

let bell = Promise.withResolvers<void>();
/** Has the loop look at once, as after a new question: it follows the answers of those it knows. */
export const ring = () => {
	bell.resolve();
	bell = Promise.withResolvers();
};
const refused = (text: string) => invalid("args", `bots: ${text}`);

export function serveLooks(host: FacetHost<PiRoamPrincipal>): void {
	serveLookStore(host);
	serveLookWork(host);
	contribute(host, botsPlugin.id("look-loop"), (part) => {
		const runtime = part.registry(ServerRuntime);
		part.onLive(async (live) => {
			try {
				await looking(live);
			} catch (error) {
				if (live.abortSignal?.aborted !== true) throw error;
			}
		});
		async function looking(live: Context): Promise<void> {
			const attempt = async (what: string, act: (ctx: Call) => Promise<void>) => {
				try {
					await runtime.value.host.root(act, live);
				} catch (error) {
					live.abortSignal?.throwIfAborted();
					reportError(`bots: ${what}`, error, live);
				}
			};
			for (;;) {
				const rung = bell.promise;
				let waiting: RequestId[] = [];
				await attempt("following what coordinators asked", async (ctx) => {
					waiting = await followMatters(ctx);
				});
				await attempt("looking at the projects", (ctx) => look(Date.now(), ctx));
				await attempt("following what coordinators wait for", (ctx) => followWaits(Date.now(), ctx));
				await attempt("clearing the marks of deleted sessions", clearLeft);
				const { context, cancel } = withCancel(live);
				const answer = (request: RequestId) =>
					runtime.value.host.root((ctx) => answered(request, ctx), context).catch(() => sleep(TICK_MS, context));
				await Promise.race([rung, sleep(TICK_MS, context), ...waiting.map(answer)]);
				cancel();
			}
		}
	});
}

/** A coordinator's; `reader` answers the calling session, or refuses one that didn't take it on. */
export function looksMembers(
	self: Self<PiRoamPrincipal>,
	{ thing, caller, reader }: { thing: CoordinatorId; caller: Caller; reader: () => SessionId },
) {
	const store = self.get(LookStore, {});
	const waiting = self.get(WaitStore, {});
	const runtime = self.registry(ServerRuntime) as unknown as Runtime;
	const whose = { coordinator: thing };
	return {
		looks: () => {
			const all = self.derive(
				[
					self.liveQuery(store.looks.of, whose, { first: SHOWN }),
					self.liveQuery(store.rounds.of, whose, { first: 1 }),
					self.liveQuery(store.wakes.of, whose, { first: SHOWN }),
					self.liveQuery(waiting.waits.of, whose, { first: SHOWN }),
				],
				([looks, rounds, wakes, waits]) => ({
					looks: looks.rows,
					next: rounds.rows[0]?.next ?? null,
					spent: { wakes: wakes.rows, waits: waits.rows },
				}),
			);
			return self.follow(
				attachHeld<typeof all.value, Looks>(
					() => runtime.value.host,
					all,
					async ({ looks, next, spent }, held, server, live) => {
						const seen: typeof looks = [];
						for (const row of looks) {
							const at = await givenAt(held, server, row.project, caller, live);
							if (at !== undefined && Object.hasOwn(at, row.project)) seen.push(row);
						}
						return {
							next,
							wakes: spentOf(spent, Date.now()),
							held: seen.reduce((sum, row) => sum + (row.muted ? 0 : row.held.length), 0),
							projects: seen
								.map(({ project, name, last, broken, muted }) => ({ project, name, last, broken, muted }))
								.sort((a, b) => a.name.localeCompare(b.name)),
						};
					},
				),
			);
		},
		mute: async ({ project, muted }: Static<typeof Mute>, ctx: Call) => {
			if (caller.kind === "agent") throw refused("a person does this");
			return runtime.value.host.root(async (root) => {
				const home = (await root.get(ThingPlace, { thing: thing as never })).workspace.value;
				const found = (await rowsOf(BotProjects.name, home, root)).find(({ row }) => row === project);
				if (found === undefined || !(await isSeen({ coordinator: thing, project, session: null }, root)))
					throw refused("there is no such project here");
				return store.mute({ coordinator: thing, project: project as WorkspaceId, muted, name: found.name }, root);
			}, ctx);
		},
		askPerson: async (ask: Parameters<typeof askPerson>[1], ctx: Call) =>
			runtime.value.host.root(async (root) => {
				const asker = reader();
				if (!(await holds({ coordinator: thing, asker }, root)))
					throw refused("this session no longer has the coordinator");
				const workspace = (await root.get(ThingPlace, { thing: thing as never })).workspace.value;
				const me = { thing: thing as never, coordinator: true, workspace, name: "" };
				const name = (await heldBot(me, root)).name.value;
				const said = await askPerson({ coordinator: thing, name, asker }, ask, root);
				ring();
				return said;
			}, ctx),
	};
}

/** Forgets what is stored of a deleted coordinator. Safe to repeat. */
export async function looksGone(coordinator: CoordinatorId, ctx: Call): Promise<void> {
	await (await ctx.get(LookStore, {})).gone({ coordinator }, ctx);
	await (await ctx.get(WaitStore, {})).gone({ coordinator }, ctx);
}
