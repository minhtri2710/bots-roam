// Tells people of a job at work that had nothing new for a while, and takes that back once it has. It says only that, never
// that the job hangs: a command that hangs and one that is long look the same to Pi. It stops nothing by itself, and no agent
// hears of it. What is stored says where each job is, so a server that stops anywhere goes on from there.
import {
	type Context,
	type Ctx,
	contribute,
	type EpochMs,
	epochNow,
	type FacetHost,
	type Host,
	type PiRoamPrincipal,
	type RequestId,
	reportError,
	type SessionId,
	SessionRequestWrites,
	sleep,
	uuidv7,
	type Watchable,
	withAbortSignal,
	withCancel,
} from "@earendil-works/pi-roam/v1";
import { callerOfPrincipal, RequestOutcomeOf, ServerRuntime } from "@earendil-works/pi-roam/v1/server";
import { markOf, mayStandOutside } from "../calendar/mark.ts";
import { WHY_PASSED_ON } from "../calendar/text.ts";
import { QuietRequest } from "../contract.ts";
import { rowNow, settingsAt } from "../dream/places.ts";
import { botsPlugin } from "../plugin.ts";
import { peopleOnly } from "../src/people.ts";
import { attachHeld, givenAt } from "../src/roles.ts";
import { JobPulse, JobQuiet, type Pulse } from "./contract.ts";
import { answered, endStopped, leaveOf, mayEdit, openRequests, pausedAt, questionsOf, stopStep } from "./follow.ts";
import { type Quiet, QuietStore, serveQuietStore } from "./quiet-store.ts";
import { allOf, isAsking, isOpen, type JobRow, JobStore } from "./store.ts";

type Call = Ctx<PiRoamPrincipal>;
type Server = Pick<Host<PiRoamPrincipal>, "root">;
type AtWork = JobRow & { session: SessionId };

const MINUTE_MS = 60_000;
/** Without anything new for so long, people are told. */
export const QUIET_MS = 20 * MINUTE_MS;
/** So long a job whose reader chose to keep waiting must stay as it is before they are told again. */
export const WAIT_MS = 60 * MINUTE_MS;
const LOOK_MS = MINUTE_MS;
/** While people are asked: what is new takes that back soon. */
const ASKED_MS = 5_000;
/** Two looks further apart than this: the machine slept or the server was down in between, and nobody knows for how long. */
const GAP_MS = 150_000;
const PULSE_MS = 10_000;
const PAGE = 100;
/**
 * Pi lets a server's own request be withdrawn by nobody, so it is raised on the way of the session's worker, which needs a
 * task to wake with the answer. This is none: Pi takes no number this large for a task's. To go once `Things` can withdraw.
 */
const NO_TASK = "9007199254740993";

const storeOf = (ctx: Call) => ctx.get(QuietStore, {});
const jobOf = async (id: string, ctx: Call) =>
	(await (await ctx.get(JobStore, {})).jobs.one.page({ id }, 1, ctx)).items[0];

/** Whether somebody is to answer what the job asked, or its agent is still to hear it: that may take as long as it likes. */
async function waitsForAnswer(id: string, ctx: Call): Promise<boolean> {
	const leave = await leaveOf(id, ctx);
	if (leave !== undefined && isAsking(leave)) return true;
	return (await questionsOf(id, ctx)).some((one) => isOpen(one) || one.untold);
}

/** Whether the job is at work, and people want to hear of it when it is quiet. */
async function isWatched(job: JobRow | undefined, ctx: Call): Promise<boolean> {
	if (job === undefined || job.state !== "running" || job.retrying || job.session === null) return false;
	if (!(await settingsAt(job.project, ctx)).quietJobs) return false;
	// It is "running" all the while its agent, or a subagent, goes on beside the question.
	if (await waitsForAnswer(job.id, ctx)) return false;
	return !(await pausedAt(job.bot, false, ctx)) && !(await pausedAt(job.coordinator, true, ctx));
}

/** What the job's agents do now; undefined: its session doesn't say. */
async function pulseOf(session: SessionId, ctx: Call): Promise<Pulse | undefined> {
	// Asking a session that is gone would wait for it.
	if ((await rowNow(session, ctx)) === undefined) return undefined;
	const limit = AbortSignal.timeout(PULSE_MS);
	const signal = ctx.abortSignal === undefined ? limit : AbortSignal.any([limit, ctx.abortSignal]);
	try {
		return await (await ctx.get(JobPulse, { session })).read({}, withAbortSignal(signal, ctx));
	} catch {
		ctx.abortSignal?.throwIfAborted();
		return undefined;
	}
}

const asWorker = <A>(session: SessionId, host: Server, act: (own: Call) => Promise<A>, ctx: Call): Promise<A> =>
	host.root(act, ctx, { principal: { kind: "worker", session } });

