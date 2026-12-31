// The briefs that are due, one step: each put together from what is stored, without a model, and written into the session.
// What is stored first and what after is chosen so that a server that stops anywhere neither loses one nor gives it twice.
import {
	type EpochMs,
	type Host,
	type PersonId,
	type PiRoamPrincipal,
	type Reference,
	type RequestId,
	RequestInbox,
	type RequestView,
	reportError,
	type SessionId,
	type Static,
	type WorkspaceId,
	withAbortSignal,
} from "@earendil-works/pi-roam/v1";
import { personsIn } from "../about/server.ts";
import { type CoordinatorId, JobRequest, LeaveRequest, ProfileRequest } from "../contract.ts";
import { type Bot, type Call, rowNow, sessionsOf, settingsAt } from "../dream/places.ts";
import { holds, homeOf, isSeen } from "../jobs/follow.ts";
import { allOf, type JobRow, JobStore } from "../jobs/store.ts";
import { WITHHELD, wordsOf } from "../jobs/words.ts";
import { isOn } from "../looks/look.ts";
import { LookStore } from "../looks/store.ts";
import { mayName } from "../notices/matters.ts";
import { OwnPause } from "../src/pause.ts";
import { standingNow } from "../src/place.ts";
import { isOf, stopNow } from "../stopall/store.ts";
import { type Brief, type BriefRow, BriefWork } from "./contract.ts";
import { heldLines, LISTED, listed, shown } from "./lines.ts";
import { BriefStore, isOwner, type Stored, storedOf, type Told } from "./store.ts";
import { dueDay } from "./time.ts";

export type Server = Pick<Host<PiRoamPrincipal>, "root">;
export const DAY_MS = 24 * 3_600_000;
const PAGE = 100;
const BROKEN_MAX = 500;
/** How long a session may take: the other coordinators' briefs wait meanwhile. */
const WORK_MS = 60_000;
const NEEDS = ["waiting", "failed", "stopped", "reported"] as const;
const isNeed = (state: JobRow["state"]): state is (typeof NEEDS)[number] => NEEDS.some((one) => one === state);

export async function coordinatorAt(coordinator: CoordinatorId, ctx: Call): Promise<Bot | undefined> {
	const workspace = await homeOf(coordinator, ctx);
	return workspace && ({ thing: coordinator, coordinator: true, workspace, name: "" } as unknown as Bot);
}

/** Paused by a person, itself or with every bot there. "Stop all work" doesn't count: a brief is no work of an agent. */
async function isPausedByPerson({ thing, workspace }: Bot, ctx: Call): Promise<boolean> {
	const own = await ctx.get(OwnPause, { coordinator: thing as unknown as CoordinatorId });
	return (await own.paused({}, ctx)) || (await settingsAt(workspace, ctx)).paused;
}

type Target = { session: SessionId; why: "" } | { session: null; why: Exclude<BriefRow["why"], ""> };
/** The session the brief goes to: of those with the coordinator that `person` alone can open, the one last active. */
export async function targetOf(bot: Bot, person: PersonId, ctx: Call): Promise<Target> {
	const none = (why: Exclude<BriefRow["why"], "">) => ({ session: null, why });
	if (!(await isOwner(person, ctx))) return none("not-owner");
	if (await isPausedByPerson(bot, ctx)) return none("paused");
	const coordinator = bot.thing as unknown as CoordinatorId;
	let some = false;
	for (const { session } of await sessionsOf(bot, ctx)) {
		if (!(await holds({ coordinator, asker: session }, ctx))) continue;
		some = true;
		const inside = await personsIn(session, ctx);
		if (inside.length === 1 && inside[0] === person) return { session, why: "" };
	}
	return none(some ? "not-alone" : "no-session");
}

/** What waits in `person`'s own Inbox, read as they see it, the newest first. */
async function inboxOf(person: PersonId, host: Server, ctx: Call): Promise<RequestView[]> {
	const principal = { kind: "person", person, name: "" } as const;
	return host.root(
		async (own) => {
			const inbox = await own.get(RequestInbox, {});
			const rows: RequestView[] = [];
			for (let after: RequestId | undefined; ; ) {
				const page = await inbox.actionablePage({ limit: PAGE, ...(after !== undefined && { after }) }, own);
				rows.push(...page.rows);
				if (page.next === undefined) return rows;
				after = page.next;
			}
		},
		ctx,
		{ principal },
	);
}

