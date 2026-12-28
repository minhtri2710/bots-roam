// The waits of every coordinator, one step: each checked when it is due, and what ended told in one message. What is stored
// first and what after is chosen as for the looks: a server that stops anywhere neither loses a wake nor sends one twice.
import { type EpochMs, reportError, type SessionId, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { SessionControl } from "@earendil-works/pi-roam/v1/sessions";
import { markOf, note } from "../calendar/mark.ts";
import type { CoordinatorId } from "../contract.ts";
import { isPaused } from "../dream/dream.ts";
import { type Bot, type Call, settingsAt } from "../dream/places.ts";
import { botOf, holds, homeOf, isSeen, noteWords, sessionsWith } from "../jobs/follow.ts";
import { allOf, type JobRow, JobStore } from "../jobs/store.ts";
import { wordsOf } from "../jobs/words.ts";
import { isQuiet, listenerOf } from "../looks/look.ts";
import { spentAt } from "../looks/spent.ts";
import { AUTHOR } from "../looks/text.ts";
import { type WaitRow, WaitStore } from "./store.ts";
import { wakeText } from "./text.ts";
import { WaitWork } from "./work.ts";

export const EVERY_MS = 5 * 60_000;
/** How long one that can't be checked is left alone at most. */
const FAILED_MS = 60 * 60_000;
const AT_ONCE = 4;
const PAGE = 100;

/** Whether the project's bot is paused, by itself, by the settings or by "Stop all work". */
export async function isHeldAt(project: WorkspaceId, ctx: Call): Promise<boolean> {
	const thing = await botOf(project, ctx);
	if (thing === undefined) return (await settingsAt(project, ctx)).paused;
	return isPaused({ thing, coordinator: false, workspace: project, name: "" } as unknown as Bot, ctx);
}

const jobOf = async (id: string, ctx: Call): Promise<JobRow | undefined> =>
	(await (await ctx.get(JobStore, {})).jobs.one.page({ id }, 1, ctx)).items[0];

/** Marks `reader`, who is about to be told the title of a job. */
export async function noteTitle(reader: SessionId, job: string, ctx: Call): Promise<void> {
	const row = await jobOf(job, ctx);
	if (row === undefined) throw new Error("the job of a wait is gone, and who wrote its title with it");
	await noteWords(reader, { ...row, report: null, detail: "", left: "", closed: null }, ctx);
}

/** Whether no session with a calendar's mark waits for it, or had to do with its job. In doubt one has. */
export async function mayShow({ asker, what, ref }: WaitRow, ctx: Call): Promise<boolean> {
	try {
		const job = what === "job" ? await jobOf(ref, ctx) : undefined;
		if (what === "job" && job === undefined) return false;
		for (const session of [asker, ...(job === undefined ? [] : sessionsWith(job))])
			if ((await markOf(session, ctx)) !== null) return false;
		return true;
	} catch (error) {
		ctx.abortSignal?.throwIfAborted();
		reportError("bots: looking whether a wait may be named", error, ctx);
		return false;
	}
}

/** The sessions that asked for a wait which is still to be told. */
export async function sessionsInWaits(ctx: Call): Promise<SessionId[]> {
	const { waits } = await ctx.get(WaitStore, {});
	return (await allOf((options) => waits.untold.page({}, PAGE, ctx, options))).map(({ asker }) => asker);
}

type Ask = Pick<WaitRow, "coordinator" | "project" | "what" | "ref">;
/** How it stands with what is waited for; `null`: there is no such job of the coordinator's. */
export async function findNow({ coordinator, project, what, ref }: Ask, ctx: Call) {
	if (what !== "job") return (await ctx.get(WaitWork, {})).check({ project, what, number: ref }, ctx);
	const job = await jobOf(ref, ctx);
	if (job?.coordinator !== coordinator || job.project !== project) return null;
	const how = job.state !== "closed" ? "" : job.why === "gone" ? "gone" : (job.closed?.outcome ?? "dropped");
	return { title: (await wordsOf(job, ctx)).title, url: "", how, broken: "" };
}

/** Every coordinator's waits as they are at `now`. */
export async function followWaits(now: number, ctx: Call): Promise<void> {
	const store = await ctx.get(WaitStore, {});
	const rows = await allOf((options) => store.waits.untold.page({}, PAGE, ctx, options));
	for (const coordinator of new Set(rows.map((row) => row.coordinator))) {
		try {
			await followOf(coordinator, now as EpochMs, ctx);
		} catch (error) {
			ctx.abortSignal?.throwIfAborted();
			reportError("bots: following a coordinator's waits", error, ctx);
		}
	}
}

async function followOf(coordinator: CoordinatorId, now: EpochMs, ctx: Call): Promise<void> {
	const store = await ctx.get(WaitStore, {});
	const workspace = await homeOf(coordinator, ctx);
	if (workspace === undefined) return;
	const bot = { thing: coordinator, coordinator: true, workspace, name: "" } as unknown as Bot;
	/** The session to wake where the one that asked no longer has the coordinator; none while all is held. */
	const listener = async () => ((await isPaused(bot, ctx)) ? undefined : listenerOf(bot, ctx));
	const rowsNow = async () =>
		(await allOf((options) => store.waits.of.page({ coordinator }, PAGE, ctx, options))).filter(({ told }) => !told);
	if ((await listener()) === undefined) return;

	const left = (await rowsNow()).filter(({ state, due, until }) => state === "open" && Math.min(due, until) <= now);
	const worker = async () => {
		for (let one = left.shift(); one !== undefined; one = left.shift()) await check(one, now, ctx);
	};
	await Promise.all(Array.from({ length: AT_ONCE }, worker));

	// People may have changed them meanwhile.
	const other = await listener();
	if (other === undefined) return;
	const { looks } = await settingsAt(workspace, ctx);
	if (isQuiet(now, looks)) return;
	const ended = (await rowsNow()).filter(({ state }) => state !== "open");
	// Those a server stopped before they were known to be sent.
	for (const wake of new Set(ended.map((row) => row.wake)))
		if (wake !== "")
			await tell(
				wake,
				ended.filter((row) => row.wake === wake),
				other,
				ctx,
			);
	const ready = new Map<SessionId, string[]>();
	for (const { id, wake, state, project, asker } of ended) {
		if (wake !== "" || (state !== "gone" && (await isHeldAt(project, ctx)))) continue;
		const to = (await holds({ coordinator, asker }, ctx)) ? asker : other;
		ready.set(to, [...(ready.get(to) ?? []), id]);
	}
	for (const [session, ids] of ready) {
		if ((await spentAt(coordinator, now, ctx)) >= looks.wakesPerDay) return;
		const wake = await store.wake({ ids, session, at: now }, ctx);
		if (wake === "") continue;
		const rows = (await rowsNow()).filter((row) => row.wake === wake);
		await tell(wake, rows, other, ctx);
	}
}

/** The rights are those of now: of a project that can't be seen from the coordinator any more nothing is asked. */
async function check(row: WaitRow, now: EpochMs, ctx: Call): Promise<void> {
	const { id, project, until, fails } = row;
	const store = await ctx.get(WaitStore, {});
	const seen = () => isSeen({ ...row, session: null }, ctx);
	if (!(await seen())) return void (await store.end({ id, state: "gone", how: "" }, ctx));
	if (await isHeldAt(project, ctx)) return;
	const found = await findNow(row, ctx);
	if (found === null) return void (await store.end({ id, state: "gone", how: "" }, ctx));
	if (found.how !== "") return void (await store.end({ id, state: "met", how: found.how }, ctx));
	const failed = found.broken === "" ? 0 : fails + 1;
	const wait = failed === 0 ? EVERY_MS : Math.min(EVERY_MS * 2 ** Math.min(failed, 10), FAILED_MS);
	await store.checked({ id, due: (now + wait) as EpochMs, fails: failed, broken: found.broken }, ctx);
	if (now >= until) await store.end({ id, state: "passed", how: "" }, ctx);
}

/**
 * Sends a wake to its session, or to `other` if that one no longer has the coordinator, with nothing of a project made
 * Private since. By its id it arrives once: so it waits whole while one of its projects is paused.
 */
async function tell(wake: string, rows: readonly WaitRow[], other: SessionId, ctx: Call): Promise<void> {
	const [first] = rows;
	if (first === undefined) return;
	const { coordinator, session } = first;
	const said: WaitRow[] = [];
	for (const row of rows) {
		const job = row.what === "job" ? await jobOf(row.ref, ctx) : undefined;
		const seen =
			row.state !== "gone" &&
			(await isSeen({ ...row, session: null }, ctx)) &&
			(row.what !== "job" || job !== undefined);
		if (seen && (await isHeldAt(row.project, ctx))) return;
		// What may be told of a job changes with a person's yes.
		const title = job === undefined ? row.title : (await wordsOf(job, ctx)).title;
		said.push(seen ? { ...row, title } : { ...row, state: "gone" });
	}
	const to = session !== null && (await holds({ coordinator, asker: session }, ctx)) ? session : other;
	// Before a word of it is sent.
	for (const { asker, what, ref, state } of said) {
		await note(to, await markOf(asker, ctx), ctx);
		if (what === "job" && state !== "gone") await noteTitle(to, ref, ctx);
	}
	const message = { text: wakeText(said), author: AUTHOR, requestId: `wait:${wake}`, whenBusy: "followUp" } as const;
	await (await ctx.get(SessionControl, { session: to })).send(message, ctx);
	await (await ctx.get(WaitStore, {})).told({ wake }, ctx);
}