const openIn = async (session: SessionId, host: Server, ctx: Call): Promise<RequestId[]> =>
	(await openRequests(session, host, ctx))
		.filter(({ type }) => type === QuietRequest.name)
		.map(({ request }) => request);

/** Asks at the session, where the project's Editors are too; asked again after a crash it is the same request. */
async function tell(job: AtWork, { telling, quietMs, doing }: Quiet, host: Server, ctx: Call): Promise<RequestId> {
	const { id, session, projectName, title, asker } = job;
	// To Pi it is another one once the session has another main conversation.
	const [open] = await openIn(session, host, ctx);
	if (open !== undefined) return open;
	const main = (await rowNow(session, ctx))?.summary?.main;
	if (main === undefined) throw new Error(`the session of job ${id} has no main agent`);
	const progress = (await (await ctx.get(JobStore, {})).progress.of.page({ id }, 1, ctx)).items[0];
	const said = progress !== undefined && (await mayStandOutside(session, ctx)) ? progress.text : "";
	const minutes = Math.floor(quietMs / MINUTE_MS);
	const isMarked = (await markOf(asker, ctx)) !== null || (await markOf(session, ctx)) !== null;
	const { request } = await asWorker(
		session,
		host,
		async (own) =>
			(await own.get(SessionRequestWrites, { session })).raise(
				{
					type: QuietRequest.name,
					input: { job: id, project: projectName, title, minutes, doing, said },
					// What there is to say stands in the form, in the reader's language.
					why: isMarked ? WHY_PASSED_ON : "",
					origin: { conversation: main, toolCall: telling! },
					invocation: NO_TASK,
				},
				own,
			),
		ctx,
	);
	return request;
}

const outcomeOf = async (request: RequestId, ctx: Call) => (await ctx.get(RequestOutcomeOf, { request })).outcome.value;

/** Whether `request` was answered with Stop by who may; then the job is stopped, as by the Stop on its row. */
async function stopFor(request: RequestId, job: JobRow | undefined, ctx: Call): Promise<boolean> {
	const outcome = await outcomeOf(request, ctx);
	const person = outcome.kind === "resolved" ? outcome.answers[0]?.person : undefined;
	if (job === undefined || person === undefined || !(await mayEdit(person, job.bot, job.project, ctx))) return false;
	const store = await ctx.get(JobStore, {});
	const stopped = await store.step({ id: job.id, from: ["running", "waiting"], to: stopStep(person) }, ctx);
	if (stopped !== null) await endStopped(stopped, ctx);
	return true;
}

/** Whether who answered may say that the job goes on; true too where nobody did. Editors of its session alone are asked as well. */
async function mayKeep(request: RequestId, job: JobRow | undefined, ctx: Call): Promise<boolean> {
	const outcome = await outcomeOf(request, ctx);
	const person =
		outcome.kind === "resolved" ? outcome.answers[0]?.person : outcome.kind === "declined" ? outcome.by : undefined;
	return person === undefined || job === undefined || (await mayEdit(person, job.bot, job.project, ctx));
}

/** Withdraws what people are asked about the job; an answer that came first counts. */
async function takeBack(row: Quiet, job: JobRow | undefined, host: Server, ctx: Call): Promise<void> {
	if (row.telling === null) return;
	const { session } = row;
	let { request } = row;
	// A session that is gone asks nothing.
	if ((await rowNow(session, ctx)) !== undefined) {
		// Raised just before the server stopped: asked again it says which one that is.
		if (request === null && job !== undefined) request = await tell({ ...job, session }, row, host, ctx);
		for (const open of await openIn(session, host, ctx))
			await asWorker(
				session,
				host,
				async (own) => (await own.get(SessionRequestWrites, { session })).withdraw({ request: open }, own),
				ctx,
			);
	}
	if (request !== null && job !== undefined) await stopFor(request, job, ctx);
}