type About = Pick<Stored, "person" | "zone" | "language"> & {
	since: number;
	until: number;
	session: SessionId | null;
	/** The session whose chat it is written into; without one it is shown on a page. */
	inside?: SessionId | null;
	/** When the last one was given. */
	last?: number | null;
};
/** What there is to say: only of what is at the coordinator's place or below, with nothing Private in between. */
export async function briefOf(bot: Bot, about: About, host: Server, ctx: Call) {
	const coordinator = bot.thing as unknown as CoordinatorId;
	const { person, zone, language, since, until, session: own, last } = about;
	const seen = new Map<WorkspaceId, boolean>();
	const isShown = async (project: WorkspaceId) => {
		if (!seen.has(project)) seen.set(project, await isSeen({ coordinator, project, session: null }, ctx));
		return seen.get(project)!;
	};
	const { jobs } = await ctx.get(JobStore, {});
	const open: JobRow[] = [];
	const all = await allOf((options) => jobs.ofCoordinator.page({ coordinator, closed: false }, PAGE, ctx, options));
	const stop = await stopNow(ctx);
	const hold = stop?.lifted === false ? stop : undefined;
	/**
	 * Whether "Stop all work" stopped it; one that was dropped since is only still ending. One asked for or opened later is
	 * of 0.6.0, which knows no hold, and was stopped by hand.
	 */
	const isHeldBack = (job: JobRow) => {
		const { state, closed, stoppedBy, stopAt, askedAt } = job;
		return (
			hold !== undefined &&
			(state === "stopping" || state === "stopped" || state === "failed") &&
			closed === null &&
			askedAt <= hold.at &&
			isOf(job, hold.at) &&
			stoppedBy === hold.by &&
			stopAt !== null &&
			stopAt >= hold.at
		);
	};
	const cut: JobRow[] = [];
	for (const job of all) if (await isShown(job.project)) (isHeldBack(job) ? cut : open).push(job);
	const done: Brief["done"] = [];
	const named = async (job: JobRow) => ({
		title: shown((await wordsOf(job, ctx)).title),
		project: shown(job.projectName),
	});
	/** What a request asks; one to open a job says no more of it than any list of jobs. */
	const askedIn = async ({ type, input, description }: RequestView) => {
		if (type !== JobRequest.name) return description;
		const { job: id, coordinator: name, project } = input as Static<typeof JobRequest.input>;
		const job = (await jobs.one.page({ id }, 1, ctx)).items[0];
		return `${name} wants to open a job in ${project}: ${job === undefined ? WITHHELD.title : (await wordsOf(job, ctx)).title}`;
	};
	closed: for (let after: string | undefined; ; ) {
		const options = after === undefined ? {} : { after };
		const page = await jobs.ofCoordinator.page({ coordinator, closed: true }, PAGE, ctx, options);
		for (const job of page.items) {
			// The last changed come first.
			if (job.changedAt <= since) break closed;
			if (job.changedAt > until || job.closed?.outcome !== "accepted") continue;
			if (await isShown(job.project)) done.push(await named(job));
		}
		if (page.next === undefined) break;
		after = page.next;
	}

	const inbox = await inboxOf(person, host, ctx);
	// The question a job waits for is that job's line.
	const asked = open
		.filter(({ state }) => state === "waiting")
		.map(({ session }) =>
			inbox.findLast(
				({ type, conversation }) =>
					conversation?.session === session && type !== ProfileRequest.name && type !== LeaveRequest.name,
			),
		);
	const needs: Brief["needs"] = [];
	for (const one of inbox) {
		const { request, workspace, place, conversation } = one;
		if (asked.includes(one)) continue;
		const isOwn = (workspace as string) === own;
		if (!isOwn && !(await standingNow(bot.workspace, workspace, ctx)).open) continue;
		const at = { place: workspace, session: conversation?.session ?? null, request };
		// What it asks was read above, the marks after it. An empty title says that something waits.
		const asks = await askedIn(one);
		const isNamed = await mayName(one, host, ctx, about.inside);
		needs.push({
			state: "request",
			title: isNamed ? shown(asks) : "",
			project: isNamed ? shown(place.replace(/^Root › /, "")) : "",
			...at,
		});
	}
	for (const job of open)
		if (isNeed(job.state))
			needs.push({
				...(await named(job)),
				state: job.state,
				place: job.project,
				session: job.session,
				request: null,
			});

	const news: Parameters<typeof heldLines>[0][number][] = [];
	const told: Static<typeof Told> = [];
	if ((await settingsAt(bot.workspace, ctx)).looks.on) {
		const store = await ctx.get(LookStore, {});
		for (const row of await allOf((options) => store.looks.of.page({ coordinator }, PAGE, ctx, options))) {
			const { project, name, muted, held } = row;
			if (muted || held.length === 0 || !(await isShown(project)) || !(await isOn(project, ctx))) continue;
			news.push({ project, name, held });
			// What is worth a wake still wakes the coordinator, once it may.
			for (const { item, text, worth } of held) if (!worth) told.push({ project, item, text });
		}
	}
	const working: Brief["working"] = [];
	for (const job of open)
		if (job.state === "opening" || job.state === "running" || job.state === "stopping")
			working.push({ ...(await named(job)), ...(job.state === "stopping" && { stopping: true }) });
	const lists = listed({ needs, done, working, held: heldLines(news) });
	const at = { at: until as EpochMs, zone, language };
	if (hold === undefined) return { brief: lists && ({ ...at, ...lists } satisfies Brief), told };
	// Each one given while it holds says so: by itself it is told once.
	if (lists === null && (last ?? 0) >= hold.at) return { brief: null, told };
	const stopped = {
		at: hold.at,
		jobs: await Promise.all(
			cut.slice(0, LISTED).map(async (job) => ({
				...{ ...(await named(job)), place: job.project, session: job.session },
				...(job.state === "stopping" && { stopping: true }),
			})),
		),
		more: Math.max(0, cut.length - LISTED),
	};
	const none = { needs: [], done: [], working: [], held: [], more: { needs: 0, done: 0, working: 0, held: 0 } };
	const brief: Brief = { ...at, ...(lists ?? none), stopped };
	return { brief, told };
}

