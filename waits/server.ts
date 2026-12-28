// Waits on the server: a coordinator's members for them. The looks' loop takes them on.
import {
	type Caller,
	type Ctx,
	type EpochMs,
	epochNow,
	type FacetHost,
	type Host,
	invalid,
	type PiRoamPrincipal,
	type Self,
	type SessionId,
	type Static,
	type Watchable,
	Workspace,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { ServerRuntime } from "@earendil-works/pi-roam/v1/server";
import type { CoordinatorId } from "../contract.ts";
import { isPaused } from "../dream/dream.ts";
import type { Bot } from "../dream/places.ts";
import { NUMBER } from "../gate/look.ts";
import { holds, homeOf, isSeen } from "../jobs/follow.ts";
import { attachHeld, givenAt } from "../src/roles.ts";
import type { WAIT_FOR, Wait, WaitAnswer } from "./contract.ts";
import { EVERY_MS, findNow, isHeldAt, mayShow, noteTitle } from "./follow.ts";
import { serveWaitStore, type WaitRow, WaitStore } from "./store.ts";
import { endText } from "./text.ts";
import { serveWaitWork } from "./work.ts";

type Call = Ctx<PiRoamPrincipal>;
type Runtime = Watchable<{ readonly host: Pick<Host<PiRoamPrincipal>, "root" | "hold"> }>;
type Ask = { project: WorkspaceId; what: (typeof WAIT_FOR)[number]; ref: string; hours: number };

/** More than one coordinator makes in two days. */
const SHOWN = 100;
/** How soon an open page leaves out the title of what a session with a calendar's mark waits for. */
const PAGE_MS = 5_000;
const refused = (text: string) => invalid("args", `bots: ${text}`);

export function serveWaits(host: FacetHost<PiRoamPrincipal>): void {
	serveWaitStore(host);
	serveWaitWork(host);
}

/** A coordinator's; `reader` answers the calling session, or refuses one that didn't take it on. */
export function waitsMembers(
	self: Self<PiRoamPrincipal>,
	{ thing, caller, reader }: { thing: CoordinatorId; caller: Caller; reader: () => SessionId },
) {
	const store = self.get(WaitStore, {});
	const runtime = self.registry(ServerRuntime) as unknown as Runtime;
	return {
		waits: () =>
			self.follow(
				attachHeld<{ rows: WaitRow[] }, Wait[]>(
					() => runtime.value.host,
					self.liveQuery(store.waits.of, { coordinator: thing }, { first: SHOWN }),
					async ({ rows }, held, server, live) => {
						const seen: Wait[] = [];
						for (const row of rows) {
							const { id, project, projectName, what, ref, state, until, broken } = row;
							if (row.told || state === "cancelled") continue;
							const at = await givenAt(held, server, project, caller, live);
							if (at === undefined || !Object.hasOwn(at, project)) continue;
							const isNamed = await runtime.value.host.root((root) => mayShow(row, root), live);
							const title = isNamed ? row.title : "";
							seen.push({ id, project, projectName, what, ref, title, state, until, broken });
						}
						return seen;
					},
					PAGE_MS,
				),
			),
		cancelWait: async ({ wait }: { wait: string }, ctx: Call) => {
			if (caller.kind === "agent") throw refused("a person does this");
			if (!(await store.cancel({ coordinator: thing, id: wait }, ctx)))
				throw refused("there is no such wait any more: it is over, and its coordinator is told");
			return null;
		},
		waitFor: async ({ project, what, ref, hours }: Ask, ctx: Call): Promise<Static<typeof WaitAnswer>> =>
			runtime.value.host.root(async (root) => {
				const asker = reader();
				if (!(await holds({ coordinator: thing, asker }, root)))
					throw refused("this session no longer has the coordinator");
				if (what !== "job" && !NUMBER.test(ref)) throw refused(`${what} takes its number alone`);
				if (!(await isSeen({ coordinator: thing, project, session: null }, root)))
					throw refused("there is no such project here: take one from list");
				const workspace = (await homeOf(thing, root))!;
				const me = { thing, coordinator: true, workspace, name: "" } as unknown as Bot;
				if ((await isPaused(me, root)) || (await isHeldAt(project, root)))
					throw refused("the bot or the coordinator is paused: only a person changes that");
				const ask = { coordinator: thing, project, what, ref };
				const found = await findNow(ask, root);
				if (found === null) throw refused("there is no such job in this project: take one from jobs");
				const { how, broken, ...named } = found;
				if (broken !== "") return { state: "no", text: broken };
				if (how !== "" && what === "job") await noteTitle(asker, ref, root);
				if (how !== "")
					return { state: "already", text: endText({ ...ask, ...named, how, state: "met", broken: "" }) };
				const projectName = (await root.get(Workspace, { workspace: project })).info.value.name;
				const madeAt = epochNow();
				const { until } = await store.add(
					{
						...{ ...ask, ...named, asker, projectName, madeAt },
						until: (madeAt + hours * 3_600_000) as EpochMs,
						due: (madeAt + EVERY_MS) as EpochMs,
					},
					root,
				);
				return { state: "waiting", text: `You are told once, by ${new Date(until).toISOString()} at the latest.` };
			}, ctx),
	};
}
