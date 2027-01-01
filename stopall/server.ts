// "Stop all work" on the server. Pressing it only writes it down, with whom it pauses; the loop here ends the jobs from
// what is stored, so a server that stops anywhere goes on with it.
import {
	type Caller,
	type Context,
	type Ctx,
	contribute,
	type EpochMs,
	epochNow,
	type FacetHost,
	type Host,
	type PersonId,
	type PiRoamPrincipal,
	reportError,
	type SessionId,
	sleep,
	type ThingId,
	type Watchable,
	Workspace,
	type WorkspaceId,
	withCancel,
} from "@earendil-works/pi-roam/v1";
import { admitOwner, callerOfPrincipal, ServerRuntime } from "@earendil-works/pi-roam/v1/server";
import { marksOf, mayStandOutside } from "../calendar/mark.ts";
import { botsNow, rowNow, sessionsOf } from "../dream/places.ts";
import { SessionPrograms } from "../dream/programs.ts";
import { endStopped, endWork, isEndingIn, mayEdit, stopStep } from "../jobs/follow.ts";
import { allOf, type JobRow, JobStore } from "../jobs/store.ts";
import { wordsOf } from "../jobs/words.ts";
import { botsPlugin } from "../plugin.ts";
import { attachHeld, givenAt } from "../src/roles.ts";
import { EVERY } from "../src/store.ts";
import { StopAll, type StopShown } from "./contract.ts";
import { hasEnded, isOf, type Stop, StopStore, serveStopStore, stopNow } from "./store.ts";
import { endUses } from "./uses.ts";

type Call = Ctx<PiRoamPrincipal>;
type Runtime = Watchable<{ readonly host: Pick<Host<PiRoamPrincipal>, "root" | "hold"> }>;
type Stored = [Stop | null, JobRow[]];

const PAGE = 100;
const BUSY_MS = 2_000;
const SLOW_MS = 10_000;
const LOOK_MS = 60_000;
const GOES_ON: readonly JobRow["state"][] = ["opening", "running", "waiting"];
const AT_WORK: readonly JobRow["state"][] = [...GOES_ON, "stopping"];

let bell = Promise.withResolvers<void>();
const ring = () => {
	bell.resolve();
	bell = Promise.withResolvers();
};

/** The stop as `caller` may see it: nothing is named that they may not open. */
const attachStop = (
	host: () => Runtime["value"]["host"],
	caller: Caller,
	stored: Watchable<Stored>,
	marks: Watchable<unknown>,
) =>
	attachHeld<Stored, StopShown | null>(
		host,
		stored,
		async ([stop, open], held, server, live) => {
			if (stop === null) return null;
			const sees = async (place: WorkspaceId) =>
				Object.hasOwn((await givenAt(held, server, place, caller, live)) ?? {}, place);
			const named = async (rows: readonly JobRow[]) => {
				const jobs: StopShown["ending"] = [];
				for (const row of rows) {
					const { id, project, projectName, session, state, left } = row;
					if (!(await sees(project))) continue;
					const still = state === "stopping" ? left : (stop.left.find(({ job }) => job === id)?.left ?? "");
					// Said in the session, as the agents there name themselves.
					const opens =
						still !== "" &&
						session !== null &&
						(await sees(session as unknown as WorkspaceId)) &&
						(await host().root((root) => mayStandOutside(session, root), live));
					const { title } = await host().root((root) => wordsOf(row, root), live);
					jobs.push({ job: id, title, projectName, left: opens ? still : "" });
				}
				return jobs;
			};
			const its = open.filter(({ id }) => stop.jobs?.includes(id));
			const atWork: StopShown["atWork"] = [];
			const terminals: StopShown["terminals"] = [];
			for (const session of stop.sessions) {
				const workspace = session as unknown as WorkspaceId;
				if (!(await sees(workspace))) continue;
				const info = await held.read(`info:${session}`, () => {
					const ref = server.hold(Workspace, { workspace }, live);
					return { ref, member: () => ref.info };
				});
				const activity = await held.read(`activity:${session}`, () => {
					const ref = server.hold(Workspace, { workspace }, live);
					return { ref, member: () => ref.activity! };
				});
				if (info === undefined) continue;
				const one = { session, name: info.name };
				if (activity?.attention === "working" && !its.some((job) => job.session === session)) atWork.push(one);
				if (stop.programs?.includes(session)) terminals.push(one);
			}
			return {
				...{ at: stop.at, lifted: stop.lifted, paused: stop.held.length, atWork, terminals },
				ending: await named(its),
				uses: [...(stop.uses ?? [])],
				ended: hasEnded(stop),
				// Those its person may not stop, and those 0.6.0 opened while this held.
				others: await named(
					stop.jobs === null ? [] : open.filter((job) => !its.includes(job) && GOES_ON.includes(job.state)),
				),
				terminalsAre: stop.programsAt === 0 ? "looking" : stop.programs === null ? "unknown" : "known",
			};
		},
		undefined,
		marks,
	);