/** Every brief that is due at `now`. */
export async function giveBriefs(now: number, host: Server, ctx: Call): Promise<void> {
	const store = await ctx.get(BriefStore, {});
	for (const row of await allOf((options) => store.rows.all.page({}, PAGE, ctx, options))) {
		const { coordinator } = row;
		try {
			await giveOne(row, now as EpochMs, host, ctx);
			if (row.broken !== "") await store.step({ coordinator, to: { broken: "" } }, ctx);
		} catch (error) {
			ctx.abortSignal?.throwIfAborted();
			const broken = ((error as Error).message || "It failed.").slice(0, BROKEN_MAX);
			if (broken !== row.broken) await store.step({ coordinator, to: { broken } }, ctx);
			reportError("bots: giving a brief", error, ctx);
		}
	}
}

type Work = Reference<typeof BriefWork>;
/** Asks the session's worker, for so long. */
async function working<A>(
	session: SessionId,
	act: (work: Work, ctx: Call) => Promise<A>,
	host: Server,
	ctx: Call,
): Promise<A> {
	const signals = [AbortSignal.timeout(WORK_MS), ...(ctx.abortSignal === undefined ? [] : [ctx.abortSignal])];
	const limited = withAbortSignal(AbortSignal.any(signals), ctx);
	return host.root(async (own) => act(await own.get(BriefWork, { session }), own), limited);
}

const idOf = (coordinator: CoordinatorId, day: string) => `brief:${coordinator}:${day}`;

async function giveOne(row: Stored, now: EpochMs, host: Server, ctx: Call): Promise<void> {
	const { coordinator, person, zone, language, since } = row;
	const store = await ctx.get(BriefStore, {});
	const finish = async ({ day, until, told }: NonNullable<Stored["pending"]>) => {
		await (await ctx.get(LookStore, {})).briefed({ coordinator, changes: told }, ctx);
		await store.step({ coordinator, to: { day, since: until, last: until, pending: null } }, ctx);
	};
	if (row.pending !== null) {
		// The server stopped, or the session failed, while it was given: by its id the session knows whether it has it.
		const { pending } = row;
		const id = idOf(coordinator, pending.day);
		const isThere = (await rowNow(pending.session, ctx)) !== undefined;
		if (isThere && (await working(pending.session, (work, own) => work.has({ id }, own), host, ctx))) {
			await finish(pending);
			if (dueDay({ ...row, day: pending.day }, now) === null) return;
			return giveOne((await storedOf(coordinator, ctx))!, now, host, ctx);
		}
		await store.step({ coordinator, to: { pending: null } }, ctx);
	}
	if (!row.on) return;
	const day = dueDay(row, now);
	if (day === null) return;
	const bot = await coordinatorAt(coordinator, ctx);
	if (bot === undefined) return;
	const { session } = await targetOf(bot, person, ctx);
	if (session === null) return;
	const about = { person, zone, language, since, until: now, session, inside: session, last: row.last };
	const { brief, told } = await briefOf(bot, about, host, ctx);
	if (brief === null) return void (await store.step({ coordinator, to: { day, since: now } }, ctx));
	const pending = { day, until: now, session, told };
	await store.step({ coordinator, to: { pending } }, ctx);
	await working(session, (work, own) => work.give({ id: idOf(coordinator, day), brief }, own), host, ctx);
	await finish(pending);
}
