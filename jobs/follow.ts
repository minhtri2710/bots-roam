// Takes each job and each proposal one step further from what is stored, so a server that stops anywhere goes on where it
// was. Whether a job may be opened, and whether its coordinator may still hear of it, is looked up anew at each step.
import {
	ArchivedList,
	callerKeyOf,
	type EpochMs,
	epochNow,
	type Host,
	idOf,
	isChordError,
	Person,
	type PersonId,
	PI_WORKSPACE,
	type PiRoamPrincipal,
	type RequestId,
	reportError,
	type SessionId,
	SessionRequests,
	sleep,
	ThingPlace,
	ThingsList,
	until,
	uuidv7,
	Workspace,
	type WorkspaceId,
	withCancel,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import {
	makeWorkspace,
	OwnerAccess,
	RequestOutcomeOf,
	RolePersons,
	raiseAsServer,
	Things,
} from "@earendil-works/pi-roam/v1/server";
import { SessionControl, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { markOf, note, noteTold } from "../calendar/mark.ts";
import { WHY_PASSED_ON, WHY_PROPOSED, WHY_SEEN, WHY_UNREAD } from "../calendar/text.ts";
import {
	ASIDE,
	type BotId,
	BotKind,
	BotSessions,
	type CoordinatorId,
	type Grant,
	JobRequest,
	NO_STANDING,
	ProfileRequest,
	type Proposal,
	QUESTION_MS,
	REPORT_MAX,
	STANDING_RULES,
	type Standing,
	type StandingKind,
} from "../contract.ts";
import { DreamWork } from "../dream/contract.ts";
import { isPaused } from "../dream/dream.ts";
import { archiveOnceRead, everAwaited, isAwaited, waitMs } from "../dream/hold.ts";
import { type Bot, type Call, dreamAt, heldBot, rowNow, rowsOf, settingsAt } from "../dream/places.ts";
import { SessionPrograms } from "../dream/programs.ts";
import { botsPlugin } from "../plugin.ts";
import { standingNow } from "../src/place.ts";
import { BotsStore } from "../src/store.ts";
import { line } from "../src/words.ts";
import { stopNow } from "../stopall/store.ts";
import { type Audiences, askPeople, dropAsked, outcomeOf, takeBackAsked } from "./asked.ts";
import { type Asked, AskedStore, leaveKey, questionKey } from "./asked-store.ts";
import { BACK_UNSENT, isBackUnsent, JobSession, STOPPED_IN_SESSION } from "./contract.ts";
import { offeredIn } from "./model.ts";
import {
	allOf,
	type Back,
	type Brake,
	isAsking,
	isGoing,
	isLeftFull,
	isOpen,
	type JobRow,
	JobStore,
	type Leave,
	type ProposalRow,
	type Question,
	type Step,
} from "./store.ts";
import {
	answeredText,
	asksFor,
	brakeText,
	goalText,
	leaveText,
	newsText,
	questionText,
	retryText,
	WHY_HANDED,
} from "./text.ts";

const PLUGIN = { kind: "plugin", plugin: botsPlugin.name } as const;
const AUTHOR = { ...PLUGIN, name: "Bots" } as const;
const TRIES_MAX = 3;
const ENTRIES = 50;
const PAGE = 100;
/** How long an answer may take to start the asking session's next run. */
const ANSWER_MS = 60_000;
/** How long a session may take to show the run that a retry started, in place of the one before. */
const RETRY_MS = 10_000;
const DETAIL_MAX = 1_000;
/** How often it is looked whether a session that takes long to get a message is still there. */
const GONE_MS = 1_000;
/** How long after a Drop its session is still looked at to archive it. */
const KEPT_MS = 24 * 3_600_000;
/** How long after its mark an archiving still counts as this plugin's own. */
const ARCHIVING_MS = 2_000;

type Server = Pick<Host<PiRoamPrincipal>, "root">;
type Ids = Pick<JobRow, "bot" | "coordinator" | "project" | "asker">;
const asWorkspace = (session: SessionId) => session as unknown as WorkspaceId;

/** Where a bot or coordinator lives; undefined once it is gone. */
export async function homeOf(thing: string, ctx: Call): Promise<WorkspaceId | undefined> {
	try {
		return (await ctx.get(ThingPlace, { thing: thing as never })).workspace.value;
	} catch {
		ctx.abortSignal?.throwIfAborted();
		return undefined;
	}
}

/** The project's own bot; undefined when a person deleted it. */
export async function botOf(project: WorkspaceId, ctx: Call): Promise<BotId | undefined> {
	const { list } = await ctx.get(ThingsList, { workspace: project, kind: BotKind.name, from: "" });
	const rows = await list.watch(ctx);
	const row = rows.value.rows.find(({ from }) => from === null);
	await rows.stop();
	return row && idOf(BotKind, row);
}

async function tookOn(coordinator: CoordinatorId, session: SessionId, ctx: Call): Promise<boolean> {
	const store = await ctx.get(BotsStore, {});
	const rows = await allOf((options) => store.sessions.ofCoordinator.page({ coordinator }, PAGE, ctx, options));
	return rows.some((one) => one.session === session);
}

/** Whether `asker` may hear of the coordinator's jobs: it took it on and is still below its place. */
export async function holds({ coordinator, asker }: Pick<Ids, "coordinator" | "asker">, ctx: Call): Promise<boolean> {
	const home = await homeOf(coordinator, ctx);
	if (home === undefined || !(await tookOn(coordinator, asker, ctx))) return false;
	return (await standingNow(home, asWorkspace(asker), ctx)).below;
}

/** Whether nothing hides the project, and the job's session in it, from who sees the coordinator. */
export async function isSeen(
	{ coordinator, project, session }: Pick<JobRow, "coordinator" | "project" | "session">,
	ctx: Call,
): Promise<boolean> {
	const home = await homeOf(coordinator, ctx);
	if (home === undefined || !(await standingNow(home, project, ctx)).open) return false;
	if (session === null) return true;
	const { below, nested, open } = await standingNow(project, asWorkspace(session), ctx);
	return below && open && !nested;
}

export const pausedAt = async (thing: string, coordinator: boolean, ctx: Call): Promise<boolean> => {
	const workspace = await homeOf(thing, ctx);
	return workspace === undefined || isPaused({ thing, coordinator, workspace, name: "" } as unknown as Bot, ctx);
};

export async function jobSettingsOf(project: WorkspaceId, bot: BotId, ctx: Call) {
	const held = withTicks(await ctx.get(BotKind.contract, { workspace: project, thing: bot }), "edit");
	if (held === undefined) throw new Error("the bot can't be read");
	return held;
}

/** What keeps the job from being opened now, or null. */
export async function hindrance(job: Ids, ctx: Call): Promise<"let-go" | "gone" | "paused" | "off" | null> {
	if (!(await holds(job, ctx))) return "let-go";
	if (!(await isSeen({ ...job, session: null }, ctx))) return "gone";
	if ((await pausedAt(job.coordinator, true, ctx)) || (await pausedAt(job.bot, false, ctx))) return "paused";
	return (await jobSettingsOf(job.project, job.bot, ctx)).jobSettings.value.mode === "off" ? "off" : null;
}

/**
 * What the job's project allows in advance now: nothing unless its jobs begin by themselves, nor for a session with a
 * calendar's mark, whose words anyone may have led to.
 */
export async function standingFor(
	{ project, bot, asker }: Pick<Ids, "project" | "bot" | "asker">,
	ctx: Call,
): Promise<Standing> {
	const held = await jobSettingsOf(project, bot, ctx);
	if (held.jobSettings.value.mode !== "on" || (await markOf(asker, ctx)) !== null) return NO_STANDING;
	return held.standing.value;
}

/** What of `given` is allowed now, by whoever allows it now. */
const stillOf = (given: Standing, now: Standing): Standing => ({
	push: given.push && now.push,
	pullRequest: given.pullRequest && now.pullRequest,
	merge: given.merge && now.merge,
	cleanUp: given.cleanUp && now.cleanUp,
	unattended: given.unattended && now.unattended,
});
/** What the job at work was told is allowed in advance and still is: nothing once its own session has read a calendar's words. */
export async function stillGiven(job: JobRow, ctx: Call): Promise<Standing> {
	const given = (await (await ctx.get(JobStore, {})).standing({ id: job.id }, ctx))?.given ?? NO_STANDING;
	if (job.session === null || (await markOf(job.session, ctx)) !== null) return NO_STANDING;
	return stillOf(given, await standingFor(job, ctx));
}
/** Allowed all the time since: one that was taken back and allowed anew is another. */
const isSame = (one: Grant | null, now: Grant | null): boolean => one?.person === now?.person && one?.at === now?.at;

/** What `person` allows now, with their name, which only they and the owners may read. */
export const grantOf = async (person: PersonId, host: Server, ctx: Call): Promise<Grant> => {
	const name = await host.root(async (own) => (await own.get(Person, { person })).info.value.name, ctx, {
		principal: { kind: "person", person, name: "" },
	});
	return { person, name, at: epochNow() };
};

/** What the job asked people for and what they said; undefined: nothing was asked. */
export const leaveOf = async (id: string, ctx: Call): Promise<Leave | undefined> =>
	(await (await ctx.get(JobStore, {})).leave.of.page({ id }, 1, ctx)).items[0];

/** Whether person `person` may edit `thing` at `workspace` now. */
export async function mayEdit(person: PersonId, thing: string, workspace: WorkspaceId, ctx: Call): Promise<boolean> {
	const callerKey = callerKeyOf({ kind: "person", person });
	const answer = await (await ctx.get(Things, {})).answerOf({ workspace, thing: thing as never, callerKey }, ctx);
	return answer?.ticks.includes("edit") === true;
}

const dropped = (why: JobRow["why"], more: Partial<Step> = {}): Step => ({
	state: "closed",
	why,
	closed: { outcome: "dropped", by: { kind: "plugin" }, note: "" },
	...more,
});
const messageOf = (error: unknown) => (error as Error).message.slice(0, DETAIL_MAX);

/** Whether `request` still waits for its answer. */
export const isUnanswered = async (request: RequestId, ctx: Call): Promise<boolean> =>
	(await ctx.get(RequestOutcomeOf, { request })).outcome.value.kind === "open";

/** Resolves once `request` waits no more. */
export async function answered(request: RequestId, ctx: Call): Promise<void> {
	await until((await ctx.get(RequestOutcomeOf, { request })).outcome, ({ kind }) => kind !== "open", ctx);
}

/** Takes job `id` as far as it goes now. `since`: when this server began. */
export async function followJob(id: string, host: Server, ctx: Call, since = epochNow()): Promise<void> {
	const store = await ctx.get(JobStore, {});
	const now = async () => (await store.jobs.one.page({ id }, 1, ctx)).items[0];
	let job = await now();
	if (job === undefined) return;
	// Dropped by a version that stopped the main agent alone.
	if (job.todo === "stop") {
		const to = { state: "stopping", stopAt: job.changedAt, todo: "none" } as const;
		job = (await store.step({ id, from: ["closed"], to }, ctx)) ?? job;
	}
	// Also where its session can't be seen any more: what was stopped has to end.
	if (job.state === "stopping") await endStopped(job, ctx);
	else if (job.state !== "closed" && !(await isSeen(job, ctx))) {
		const detail = (await lastBack(id, ctx))?.sent === false ? BACK_UNSENT : "";
		await store.step({ id, from: [job.state], to: dropped("gone", { report: null, detail }) }, ctx);
		return;
	}
	if (job.state === "asked") await followRequest(job, host, ctx);
	else if (isLeftFull(job)) await goOnFull(job, ctx);
	job = await now();
	if (job?.state === "opening") await open(job, ctx);
	const unsent = job && (await lastBack(id, ctx));
	if (unsent?.sent === false) {
		// As it is since the press, which may have come after it was read.
		job = await now();
		if (job !== undefined) await goOnWith(unsent, job, ctx);
		job = await now();
	}
	if (job !== undefined && job.state !== "asked" && job.state !== "opening") await followLeave(job, host, ctx);
	job = await now();
	if (job !== undefined && isGoing(job)) await followQuestions(job, host, ctx);
	job = await now();
	if (job?.state === "running" || job?.state === "waiting") {
		const back = await lastBack(id, ctx);
		// Sent back just now: the next look sends the note.
		if (back?.sent === false) return;
		await followRun(job, host, ctx, back);
	}
	job = await now();
	if (job?.retrying) await retry(job, ctx);
	job = await now();
	if (job !== undefined && job.tell > 0) await tell(job, ctx);
	if (job !== undefined && job.todo !== "none") await finish(job, host, ctx, since);
}

/** The job's questions, the first one first. */
export const questionsOf = async (id: string, ctx: Call): Promise<Question[]> => {
	const { questions } = await ctx.get(JobStore, {});
	return allOf((options) => questions.of.page({ id }, PAGE, ctx, options));
};

/** Why the coordinator can't answer the job now; `none`: it can. */
export async function whyHanded(job: JobRow, ctx: Call): Promise<Question["handed"]> {
	if (!(await holds(job, ctx)) || !(await isSeen(job, ctx)) || (await pausedAt(job.coordinator, true, ctx)))
		return "away";
	const isMarked = (await markOf(job.asker, ctx)) !== null || (await markOf(job.session!, ctx)) !== null;
	return isMarked ? "marked" : "none";
}

/** Brings each question of the job at work to its coordinator, or to a person, and the answer back. */
async function followQuestions({ id }: JobRow, host: Server, ctx: Call): Promise<void> {
	const store = await ctx.get(JobStore, {});
	for (const one of await questionsOf(id, ctx)) {
		if (!isOpen(one) && !one.untold) continue;
		const job = (await store.jobs.one.page({ id }, 1, ctx)).items[0];
		if (job === undefined || !isGoing(job) || job.session === null) return;
		await followQuestion(one, { ...job, session: job.session }, host, ctx);
	}
}

async function followQuestion(
	one: Question,
	job: JobRow & { session: SessionId },
	host: Server,
	ctx: Call,
): Promise<void> {
	const { id, session, asker } = job;
	const { number } = one;
	const store = await ctx.get(JobStore, {});
	const step = (to: Partial<Question>) => store.questionStep({ id, number, from: [one.state], to }, ctx);
	let now: Question | null = one;
	if (now.state === "coordinator") {
		const why = await whyHanded(job, ctx);
		const handed = why === "none" && Date.now() - now.at > QUESTION_MS ? "late" : why;
		if (handed !== "none") now = await step({ state: "person", handed });
		else if (!now.sent) {
			await note(asker, await markOf(session, ctx), ctx);
			await send(asker, questionText(job, now), `${id}:question:${number}`, ctx);
			now = await step({ sent: true });
		}
	}
	if (now?.state === "person") {
		if (now.request === null) {
			const { question, choices, advice, handed } = now;
			const isMarked = (await markOf(asker, ctx)) !== null || (await markOf(session, ctx)) !== null;
			const said = `${WHY_HANDED[handed]} The answer allows the job nothing.`;
			const why = isMarked ? `${said}\n${WHY_PASSED_ON}` : said;
			const input = { job: id, project: job.projectName, title: job.title, question, choices, advice, handed };
			const ask = {
				kind: "question",
				key: questionKey(id, number),
				job: id,
				project: job.project,
				session,
				number,
				input,
				why,
			} as const;
			const request = await askPeople(ask, await editorsOf(job, session, ctx), host, ctx);
			await store.questionStep({ id, number, from: ["person"], to: { request } }, ctx);
			return;
		}
		const reply = await replyTo(now.request, job, host, ctx);
		if (reply.kind === "open") return;
		if (reply.kind === "outsider") {
			// Who may not answer for the project closed it: its Editors are asked anew.
			await store.questionStep({ id, number, from: ["person"], to: { request: null } }, ctx);
			await forgetAsked(questionKey(id, number), id, ctx);
			return;
		}
		const answer = answerIn(reply);
		const to = { state: answer === null ? "unanswered" : "answered", answer, untold: true } as const;
		now = await store.questionStep({ id, number, from: ["person"], to }, ctx);
		await forgetAsked(questionKey(id, number), id, ctx);
	}
	if (now?.untold !== true) return;
	if (now.answer?.by === "coordinator") await note(session, await markOf(asker, ctx), ctx);
	await send(session, answeredText(now), `${id}:answer:${number}`, ctx, "steer");
	const told = { untold: false, toldAt: epochNow() };
	await store.questionStep({ id, number, from: [now.state], to: told }, ctx);
	const after = (await store.jobs.one.page({ id }, 1, ctx)).items[0];
	// Stopped or reported meanwhile: what the message started ends.
	if (after === undefined || !isGoing(after))
		await endWork(session, after?.stopAt ?? after?.changedAt ?? epochNow(), ctx);
}

/**
 * The Editors of the job's project who may answer at its session too. Pi names an owner without a role of their own beside
 * nobody else: refused together, the others are asked, and the owner where there are none.
 */
async function editorsOf({ bot, project }: JobRow, session: SessionId, ctx: Call): Promise<Audiences> {
	const { persons } = await ctx.get(RolePersons, { workspace: PI_WORKSPACE });
	const things = await ctx.get(Things, {});
	const at = { workspace: session as unknown as WorkspaceId, thing: session as never };
	const all: PersonId[] = [];
	const owners: PersonId[] = [];
	for (const person of persons.value) {
		const callerKey = callerKeyOf({ kind: "person", person });
		// Rename is what an Editor of a workspace has there.
		const isThere = (await things.answerOf({ ...at, callerKey }, ctx))?.ticks.includes("rename") === true;
		if (!isThere || !(await mayEdit(person, bot, project, ctx))) continue;
		all.push(person);
		if ((await ctx.get(OwnerAccess, { callerKey })).owner.value) owners.push(person);
	}
	return [all, all.filter((person) => !owners.includes(person)), owners].filter(({ length }) => length > 0);
}

/** `none`: nobody answered it, and nobody can any more. `outsider`: somebody did who isn't Editor in the project. */
type Reply =
	| { readonly kind: "open" | "none" | "outsider" | "declined" }
	| { readonly kind: "yes"; readonly by: Grant; readonly result: unknown };
/** What became of a request about the job. It is answered at the job's session, which may have Editors of its own. */
async function replyTo(request: RequestId, job: JobRow, host: Server, ctx: Call): Promise<Reply> {
	const outcome = await outcomeOf(request, ctx);
	if (outcome.kind === "open") return { kind: "open" };
	if (outcome.kind !== "resolved" && outcome.kind !== "declined") return { kind: "none" };
	const person = outcome.kind === "resolved" ? outcome.answers[0]?.person : outcome.by;
	// Removed from Pi since: nothing says any more who it was. Their no still counts, a yes needs somebody who gave it.
	if (!person) return { kind: outcome.kind === "declined" ? "declined" : "none" };
	if (!(await mayEdit(person, job.bot, job.project, ctx))) return { kind: "outsider" };
	if (outcome.kind === "declined") return { kind: "declined" };
	return { kind: "yes", by: await grantOf(person, host, ctx), result: outcome.result };
}

/** The answer to a question of a job; null: none was given. */
function answerIn(reply: Reply): Question["answer"] {
	if (reply.kind !== "yes") return null;
	const { choice, text } = reply.result as { choice?: string; text?: string };
	const said = [choice, text].filter(Boolean).join("\n");
	return said === "" ? null : { by: "person", name: reply.by.name, text: said, at: reply.by.at };
}

const askedFor = async (job: string, ctx: Call): Promise<Asked[]> => {
	const { asked } = await ctx.get(AskedStore, {});
	return allOf((options) => asked.ofJob.page({ job }, PAGE, ctx, options));
};
async function forgetAsked(key: string, job: string, ctx: Call): Promise<void> {
	for (const row of await askedFor(job, ctx)) if (row.key === key) await dropAsked(row, ctx);
}

/** Whether the job still waits for the answer. */
async function isWanted(row: Asked, ctx: Call): Promise<boolean> {
	if (row.kind === "question")
		return (await questionsOf(row.job, ctx)).some(({ number, state }) => number === row.number && state === "person");
	const leave = await leaveOf(row.job, ctx);
	return leave !== undefined && leave.open !== null && leave.round === row.round;
}

/**
 * Takes out of every Inbox what people are asked for a job that no longer asks it: somebody allowed it on its row, or the
 * job is over. What one of them answered before that still counts. `job`: of that one alone.
 */
export async function closeAsked(host: Server, ctx: Call, job?: string): Promise<void> {
	const { asked } = await ctx.get(AskedStore, {});
	const all = () => allOf((options) => asked.all.page({}, PAGE, ctx, options));
	for (const row of job === undefined ? await all() : await askedFor(job, ctx)) {
		try {
			if (!(await isWanted(row, ctx))) await closeOne(row, host, ctx);
		} catch (error) {
			ctx.abortSignal?.throwIfAborted();
			reportError(`bots: closing what was asked for job ${row.job}`, error, ctx);
		}
	}
}

async function closeOne(row: Asked, host: Server, ctx: Call): Promise<void> {
	const { request, stays } = await takeBackAsked(row, host, ctx);
	const store = await ctx.get(JobStore, {});
	const job = (await store.jobs.one.page({ id: row.job }, 1, ctx)).items[0];
	if (request !== null && job !== undefined) {
		const reply = await replyTo(request, job, host, ctx);
		if (reply.kind === "open" && !stays) return;
		const answer = row.kind === "question" ? answerIn(reply) : null;
		if (row.kind === "leave") await takeLeave(row.job, row.round, row.input.needs, reply, ctx);
		else if (answer !== null) {
			// The job is over, so its agent hears nothing of it; its row shows what was said.
			const to = { state: "answered", answer, untold: false } as const;
			await store.questionStep({ id: row.job, number: row.number, from: ["over"], to }, ctx);
		}
	}
	await dropAsked(row, ctx);
}

/** Stores what came of question `round` of the job, which asked for `kinds`. */
async function takeLeave(id: string, round: number, kinds: StandingKind[], reply: Reply, ctx: Call): Promise<void> {
	const by = reply.kind === "yes" ? reply.by : null;
	const isRefused = reply.kind === "declined";
	await (await ctx.get(JobStore, {})).leaveSettled({ id, round, kinds, by, isRefused }, ctx);
}

/** Asks people for what the job at work needs, takes their answer, and tells its agent. */
async function followLeave(followed: JobRow, host: Server, ctx: Call): Promise<void> {
	const { id, session } = followed;
	const store = await ctx.get(JobStore, {});
	const now = async () => (await store.jobs.one.page({ id }, 1, ctx)).items[0];
	let leave = await leaveOf(id, ctx);
	if (leave === undefined || session === null) return;
	if (leave.open !== null) await settleLeave(followed, leave, host, ctx);
	leave = await leaveOf(id, ctx);
	let job = await now();
	if (leave === undefined || job === undefined || !isGoing(job)) return;
	if (leave.untold) {
		await send(session, leaveText(leave), `${id}:leave:${leave.rev}`, ctx, "steer");
		await store.leaveTold({ id, rev: leave.rev }, ctx);
		job = await now();
		// Stopped or reported meanwhile: what the message started ends.
		if (job === undefined || !isGoing(job)) {
			await endWork(session, job?.stopAt ?? job?.changedAt ?? epochNow(), ctx);
			return;
		}
	}
	const asked = await store.askLeave({ id }, ctx);
	if (asked?.open == null || asked.open.request !== null) return;
	const { project, bot, title, goal, projectName, asker } = job;
	const isMarked = (await markOf(asker, ctx)) !== null || (await markOf(session, ctx)) !== null;
	const { round } = asked;
	const said = `For its own work alone, until it is closed: ${asksFor(asked.open.kinds)}.`;
	const why = isMarked ? `${said}\n${WHY_PASSED_ON}` : said;
	const input = { job: id, workspace: project, bot, project: projectName, title, goal, needs: asked.open.kinds };
	const ask = { kind: "leave", key: leaveKey(id, round), job: id, project, session, round, input, why } as const;
	const request = await askPeople(ask, await editorsOf(job, session, ctx), host, ctx);
	await store.leaveAsked({ id, round, request }, ctx);
}

/** Takes the answer that came to what the session's job asks for: once the job is reported nobody looks for it. */
export async function takeLeaveAnswer(session: SessionId, host: Server, ctx: Call): Promise<void> {
	const job = (await (await ctx.get(JobStore, {})).jobs.ofSession.page({ session }, 1, ctx)).items[0];
	const leave = job && (await leaveOf(job.id, ctx));
	if (job !== undefined && leave !== undefined) await settleLeave(job, leave, host, ctx);
}

async function settleLeave(job: JobRow, { open, round }: Leave, host: Server, ctx: Call): Promise<void> {
	if (open === null || open.request === null) return;
	const { id } = job;
	const reply = await replyTo(open.request, job, host, ctx);
	if (reply.kind === "open") return;
	// Who may not answer for the project closed it: its Editors are asked anew.
	if (reply.kind === "outsider") await (await ctx.get(JobStore, {})).leaveAnew({ id, round }, ctx);
	else await takeLeave(id, round, open.kinds, reply, ctx);
	await forgetAsked(leaveKey(id, round), id, ctx);
}

async function followRequest(job: JobRow, host: Server, ctx: Call): Promise<void> {
	const store = await ctx.get(JobStore, {});
	const { id, project, bot, title, goal, doneWhen } = job;
	const step = (to: Step, tell = false) => store.step({ id, from: ["asked"], to, tell }, ctx);
	let { request } = job;
	if (request === null) {
		const needs = (await leaveOf(id, ctx))?.needs ?? [];
		// In the request itself, which never changes: whoever approves it by any page saw what that allows.
		const asks = [
			`The coordinator ${job.coordinatorName} asks for it.`.slice(0, 500),
			...(needs.length === 0 ? [] : [`Approving it also allows, for its own work alone: ${asksFor(needs)}.`]),
		].join("\n");
		const names = { coordinator: job.coordinatorName, project: job.projectName };
		try {
			// By the job's id: asked again after a crash, it is the same request.
			({ request } = await raiseAsServer(
				await ctx.get(Things, {}),
				JobRequest,
				{
					workspace: project,
					input: { job: id, workspace: project, bot, ...names, title, goal, doneWhen },
					why: (await markOf(job.asker, ctx)) === null ? asks : `${asks}\n${WHY_PASSED_ON}\n${WHY_SEEN}`,
					by: { kind: "agent", session: job.asker },
					key: id,
				},
				ctx,
			));
		} catch (error) {
			if (!isChordError(error, "invalid")) throw error;
			await step({ state: "failed", why: "not-made", detail: messageOf(error) }, true);
			return;
		}
		await step({ request });
	}
	const outcome = (await ctx.get(RequestOutcomeOf, { request })).outcome.value;
	if (outcome.kind === "open") return;
	if (outcome.kind === "declined") {
		const by = { kind: "person", person: outcome.by } as const;
		const closed = { outcome: "dropped", by, note: outcome.why ?? "" } as const;
		await step({ state: "closed", why: "declined", closed }, true);
		return;
	}
	if (outcome.kind !== "resolved") {
		await step(dropped("expired"));
		return;
	}
	const person = outcome.answers[0]?.person;
	const always = (outcome.result as { choice?: string } | null)?.choice === "always";
	if (always && person !== undefined && (await mayEdit(person, bot, project, ctx))) {
		const held = await jobSettingsOf(project, bot, ctx);
		const { max, mode } = held.jobSettings.value;
		if (mode !== "on") await held.setJobs({ mode: "on", max }, ctx);
	}
	if (await hinder(job, ctx)) return;
	const may = person !== undefined && (await mayEdit(person, bot, project, ctx));
	const by = may ? { by: await grantOf(person, host, ctx) } : {};
	await store.begin({ id, ...(person !== undefined && { approvedBy: person }), ...by }, ctx);
}

/** Opens one an older version left `full`, once nothing hinders it. What else its approval set was set then. */
async function goOnFull(job: JobRow, ctx: Call): Promise<void> {
	if (job.request === null || (await hindrance(job, ctx)) !== null) return;
	const outcome = (await ctx.get(RequestOutcomeOf, { request: job.request })).outcome.value;
	const person = outcome.kind === "resolved" ? outcome.answers[0]?.person : undefined;
	if (person === undefined) return;
	await (await ctx.get(JobStore, {})).begin({ id: job.id, approvedBy: person }, ctx);
}

/** Ends a job that may not be opened any more. */
async function hinder(job: JobRow, ctx: Call): Promise<boolean> {
	const why = await hindrance(job, ctx);
	if (why === null) return false;
	const over = why === "let-go" || why === "gone";
	// One that was being opened when all work was stopped was stopped by whoever pressed that.
	const stop = why === "paused" && job.state === "opening" ? await stopNow(ctx) : undefined;
	const isHeld = stop?.held.some((thing) => thing === job.bot || thing === job.coordinator) === true;
	const by = isHeld ? { stoppedBy: stop.by, stopAt: epochNow() } : {};
	const to: Step = over ? dropped(why) : { state: "failed", why, ...by };
	await (await ctx.get(JobStore, {})).step({ id: job.id, from: [job.state], to, tell: !over }, ctx);
	return true;
}

/**
 * What is allowed in advance where the opening goes on, null where it doesn't. Where jobs are no longer always allowed, or something is no longer allowed in advance that
 * was as it was asked for, a person is asked, unless one approved this job.
 */
async function goesOn(job: JobRow, ctx: Call): Promise<Standing | null> {
	if (await hinder(job, ctx)) return null;
	const now = await standingFor(job, ctx);
	// Only one that was asked for has a request, and only an approval took it on from there.
	if (job.request !== null) return { ...now, unattended: null };
	const store = await ctx.get(JobStore, {});
	const given = (await store.standing({ id: job.id }, ctx))?.given ?? NO_STANDING;
	const isAllowed = STANDING_RULES.every((rule) => given[rule] === null || isSame(given[rule], now[rule]));
	if (isAllowed && (await jobSettingsOf(job.project, job.bot, ctx)).jobSettings.value.mode === "on")
		return { ...now, unattended: given.unattended };
	const to = { state: "asked", tries: 0 } as const;
	await store.step({ id: job.id, from: ["opening"], to }, ctx);
	return null;
}

async function open(job: JobRow, ctx: Call): Promise<void> {
	const store = await ctx.get(JobStore, {});
	const { id, project, title, mark } = job;
	const step = (to: Step, tell = false) => store.step({ id, from: ["opening"], to, tell }, ctx);
	// It may have gone out just before the server stopped: its agent is at work by what it was told then.
	if (job.session !== null)
		try {
			if (await hasGoal(id, job.session, ctx)) {
				await step({ state: "running", openedAt: epochNow() });
				return;
			}
		} catch (error) {
			ctx.abortSignal?.throwIfAborted();
			// Nobody knows whether it has the goal, so nobody is asked; it counts as a try, and a pause ends it all the same.
			if (await hinder(job, ctx)) return;
			const tries = job.tries + 1;
			if (tries >= TRIES_MAX)
				await step({ state: "failed", why: "not-made", detail: messageOf(error), tries }, true);
			else await step({ tries });
			return;
		}
	if ((await goesOn(job, ctx)) === null) return;
	if (job.tries >= TRIES_MAX) {
		await step({ state: "failed", why: "not-made" }, true);
		return;
	}
	if ((await step({ tries: job.tries + 1 })) === null) return;
	try {
		let { session } = job;
		if (session === null) {
			// It may have been made just before the server stopped: with the model it was asked for then.
			const made = (await rowsOf(BotSessions.name, project, ctx)).find((row) => row.name.endsWith(`[${mark}]`));
			const [model] = (await store.model.of.page({ id }, 1, ctx)).items;
			if (made === undefined && model !== undefined && "why" in (await offeredIn(project, model.choice, ctx))) {
				const detail = `Its model ${line(model.name)} at thinking ${model.choice.thinking} isn't offered to new sessions of the project any more. No other was taken in its place.`;
				await step({ state: "failed", why: "not-made", detail }, true);
				return;
			}
			const name = `${title} [${mark}]`;
			const args = {
				workspace: project,
				name,
				input: { shared: true, ...(model && { model: model.choice }) },
				by: PLUGIN,
			};
			const workspace =
				made?.row ?? (await makeWorkspace(await ctx.get(Things, {}), SessionWorkspace, args, ctx)).workspace;
			session = workspace as unknown as SessionId;
			if ((await step({ session })) === null) return;
		}
		const place = withTicks(await ctx.get(Workspace, { workspace: asWorkspace(session) }), "rename");
		if (place?.info.value.name.endsWith(`[${mark}]`)) await place.setName({ name: title }, ctx);
		// Again: making it took a while.
		const given = await goesOn({ ...job, session }, ctx);
		if (given === null) return;
		const leave = await store.stand({ id, given }, ctx);
		await noteTold(session, job.asker, ctx);
		await send(session, goalText(job, given, leave), id, ctx);
		await step({ state: "running", openedAt: epochNow() });
	} catch (error) {
		ctx.abortSignal?.throwIfAborted();
		if (job.tries + 1 < TRIES_MAX) throw error;
		await step({ state: "failed", why: "not-made", detail: messageOf(error) }, true);
	}
}

async function hasGoal(id: string, session: SessionId, ctx: Call): Promise<boolean> {
	const store = await ctx.get(JobStore, {});
	if ((await store.standing({ id }, ctx))?.isSent !== true || (await rowNow(session, ctx)) === undefined) return false;
	return whileThere(session, async () => (await ctx.get(JobSession, { session })).hasGoal({ job: id }, ctx), ctx);
}

async function send(
	session: SessionId,
	text: string,
	requestId: string,
	ctx: Call,
	whenBusy: "followUp" | "steer" = "followUp",
): Promise<void> {
	await sendAs(session, { text, author: AUTHOR, requestId, whenBusy }, ctx);
}

type Sent = Parameters<Awaited<ReturnType<typeof controlOf>>["send"]>[0];
const controlOf = (session: SessionId, ctx: Call) => ctx.get(SessionControl, { session });

export const sendAs = (session: SessionId, message: Sent, ctx: Call): Promise<void> =>
	whileThere(session, async () => void (await (await controlOf(session, ctx)).send(message, ctx)), ctx);

/** What `act` gives. Gives up once the session is gone: Pi would wait a minute for it, and all that comes after with it. */
async function whileThere<A>(session: SessionId, act: () => Promise<A>, ctx: Call): Promise<A> {
	const { context, cancel } = withCancel(ctx);
	const gone = async (): Promise<never> => {
		do await sleep(GONE_MS, context);
		while ((await rowNow(session, ctx)) !== undefined);
		throw new Error(`session ${session} went while it was called`);
	};
	try {
		return await Promise.race([act(), gone()]);
	} finally {
		cancel();
	}
}

/** The last thing the session's agent said, which stands where a report is missing. */
export async function lastAnswer(session: SessionId, ctx: Call) {
	const read = async () => (await controlOf(session, ctx)).answer({ entries: ENTRIES }, ctx);
	const { answers } = await whileThere(session, read, ctx);
	const summary = (answers.at(-1)?.text ?? "").slice(0, REPORT_MAX);
	return { outcome: "none", summary, evidence: "" } as const;
}

/** What the session still asks people. */
export const openRequests = (session: SessionId, host: Server, ctx: Call) =>
	host.root(
		async (own) => {
			const requests = await own.get(SessionRequests, { session });
			return allOf(async ({ after }) => {
				const { rows, next } = await requests.page({ closed: false, limit: PAGE, ...(after && { after }) }, own);
				return next === undefined ? { items: rows } : { items: rows, next };
			});
		},
		ctx,
		// As the session's worker, whose requests alone these are.
		{ principal: { kind: "worker", session } },
	);

/** A request of the session that a person has to answer for it to go on; null for none. */
export async function openRequest(session: SessionId, host: Server, ctx: Call): Promise<RequestId | null> {
	return (await openRequests(session, host, ctx)).find(({ type }) => !ASIDE.includes(type))?.request ?? null;
}

/**
 * Whether the session waits for a person: it asked something that nobody answered. A run ends when it asks, and the
 * answer starts the next one, for which `answered` leaves a moment.
 */
async function askedBy(session: SessionId, answeredAt: number, host: Server, ctx: Call) {
	if ((await openRequest(session, host, ctx)) !== null) return "open";
	return host.root(
		async (own) => {
			const requests = await own.get(SessionRequests, { session });
			const [last] = (await requests.page({ closed: true, limit: 1 }, own)).rows;
			const { closedAt = 0 } = last ?? {};
			return closedAt > answeredAt && Date.now() - closedAt < ANSWER_MS ? "answered" : "none";
		},
		ctx,
		{ principal: { kind: "worker", session } },
	);
}

/** Whether a job that ended by itself is tried again: once, while nothing keeps it from being opened. */
async function mayRetry(job: JobRow, ctx: Call): Promise<boolean> {
	return job.retries < (await settingsAt(job.project, ctx)).retries && (await hindrance(job, ctx)) === null;
}

/** Has a job at work stopped; `endStopped` ends what is at work there. */
export const stopStep = (stoppedBy: PersonId | null): Step => ({
	...{ state: "stopping", why: "run-stopped", stoppedBy, stopAt: epochNow(), left: "" },
});

/** What of the job, stopped at `at`, is still at work in its session; empty: nothing. */
export async function endWork(session: SessionId, at: number, ctx: Call, isDrop = false): Promise<string> {
	if ((await rowNow(session, ctx)) === undefined) return "";
	try {
		const { left } = await (await ctx.get(JobSession, { session })).stop({ at, isDrop }, ctx);
		return left.join(", ").slice(0, DETAIL_MAX);
	} catch (error) {
		ctx.abortSignal?.throwIfAborted();
		reportError("bots: stopping a job", error, ctx);
		return "unknown, as its session doesn't answer";
	}
}

/** The sessions where a late message is being ended, each as often: one may look at rest just before others' run begins. */
const endingIn = new Map<SessionId, number>();
export const isEndingIn = (session: SessionId): boolean => endingIn.has(session);

/** Ends what a late message started in `session`. Stop all work looks there again until it has, and ends what goes on after it. */
export async function endMessage(
	session: SessionId,
	message: { readonly from: SessionId; readonly requestId: string },
	ctx: Call,
): Promise<void> {
	endingIn.set(session, (endingIn.get(session) ?? 0) + 1);
	try {
		await (await ctx.get(JobSession, { session })).endMessage(message, ctx);
	} finally {
		const others = endingIn.get(session)! - 1;
		if (others === 0) endingIn.delete(session);
		else endingIn.set(session, others);
	}
}

/** Goes on ending a stopped job. It counts as stopped, or dropped, only once nothing of it is at work. */
export async function endStopped({ id, session, stopAt, closed, left: before }: JobRow, ctx: Call): Promise<void> {
	const store = await ctx.get(JobStore, {});
	const left = session === null ? "" : await endWork(session, stopAt!, ctx, closed !== null);
	if (left === "") await store.rested({ id, at: stopAt }, ctx);
	else if (left !== before) await store.step({ id, from: ["stopping"], to: { left }, tell: before === "" }, ctx);
}

/**
 * Sends the message of a retry, once: its id is its own. A person may stop, drop or see the job reported between the step
 * that decided it and the message; then the run it started ends at once.
 */
async function retry(job: JobRow, ctx: Call): Promise<void> {
	const store = await ctx.get(JobStore, {});
	const { id, state, session, retries, changedAt } = job;
	const sent = { retrying: false, why: "none", detail: "" } as const;
	if (state === "running") {
		// Sent back, it may be tried once more, which is another message.
		const back = await lastBack(id, ctx);
		const since = back === undefined ? "" : `:${back.reportedAt}`;
		await send(
			session!,
			retryText(job, await stillGiven(job, ctx), await leaveOf(id, ctx)),
			`${id}:retry:${retries}${since}`,
			ctx,
		);
		if ((await store.step({ id, from: ["running"], to: sent }, ctx)) !== null) return;
	}
	const now = (await store.jobs.one.page({ id }, 1, ctx)).items[0];
	if ((await endWork(session!, now?.stopAt ?? now?.changedAt ?? changedAt, ctx)) === "") await store.sent({ id }, ctx);
}

/** The last report of the job that a person sent back. */
export const lastBack = async (id: string, ctx: Call): Promise<Back | undefined> =>
	(await (await ctx.get(JobStore, {})).backs.of.page({ id }, 1, ctx)).items[0];

const backId = ({ id, reportedAt }: Pick<Back, "id" | "reportedAt">) => `${id}:back:${reportedAt}`;

/** Whether the job was sent back with a note its agent hasn't read yet: what it reports now is no answer to that. */
export async function isNoteUnread({ session, state }: JobRow, back: Back | undefined, ctx: Call): Promise<boolean> {
	if (back === undefined || session === null) return false;
	return (
		(!back.sent && isGoing({ state })) ||
		(await ctx.get(JobSession, { session })).isQueued({ requestId: backId(back) }, ctx)
	);
}

/** Sends the note a job was sent back with, once and as its person's own message; as in `retry`, not after a Stop. */
export async function goOnWith({ id, reportedAt, note, person, name }: Back, job: JobRow, ctx: Call): Promise<void> {
	const store = await ctx.get(JobStore, {});
	const session = job.session!;
	if (!isGoing(job)) {
		if (isBackUnsent(job)) return;
		try {
			// It may have gone out just before the server stopped.
			const asked = { person, requestId: backId({ id, reportedAt }) };
			const hasGot =
				(await rowNow(session, ctx)) !== undefined &&
				(await (await ctx.get(JobSession, { session })).hasGot(asked, ctx));
			await (hasGot ? store.backSent({ id, reportedAt }, ctx) : store.backUnsent({ id, reportedAt }, ctx));
		} catch (error) {
			ctx.abortSignal?.throwIfAborted();
			reportError("bots: asking for a note", error, ctx);
		}
		return;
	}
	const author = { kind: "person", person, name } as const;
	const message = { text: note, author, requestId: backId({ id, reportedAt }), whenBusy: "steer" } as const;
	await sendAs(session, message, ctx);
	// What counts from now on is the run it starts. Stopped meanwhile, that ends too: up to now, for the note is a person's.
	const isOn = (await store.step({ id, from: ["running", "waiting"], to: {} }, ctx)) !== null;
	if (!isOn && (await endWork(session, epochNow(), ctx)) !== "") return;
	await store.backSent({ id, reportedAt }, ctx);
}

/** `isBack`: a person sent it back at some time. */
async function followRun(job: JobRow, host: Server, ctx: Call, last?: Back): Promise<void> {
	const { id, state, session } = job;
	const isBack = last !== undefined;
	const back = last?.reportedAt ?? null;
	if (job.retrying) return;
	const row = await rowNow(session!, ctx);
	if (!row?.summary) return;
	const store = await ctx.get(JobStore, {});
	const step = (to: Step, tell = false) => store.step({ id, from: ["running", "waiting"], to, tell, back }, ctx);
	const { run, busy, answeredAt, reason } = row.summary;
	const isFresh = (job.retries > 0 || isBack) && Date.now() - job.changedAt < RETRY_MS;
	// The run before it was sent back may have been stopped; a Stop since then is told by `JobRun`.
	if (run === "stopped" && isBack && isFresh) return;
	// What a person's Stop leaves, and nothing tells it from another's: never tried again, whatever still works there.
	if (run === "stopped") {
		const report = await lastAnswer(session!, ctx);
		const to = { state: "stopped", why: "run-stopped", detail: STOPPED_IN_SESSION, report } as const;
		await step({ ...to, stopAt: epochNow() }, true);
		return;
	}
	const leave = await leaveOf(id, ctx);
	const questions = await questionsOf(id, ctx);
	const toldAt = Math.max(leave?.toldAt ?? 0, ...questions.map((one) => one.toldAt ?? 0));
	// What it was told starts its next run in a moment.
	const isWoken = answeredAt <= toldAt && Date.now() - toldAt < ANSWER_MS;
	const hasRested = run === "idle" && busy === 0 && answeredAt !== 0 && !isWoken;
	const isBefore = isFresh && answeredAt <= job.changedAt;
	const rests = hasRested && !isBefore;
	const isWithPeople = (leave !== undefined && isAsking(leave)) || questions.some(({ state }) => state === "person");
	const asked = rests && isWithPeople ? "open" : await askedBy(session!, answeredAt, host, ctx);
	// It needs no person then: the page says that it waits for its coordinator.
	const waitsForAgent = rests && questions.some((one) => one.state === "coordinator" || one.untold);
	if (asked === "open") {
		if (state !== "waiting") await step({ state: "waiting" });
	} else if (
		busy > 0 ||
		run === "busy" ||
		isBefore ||
		waitsForAgent ||
		(run === "idle" && (answeredAt === 0 || isWoken || asked === "answered"))
	) {
		if (state !== "running") await step({ state: "running" });
	} else {
		if (await mayRetry(job, ctx)) {
			const why = run === "failed" ? "run-failed" : "no-report";
			await step({ state: "running", why, detail: reason ?? "", retries: job.retries + 1, retrying: true });
			return;
		}
		const report = await lastAnswer(session!, ctx);
		if (run === "failed") await step({ state: "failed", why: "run-failed", detail: reason ?? "", report }, true);
		else await step({ state: "stopped", why: "no-report", report }, true);
	}
}

/** Marks `reader`, who is about to be given what the job keeps of the words of its session and of the one that asked for it. */
export async function noteWords(reader: SessionId, job: JobRow, ctx: Call): Promise<void> {
	const { asker, session, report, detail, left, approvedBy, closed } = job;
	if (closed?.by.kind === "agent" && closed.note !== "") await noteTold(reader, closed.by.session, ctx);
	if (asker !== reader)
		await (approvedBy === null ? note(reader, await markOf(asker, ctx), ctx) : noteTold(reader, asker, ctx));
	if (session === null || (report === null && detail === "" && left === "")) return;
	// A person allowed the report of a session with the full mark, but not its last answer or what else is told of it.
	if (report !== null && report.outcome !== "none" && detail === "" && left === "")
		await noteTold(reader, session, ctx);
	else await note(reader, await markOf(session, ctx), ctx);
}

/** The sessions that had to do with a job: the one that asked, the one that worked on it and the one that closed it. */
export const sessionsWith = ({ asker, session, closed }: JobRow): SessionId[] => [
	asker,
	...(session === null ? [] : [session]),
	...(closed?.by.kind === "agent" ? [closed.by.session] : []),
];

/** The sessions whose words a job or a proposal still keeps, a settled one too. */
export async function sessionsInJobs(ctx: Call): Promise<SessionId[]> {
	const { jobs, proposals } = await ctx.get(JobStore, {});
	const open = await allOf((options) => jobs.open.page({}, PAGE, ctx, options));
	const closed = await allOf((options) => jobs.closedSince.page({ since: 0 as EpochMs }, PAGE, ctx, options));
	const proposed = await allOf((options) => proposals.all.page({}, PAGE, ctx, options));
	return [...[...open, ...closed].flatMap(sessionsWith), ...proposed.map(({ proposal }) => proposal.session)];
}

/** Tells the coordinator's session of the job's last change, once: the message has the change's own id. */
async function tell(job: JobRow, ctx: Call): Promise<void> {
	const { id, asker, coordinator, tell: news } = job;
	if (await pausedAt(coordinator, true, ctx)) return;
	const store = await ctx.get(JobStore, {});
	const hears = (await holds(job, ctx)) && (await isSeen(job, ctx));
	if (hears) {
		await noteWords(asker, job, ctx);
		await send(asker, newsText(job, (await lastBack(id, ctx))?.sent === true), `${id}:${news}`, ctx);
	}
	await store.told({ id, tell: news }, ctx);
}

/** Tells the session whose job was one too many, once; not while the coordinator is paused, nor once it is over. */
export async function tellBrake({ coordinator, asker, until }: Brake, ctx: Call): Promise<void> {
	const isOver = until <= Date.now();
	if (!isOver && (await pausedAt(coordinator, true, ctx))) return;
	if (!isOver && (await holds({ coordinator, asker }, ctx)))
		await send(asker, brakeText(until), `${coordinator}:brake:${until}`, ctx);
	await (await ctx.get(JobStore, {})).brakeTold({ coordinator, until }, ctx);
}

/** Whether nothing works or waits in the session, its subagents too, and no terminal is open there. */
async function restsNow(session: SessionId, ctx: Call): Promise<boolean> {
	const row = await rowNow(session, ctx);
	if (row === undefined || row.attention === "working" || (row.summary?.busy ?? 1) > 0) return false;
	const running = await (await ctx.get(SessionPrograms, {})).running({}, ctx);
	if (running === null || running.includes(session)) return false;
	return (await ctx.get(DreamWork, { session })).idle({}, ctx);
}

/**
 * Archives the session of an accepted or dropped job once it rests, its subagents too, with no terminal open. A dropped
 * job's stays where a person wrote after the job had ended, or when it hasn't come to rest within a day. Where Dream Mode
 * is still to read it, it is archived after that, and the day begins when the longest such wait would end; meanwhile a
 * person may go on in it, which keeps an accepted job's too.
 */
async function finish(job: JobRow, host: Server, ctx: Call, since: EpochMs): Promise<void> {
	const { id, session, project } = job;
	const store = await ctx.get(JobStore, {});
	const row = session === null ? undefined : await rowNow(session, ctx);
	if (session === null) {
		await store.done({ id, archivedAt: null }, ctx);
		return;
	}
	if (row === undefined) {
		// The last server may have ended right after this plugin archived it. Without its mark, or since this one began, a
		// person did, and nobody can ask whether the session was made Private before that.
		const marked = await store.archivedAt({ id }, ctx);
		const at = marked === null ? null : await archivedAtOf(session, project, host, ctx);
		const isOwn = at !== null && at < since && at >= marked! && at - marked! <= ARCHIVING_MS;
		await store.done({ id, archivedAt: isOwn ? at : null }, ctx);
		return;
	}
	const endedAt = await store.endedAt({ id }, ctx);
	const waited = (await everAwaited(ctx)).has(session);
	const keptMs = KEPT_MS + (waited ? waitMs((await dreamAt(project, ctx)).everyHours) : 0);
	if (endedAt !== null && Date.now() - job.changedAt > keptMs) {
		await store.done({ id, archivedAt: null }, ctx);
		return;
	}
	// Its coordinator hears of it only while the session is there.
	if (endedAt !== null && job.tell > 0) return;
	// Before anything starts the session's worker: this is asked once a minute, for days.
	if (await isAwaited(row, ctx)) return;
	if (!(await restsNow(session, ctx))) return;
	const wroteAfter = endedAt ?? (waited ? job.changedAt : null);
	const isTheirs = async () =>
		wroteAfter !== null && (await (await ctx.get(JobSession, { session })).wrote({ at: wroteAfter }, ctx));
	const above = withTicks(await ctx.get(Workspace, { workspace: row.parent }), "move");
	if (above === undefined) throw new Error(`the session of a job in ${project} can't be archived`);
	const archive = async () => {
		// Followed until it is archived, as nobody can ask that of it afterwards. Pi makes one change at a time and tells of
		// each before the next, so what came before the archiving is known once that has answered.
		const { info } = await ctx.get(Workspace, { workspace: asWorkspace(session) });
		const watch = await info.watch(ctx);
		let stayed = true;
		watch.start(async (call) => {
			if (call.kind !== "value") return;
			const { value } = call;
			if (!value.present || value.private || value.parent !== row.parent) stayed = false;
		});
		const wasSeen = await isSeen(job, ctx);
		// Again, as late as can be: a person may have written meanwhile.
		const rests = await restsNow(session, ctx);
		const theirs = rests && (await isTheirs());
		if (!rests || theirs) {
			await watch.stop();
			if (theirs) await store.done({ id, archivedAt: null }, ctx);
			return false;
		}
		await store.archiving({ id, at: wasSeen ? epochNow() : null }, ctx);
		try {
			await above.archiveWorkspace({ workspace: asWorkspace(session), archived: true }, ctx);
		} catch (error) {
			// Else a person's archiving right after it would count as this plugin's.
			await store.archiving({ id, at: null }, ctx);
			throw error;
		}
		const isOpen = wasSeen && stayed;
		await store.done({ id, archivedAt: isOpen ? await archivedAtOf(session, project, host, ctx) : null }, ctx);
		return true;
	};
	await archiveOnceRead(session, archive, ctx);
}

/** When `session` was archived in `project`; null: it isn't. An archive list is a person's: read as the machine's owner. */
export async function archivedAtOf(
	session: SessionId,
	project: WorkspaceId,
	host: Server,
	ctx: Call,
): Promise<EpochMs | null> {
	const person = await (await ctx.get(Things, {})).owner({}, ctx);
	return host.root(
		async (own) => {
			const held = await own.get(ArchivedList, { workspace: project, screen: uuidv7() });
			const open = await held.list.watch(own);
			try {
				for (let now = open.value; ; now = await until(held.list, (next) => next !== now, own)) {
					const row = now.rows.find(({ workspace }) => workspace === asWorkspace(session));
					if (row !== undefined || !now.moreAfter) return row?.archivedAt ?? null;
					await held.more(own);
				}
			} finally {
				await open.stop();
			}
		},
		ctx,
		{ principal: { kind: "person", person, name: "" } },
	);
}

/** What a person should know of the proposing session before they apply its text. */
async function warningOf(session: SessionId, ctx: Call): Promise<string[]> {
	try {
		return (await markOf(session, ctx)) === null ? [] : [WHY_PROPOSED];
	} catch (error) {
		ctx.abortSignal?.throwIfAborted();
		reportError("bots: looking whether a proposal's session read the calendar", error, ctx);
		return [WHY_UNREAD];
	}
}

export async function followProposal({ thing, coordinator, name, rev, proposal }: ProposalRow, ctx: Call) {
	const store = await ctx.get(JobStore, {});
	const settle = (to: Partial<Proposal>) => store.settle({ thing, to: { ...proposal, ...to } }, ctx);
	const workspace = await homeOf(thing, ctx);
	if (workspace === undefined) return;
	let { request } = proposal;
	if (request === null) {
		const of = { kind: coordinator ? "coordinator" : "bot", id: thing } as never;
		const { id, why, now, next } = proposal;
		try {
			({ request } = await raiseAsServer(
				await ctx.get(Things, {}),
				ProfileRequest,
				{
					workspace,
					input: { proposal: id, workspace, thing: of, name, now, next },
					// First, so that no words of the agent's push it down.
					why: [...(await warningOf(proposal.session, ctx)), why.slice(0, 500)].join("\n"),
					by: { kind: "agent", session: proposal.session },
					key: id,
				},
				ctx,
			));
		} catch (error) {
			if (!isChordError(error, "invalid")) throw error;
			await settle({ state: "closed", note: messageOf(error) });
			return;
		}
		await settle({ request });
	}
	const outcome = (await ctx.get(RequestOutcomeOf, { request })).outcome.value;
	if (outcome.kind === "open") return;
	const settled = { ...proposal, request: null };
	if (outcome.kind === "declined")
		return void (await settle({ ...settled, state: "declined", by: outcome.by, note: outcome.why ?? "" }));
	if (outcome.kind !== "resolved") return void (await settle({ ...settled, state: "closed" }));
	const by = outcome.answers[0]?.person ?? null;
	const end = (state: Proposal["state"]) => settle({ ...settled, state, by });
	if (by === null || !(await mayEdit(by, thing, workspace, ctx))) return void (await end("refused"));
	const { role, soul } = proposal.next;
	const bot = { thing, coordinator, workspace, name } as Bot;
	const isIn = (profile: { rev: number; role: string; soul: string }) =>
		profile.rev === rev + 1 && profile.role === role && profile.soul === soul;
	const held = await heldBot(bot, ctx);
	// Another text may have taken its place since the row was read.
	const last = (await store.proposals.of.page({ thing }, 1, ctx)).items[0]?.proposal;
	if (last?.id !== proposal.id || last.state !== "open") return;
	if (held.profile.value.rev === rev)
		await held.editProfile({ rev, role, soul }, ctx).catch((error: unknown) => {
			if (!isChordError(error, "invalid")) throw error;
		});
	// Read anew: a change by a person came first, or a server that stopped had applied it already.
	await end(isIn((await heldBot(bot, ctx)).profile.value) ? "applied" : "changed");
}
