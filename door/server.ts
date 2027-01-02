// The door's lists on the server, each as its reader may see it: the coordinators to talk to, and the jobs of all projects.
import {
	type Caller,
	type Context,
	constant,
	contribute,
	type EpochMs,
	epochNow,
	type FacetHost,
	idOf,
	type ListOf,
	PI_WORKSPACE,
	type PiRoamPrincipal,
	SelectionList,
	type SelectionRow,
	until,
	type Watchable,
	Workspace,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { callerOfPrincipal, ServerRuntime, serveSelections } from "@earendil-works/pi-roam/v1/server";
import { Preferences } from "@earendil-works/pi-roam/v1/server/preferences";
import { marksOf } from "../calendar/mark.ts";
import { CoordinatorKind } from "../contract.ts";
import { FailuresSeen } from "../jobs/contract.ts";
import { attachJobs } from "../jobs/server.ts";
import { type JobRow, JobStore } from "../jobs/store.ts";
import { botsPlugin } from "../plugin.ts";
import { RailArrangement } from "../rail/contract.ts";
import { peopleOnly } from "../src/people.ts";
import { attachHeld, givenAt, type Server } from "../src/roles.ts";
import { EVERY } from "../src/store.ts";
import { Picked, type Talk, Talks, Today } from "./contract.ts";

type Runtime = Watchable<{ readonly host: Server }>;
const DAY_MS = 86_400_000;
const AT_WORK: readonly JobRow["state"][] = ["opening", "running", "waiting", "stopping"];

const Coordinators = botsPlugin.selection("all-coordinators", {
	kinds: [CoordinatorKind],
	depth: "below",
	sort: [{ by: "name", dir: "asc" }],
});

const attachTalks = (host: () => Server, caller: Caller) => {
	/** The next page of the list held now. */
	let more: (live: Context) => Promise<ListOf<SelectionRow>>;
	return attachHeld<null, Talk[]>(host, constant(null), async (_none, held, server, live) => {
		let list = await held.read("coordinators", () => {
			const params = { screen: botsPlugin.id("door"), selection: Coordinators.name, workspace: PI_WORKSPACE };
			const ref = server.hold(SelectionList, params, live);
			more = async (ctx) => {
				const had = ref.list.value.rows.length;
				await ref.more(ctx);
				return until(ref.list, ({ rows, moreAfter }) => rows.length > had || !moreAfter, ctx);
			};
			return { ref, member: () => ref.list };
		});
		while (list?.moreAfter) list = await more!(live);
		const talks: Talk[] = [];
		for (const row of list?.rows ?? []) {
			const coordinator = idOf(CoordinatorKind, { kind: row.kind, thing: row.row as never })!;
			const home = row.parent as WorkspaceId;
			const seenAt = async (place: WorkspaceId) => {
				const at = await givenAt(held, server, place, caller, live);
				return at !== undefined && Object.hasOwn(at, place) && Object.hasOwn(at, coordinator);
			};
			const sessions = await held.read(`sessions:${coordinator}`, () => {
				const ref = server.hold(CoordinatorKind.contract, { workspace: home, thing: coordinator }, live);
				return { ref, member: () => withTicks(ref, "read")!.sessions };
			});
			const atHome = await seenAt(home);
			const one = { coordinator, name: row.name };
			let shown = false;
			for (const session of sessions ?? []) {
				const place = session as unknown as WorkspaceId;
				if (!(await seenAt(place))) continue;
				const info = await held.read(`info:${session}`, () => {
					const ref = server.hold(Workspace, { workspace: place }, live);
					return { ref, member: () => ref.info };
				});
				if (info === undefined) continue;
				shown = true;
				talks.push({ ...one, place: atHome ? home : place, session, sessionName: info.name });
			}
			if (!shown && atHome) talks.push({ ...one, place: home, session: null, sessionName: "" });
		}
		return talks;
	});
};

export function serveDoor(host: FacetHost<PiRoamPrincipal>): void {
	serveSelections(host, [Coordinators]);
	contribute(host, botsPlugin.id("door-preference"), (self) =>
		self.contribute(Preferences, [Picked, RailArrangement, FailuresSeen]),
	);
	host.serve(
		Talks,
		(_params, principal, _admitted, own) => {
			const runtime = own.registry(ServerRuntime) as unknown as Runtime;
			return { talks: own.follow(attachTalks(() => runtime.value.host, callerOfPrincipal(principal))) };
		},
		peopleOnly,
	);
	host.serve(
		Today,
		(_params, principal, _admitted, own) => {
			const caller = callerOfPrincipal(principal);
			const runtime = own.registry(ServerRuntime) as unknown as Runtime;
			const server = () => runtime.value.host;
			const { jobs } = own.get(JobStore, {});
			const marks = marksOf(own);
			const open = own.liveQuery(jobs.open, {}, { first: EVERY });
			const since = (epochNow() - DAY_MS) as EpochMs;
			const closed = own.liveQuery(jobs.closedSince, { since }, { first: EVERY });
			const working = own.derive([open], ([{ rows }]) =>
				rows.filter(({ state }) => AT_WORK.includes(state)).sort((a, b) => b.changedAt - a.changedAt),
			);
			const done = own.derive([closed], ([{ rows }]) => rows);
			return {
				running: own.follow(attachJobs(server as never, caller, working, false, marks)),
				done: own.follow(attachJobs(server as never, caller, done, false, marks)),
			};
		},
		peopleOnly,
	);
}