/**
 * Finds what the stop is about: the jobs its person may stop, and the sessions it looks at. Only while
 * it holds: a job opened after Go on isn't its own.
 */
async function lookUp({ at, by }: Stop, ctx: Call): Promise<void> {
	const store = await ctx.get(JobStore, {});
	// First: a job sent back before it is found below, and one after it isn't stored.
	await store.stopped({}, ctx);
	const { jobs: rows } = store;
	const jobs: string[] = [];
	const sessions = new Set<SessionId>();
	for (const row of await allOf((page) => rows.open.page({}, PAGE, ctx, page))) {
		const { id, bot, project, session, state } = row;
		if (!isOf(row, at)) continue;
		// One that was only asked for has nothing at work: approved while its bot is paused, it opens nothing.
		if (session === null && state !== "opening") continue;
		const may = await mayEdit(by, bot, project, ctx);
		if (!may) continue;
		jobs.push(id);
		if (session !== null) sessions.add(session);
	}
	for (const bot of await botsNow(ctx))
		if (bot.coordinator) for (const { session } of await sessionsOf(bot, ctx)) sessions.add(session);
	const since = 0 as EpochMs;
	for (const { session, why, todo } of await allOf((page) => rows.closedSince.page({ since }, PAGE, ctx, page)))
		if (session !== null && (why === "gone" || todo !== "none")) sessions.add(session);
	await (await ctx.get(StopStore, {})).found({ at, jobs, sessions: [...sessions] }, ctx);
}

/**
 * The jobs still being opened that its person may stop. One whose bot was asked for just before the press, and that was
 * stored after the look, is among them; any other is on the stop's list already or fails as paused.
 */
async function openingNow({ at, by }: Stop, ctx: Call): Promise<string[]> {
	const { jobs: rows } = await ctx.get(JobStore, {});
	const ids: string[] = [];
	for (const row of await allOf((page) => rows.open.page({}, PAGE, ctx, page)))
		if (row.state === "opening" && isOf(row, at) && (await mayEdit(by, row.bot, row.project, ctx))) ids.push(row.id);
	return ids;
}

/** Ends what is at work in one of its jobs; who still works there, or null once nobody does. */
async function endJob(id: string, { at, by }: Stop, ctx: Call): Promise<string | null> {
	const store = await ctx.get(JobStore, {});
	const now = async () => (await store.jobs.one.page({ id }, 1, ctx)).items[0];
	let job = await now();
	if (job?.state === "running" || job?.state === "waiting") {
		const begun = await store.step({ id, from: ["running", "waiting"], to: stopStep(by) }, ctx);
		if (begun !== null) await endStopped(begun, ctx);
		job = await now();
		if (job?.state === "stopped") return null;
	}
	if (job === undefined || job.state === "closed" || job.state === "asked") return null;
	// The loop of the jobs takes these further.
	if (AT_WORK.includes(job.state)) return "";
	// It has ended, but maybe not its subagents.
	const row = job.session === null ? undefined : await rowNow(job.session, ctx);
	if (row !== undefined && isEndingIn(row.session)) return "";
	if (row === undefined || (row.attention !== "working" && (row.summary?.busy ?? 0) === 0)) return null;
	return (await endWork(row.session, at, ctx)) || null;
}