/** One look at one job; what people are asked about it by now. */
async function lookAt(id: string, now: number, host: Server, ctx: Call): Promise<RequestId | null> {
	const store = await storeOf(ctx);
	const job = await jobOf(id, ctx);
	let row = (await store.quiet.of.page({ id }, 1, ctx)).items[0];
	const put = async (next: Omit<Quiet, "rev">): Promise<Quiet | null> => {
		const all = { ...next, rev: (row?.rev ?? 0) + 1 };
		if (!(await store.put({ row: all }, ctx))) return null;
		row = all;
		return all;
	};
	if (row !== undefined && row.request !== null && (await outcomeOf(row.request, ctx)).kind !== "open") {
		if (await stopFor(row.request, job, ctx)) {
			await store.drop({ id }, ctx);
			return null;
		}
		const tellMs = row.quietMs + ((await mayKeep(row.request, job, ctx)) ? WAIT_MS : 0);
		if ((await put({ ...row, telling: null, request: null, tellMs })) === null) return null;
	}
	const pulse = (await isWatched(job, ctx)) ? await pulseOf(job!.session!, ctx) : null;
	const lookedAt = now as EpochMs;
	// Nobody knows whether it had something new: the time doesn't count.
	if (pulse === undefined) {
		if (row !== undefined) await put({ ...row, lookedAt });
		return row?.request ?? null;
	}
	if (pulse === null) {
		if (row === undefined) return null;
		await takeBack(row, job, host, ctx);
		await store.drop({ id }, ctx);
		return null;
	}
	if (row === undefined || row.mark !== pulse.mark) {
		if (row !== undefined) await takeBack(row, job, host, ctx);
		await put({
			id,
			session: job!.session!,
			...pulse,
			quietMs: 0,
			tellMs: QUIET_MS,
			lookedAt,
			telling: null,
			request: null,
		});
		return null;
	}
	const passed = now - row.lookedAt;
	const quietMs = row.quietMs + (passed > 0 && passed <= GAP_MS ? passed : 0);
	const telling = row.telling ?? (quietMs >= row.tellMs ? uuidv7() : null);
	const next = await put({ ...row, lookedAt, quietMs, telling });
	if (next === null || next.telling === null || next.request !== null) return next?.request ?? null;
	const request = await tell({ ...job!, session: job!.session! }, next, host, ctx);
	await put({ ...next, request });
	return request;
}

/** Looks at every job at work, and at what is kept of one that no longer is; what people are asked by now. */
export async function lookAtQuiet(now: number, host: Server, ctx: Call): Promise<RequestId[]> {
	const { jobs } = await ctx.get(JobStore, {});
	const { quiet } = await storeOf(ctx);
	const open = await allOf((options) => jobs.open.page({}, PAGE, ctx, options));
	const kept = await allOf((options) => quiet.all.page({}, PAGE, ctx, options));
	const ids = new Set([...open.filter(({ state }) => state === "running"), ...kept].map(({ id }) => id));
	const asked = await Promise.all(
		[...ids].map(async (id) => {
			try {
				return await lookAt(id, now, host, ctx);
			} catch (error) {
				ctx.abortSignal?.throwIfAborted();
				reportError(`bots: looking whether job ${id} has something new`, error, ctx);
				return null;
			}
		}),
	);
	return asked.filter((one) => one !== null);
}

export function serveQuiet(host: FacetHost<PiRoamPrincipal>): void {
	serveQuietStore(host);
	host.serve(
		JobQuiet,
		({ job: id }, principal, _admitted, own) => {
			const caller = callerOfPrincipal(principal);
			const runtime = own.registry(ServerRuntime) as unknown as Watchable<{
				readonly host: Pick<Host<PiRoamPrincipal>, "root" | "hold">;
			}>;
			const one = own.liveQuery(own.get(JobStore, {}).jobs.one, { id }, { first: 1 });
			const kept = own.liveQuery(own.get(QuietStore, {}).quiet.of, { id }, { first: 1 });
			const stored = own.derive([one, kept], ([{ rows: jobs }, { rows }]) => {
				const [[job], [row]] = [jobs, rows];
				if (job?.state !== "running" || job.session === null || row === undefined || row.quietMs < QUIET_MS)
					return null;
				const { doing, request, quietMs } = row;
				const { project, session } = job;
				return { project, session, quiet: { minutes: Math.floor(quietMs / MINUTE_MS), doing, request } };
			});
			return {
				quiet: own.follow(
					attachHeld(
						() => runtime.value.host,
						stored,
						async (now, held, server, live) => {
							if (now === null) return null;
							const at = await givenAt(held, server, now.session, caller, live);
							return at !== undefined && Object.hasOwn(at, now.session) ? now.quiet : null;
						},
					),
				),
			};
		},
		peopleOnly,
	);
	contribute(host, botsPlugin.id("quiet-loop"), (part) => {
		const runtime = part.registry(ServerRuntime);
		part.onLive(async (live: Context) => {
			try {
				for (;;) {
					const { host: server } = runtime.value;
					let asked: RequestId[] = [];
					try {
						asked = await server.root((ctx) => lookAtQuiet(epochNow(), server, ctx), live);
					} catch (error) {
						live.abortSignal?.throwIfAborted();
						reportError("bots: looking for quiet jobs", error, live);
					}
					const { context, cancel } = withCancel(live);
					const answer = (request: RequestId) =>
						server.root((ctx) => answered(request, ctx), context).catch(() => sleep(LOOK_MS, context));
					await Promise.race([sleep(asked.length > 0 ? ASKED_MS : LOOK_MS, context), ...asked.map(answer)]);
					cancel();
				}
			} catch (error) {
				if (live.abortSignal?.aborted !== true) throw error;
			}
		});
	});
}