/** Takes the stop as far as it goes now, and says when to look again. */
async function follow(ctx: Call): Promise<number> {
	let stop = await stopNow(ctx);
	if (stop === undefined) return LOOK_MS;
	const store = await ctx.get(StopStore, {});
	const { at } = stop;
	if (stop.jobs === null) {
		// The server stopped just after the press.
		await lookUp(stop, ctx);
		stop = await stopNow(ctx);
		if (stop?.at !== at || stop.jobs === null) return 0;
	}
	const looked = await Promise.all(
		stop.jobs.map(async (job) => {
			try {
				return { job, left: await endJob(job, stop, ctx) };
			} catch (error) {
				ctx.abortSignal?.throwIfAborted();
				reportError(`bots: stopping job ${job}`, error, ctx);
				return { job, left: "" };
			}
		}),
	);
	const left = looked.flatMap(({ job, left }) => (left === null ? [] : { job, left }));
	const ended = looked.flatMap(({ job, left }) => (left === null ? job : []));
	if (looked.length > 0) await store.look({ at, ended, to: { left } }, ctx);
	// Once they have ended, what starts later isn't its own.
	const uses = stop.uses?.length === 0 ? [] : await endUses(at, ctx);
	if (stop.uses?.length !== 0) await store.look({ at, to: { uses } }, ctx);
	const { programs, programsAt, lifted } = stop;
	if (!lifted && (programsAt === 0 || (programs?.length !== 0 && Date.now() - programsAt >= LOOK_MS))) {
		const running = await (await ctx.get(SessionPrograms, {})).running({}, ctx);
		const { sessions } = stop;
		const own = running && sessions.filter((session) => running.includes(session));
		await store.look({ at, to: { programs: own, programsAt: epochNow() } }, ctx);
	}
	if (left.length + uses.length === 0) return LOOK_MS;
	return Date.now() - at < LOOK_MS ? BUSY_MS : SLOW_MS;
}

export function serveStopAll(host: FacetHost<PiRoamPrincipal>): void {
	serveStopStore(host);
	host.serve(
		StopAll,
		(_params, principal, _admitted, self) => {
			const caller = callerOfPrincipal(principal);
			const store = self.get(StopStore, {});
			const runtime = self.registry(ServerRuntime) as unknown as Runtime;
			const now = self.liveQuery(store.stops.now, {}, { first: 1 });
			const open = self.liveQuery(self.get(JobStore, {}).jobs.open, {}, { first: EVERY });
			const stored = self.derive([now, open], ([stop, jobs]): Stored => [stop.rows[0] ?? null, jobs.rows]);
			return {
				now: self.follow(attachStop(() => runtime.value.host, caller, stored, marksOf(self))),
				stop: async (ctx) => {
					// `admitOwner` lets persons in alone.
					const { person: by } = caller as { person: PersonId };
					await runtime.value.host.root(async (root) => {
						// The loop tries it again; the jobs are stopped either way.
						await endUses(epochNow(), root).catch((error: unknown) =>
							reportError("bots: stopping what isn't a job", error, root),
						);
						const held: ThingId[] = [];
						for (const { thing, workspace } of await botsNow(root))
							if (await mayEdit(by, thing, workspace, root)) held.push(thing);
						await store.begin({ by, held }, root);
						const stop = await stopNow(root);
						// The loop tries this again too.
						if (stop !== undefined)
							await lookUp(stop, root).catch((error: unknown) =>
								reportError("bots: looking for what to stop", error, root),
							);
					}, ctx);
					ring();
					return null;
				},
				goOn: async (ctx) => {
					await runtime.value.host.root(async (root) => {
						const stop = await stopNow(root);
						if (stop === undefined || stop.lifted) return;
						if (stop.jobs === null) await lookUp(stop, root);
						const opened = await openingNow(stop, root);
						await store.lift({ opened }, root);
						if (stop.jobs === null || opened.length > 0) ring();
					}, ctx);
					return null;
				},
			};
		},
		{ admit: admitOwner },
	);
	contribute(host, botsPlugin.id("stop-all-loop"), (part) => {
		const runtime = part.registry(ServerRuntime);
		part.onLive(async (live: Context) => {
			try {
				while (live.abortSignal?.aborted !== true) {
					const rung = bell.promise;
					const next = await runtime.value.host.root(follow, live).catch((error: unknown) => {
						live.abortSignal?.throwIfAborted();
						reportError("bots: stopping all work", error, live);
						return SLOW_MS;
					});
					const { context, cancel } = withCancel(live);
					await Promise.race([rung, sleep(next, context)]);
					cancel();
				}
			} catch (error) {
				if (live.abortSignal?.aborted !== true) throw error;
			}
		});
	});
}
