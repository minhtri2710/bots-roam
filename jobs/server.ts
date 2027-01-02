// The jobs and proposals of a bot on the server: its members for them, and the loop that takes each one on.
import {
	allow,
	type Caller,
	type Context,
	type Ctx,
	callerKeyOf,
	constant,
	contribute,
	deny,
	type EpochMs,
	epochNow,
	type FacetHost,
	type Host,
	invalid,
	type PersonId,
	type PiRoamPrincipal,
	type RequestId,
	reportError,
	type Self,
	type SessionId,
	type Static,
	sleep,
	type ThingId,
	ThingPlace,
	uuidv7,
	type Watchable,
	Workspace,
	type WorkspaceId,
	withCancel,
} from "@earendil-works/pi-roam/v1";
import type { ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import { callerOfPrincipal, ServerRuntime, Things } from "@earendil-works/pi-roam/v1/server";
import { MachineConnections, type MachineKeep, reachMachine } from "@earendil-works/pi-roam/v1/server/environments";
import { inFolders, placeReachNow, reachablePath } from "@earendil-works/pi-roam/v1/server/files";
import { nearestDefaults } from "@earendil-works/pi-roam/v1/server/sessions";
import { marksOf, mayStandOutside } from "../calendar/mark.ts";
import {
	type BotId,
	type CoordinatorId,
	type Job,
	type JobClose,
	type JobModel,
	type JobSeen,
	type JobSettings,
	JobsForMe,
	NO_STANDING,
	PROGRESS_MAX,
	type Proposal,
	QUESTION_MS,
	REPORT_MAX,
	STANDING,
	type STANDING_RULES,
	type Standing,
	type StandingKind,
} from "../contract.ts";
import { everAwaited } from "../dream/hold.ts";
import { heldBot, locationOf, rowNow, settingsAt } from "../dream/places.ts";
import { botsPlugin } from "../plugin.ts";
import { peopleOnly } from "../src/people.ts";
import { standingNow } from "../src/place.ts";
import { attachHeld, attachProposal, givenAt, type Holds, opensArchived, type Server } from "../src/roles.ts";
import { EVERY } from "../src/store.ts";
import { byShown, UNNAMED } from "../src/stored.ts";
import { titled } from "../src/words.ts";
import { stopNow } from "../stopall/store.ts";
import { AskedStore, serveAskedStore } from "./asked-store.ts";
import { readChanges } from "./changes.ts";
import {
	BACK_UNSENT,
	type Changes,
	isBackUnsent,
	JobBack,
	JobChanges,
	JobProgress,
	JobQuestions,
	JobRun,
	JobTerms,
	MAY_RUN,
	type Progress,
	STOPPED_IN_SESSION,
} from "./contract.ts";
import {
	answered,
	archivedAtOf,
	botOf,
	closeAsked,
	endStopped,
	followJob,
	followProposal,
	grantOf,
	hindrance,
	holds,
	homeOf,
	isNoteUnread,
	isSeen,
	isUnanswered,
	jobSettingsOf,
	lastAnswer,
	lastBack,
	leaveOf,
	mayEdit,
	noteWords,
	openRequest,
	questionsOf,
	standingFor,
	stillGiven,
	stopStep,
	takeLeaveAnswer,
	tellBrake,
	whyHanded,
} from "./follow.ts";
import { messages } from "./messages.ts";
import { offeredIn } from "./model.ts";
import {
	allOf,
	type Back,
	isAsking,
	isGoing,
	isLeftFull,
	type JobRow,
	JobStore,
	type Leave,
	type Question,
	serveJobStore,
} from "./store.ts";
import { saidOf, wordsOf } from "./words.ts";

type Call = Ctx<PiRoamPrincipal>;
type Runtime = Watchable<{ readonly host: Pick<Host<PiRoamPrincipal>, "root" | "hold"> }>;

const BUSY_MS = 2_000;
const LOOK_MS = 60_000;
/** While people are asked something for a job: whatever ends the job takes that back soon. */
const ASKED_MS = 5_000;
const PAGE = 100;
/** Closed jobs a page gets. */
const CLOSED_SHOWN = 20;

let bell = Promise.withResolvers<void>();
const ring = () => {
	bell.resolve();
	bell = Promise.withResolvers();
};

const refused = (text: string) => invalid("args", `bots: ${text}`);

/**
 * One still being stopped is `running` for others, with why `run-stopped` and in `detail` what hasn't ended yet. The
 * `detail` of a dropped one begins with what a Drop can't end.
 */
const shownOf = (job: JobRow) => {
	const { state, why, detail, left } = job;
	if (state === "stopping") return { state: "running", why: "run-stopped", detail: left } as const;
	return { state, why, detail: wasEnded(job) ? [MAY_RUN, detail].filter(Boolean).join("\n") : detail };
};
/** Whether a Drop ended what was at work in its session. */
const wasEnded = ({ state, why, closed, openedAt }: JobRow) =>
	state === "closed" && closed?.outcome === "dropped" && openedAt !== null && why !== "gone";

type Seeing = { host: Runtime["value"]["host"]; caller: Caller; held: Holds; server: Server; live: Context };
/** Whether the caller can't open the job's session. */
async function isHidden({ session, state }: JobRow, { host, caller, held, server, live }: Seeing): Promise<boolean> {
	if (session === null) return false;
	const within = session as unknown as WorkspaceId;
	if (Object.hasOwn((await givenAt(held, server, within, caller, live)) ?? {}, within)) return false;
	return !(state === "closed" && (await opensArchived(host, within, caller, live)));
}

/** Of the notes the job was sent back with, the last one first, those that never reached its session and won't any more. */
const unsentOf = (job: JobRow, backs: readonly Back[]): Back[] =>
	backs.filter(({ sent }, i) => !sent && (i > 0 || job.state === "closed" || isBackUnsent(job)));
const isBy = ({ person }: Back, caller: Caller) => caller.kind === "person" && caller.person === person;

/** Whether a note of the caller's own is one of those. */
async function isOwnUnsent(job: JobRow, caller: Caller, ctx: Call): Promise<boolean> {
	const { backs } = await ctx.get(JobStore, {});
	const all = await allOf((options) => backs.of.page({ id: job.id }, PAGE, ctx, options));
	return unsentOf(job, all).some((back) => isBy(back, caller));
}

/**
 * `rows` as `caller` may see them: none of a project they don't see, nothing said in a session they can't open, but that their
 * own note never got there.
 */
export const attachJobs = (
	host: () => Runtime["value"]["host"],
	caller: Caller,
	stored: Watchable<JobRow[]>,
	mine = false,
	marks?: Watchable<unknown>,
) =>
	attachHeld<JobRow[], Job[]>(
		host,
		stored,
		async (rows, held, server, live) => {
			const seen: Job[] = [];
			for (const stored of rows) {
				const at = await givenAt(held, server, stored.project, caller, live);
				if (at === undefined || !Object.hasOwn(at, stored.project)) continue;
				const canAct = at[stored.bot]?.ticks.includes("edit") === true;
				if (mine && !canAct) continue;
				const words = await host().root((root) => wordsOf(stored, root), live);
				const row = {
					...stored,
					...words,
					...(await host().root((root) => saidOf({ ...stored, ...words }, root), live)),
				};
				const hidden = await isHidden(row, { host: host(), caller, held, server, live });
				const isUnsent = hidden && (await host().root((root) => isOwnUnsent(row, caller, root), live));
				const { asker, session, tries: _t, retries: _e, todo: _d, mark: _m, rev: _r, tell: _n, ...more } = row;
				const { retrying: _g, stoppedBy: _s, stopAt: _a, left: _l, approvedBy: _p, ...rest } = more;
				const seesIt = async (place: WorkspaceId) =>
					Object.hasOwn((await givenAt(held, server, place, caller, live)) ?? {}, place);
				const home = await held.read(`home:${row.coordinator}`, () => {
					const ref = server.hold(ThingPlace, { thing: row.coordinator }, live);
					return { ref, member: () => ref.workspace };
				});
				// Pi gives what stands above a project to who is in the project alone; a coordinator's name isn't for them.
				const seesAsker = await seesIt(asker as unknown as WorkspaceId);
				const named = (home !== undefined && (await seesIt(home))) || seesAsker;
				seen.push({
					...rest,
					...shownOf(row),
					...{ asker: seesAsker ? asker : UNNAMED, session: hidden ? UNNAMED : session, canAct, hidden },
					// The note too: who closed it may have written it from the report.
					closed: row.closed && {
						...row.closed,
						by: byShown(row.closed.by),
						...(hidden ? { note: "" } : {}),
					},
					...(named ? {} : { coordinatorName: "" }),
					...(hidden ? { report: null, detail: isUnsent ? BACK_UNSENT : "" } : {}),
				});
			}
			return seen;
		},
		undefined,
		marks,
	);

/** The members of both kinds. */
function followed(
	self: Self<PiRoamPrincipal>,
	{ thing, caller, of }: { thing: string; caller: Caller; of: "ofBot" | "ofCoordinator" },
) {
	const store = self.get(JobStore, {});
	const runtime = self.registry(ServerRuntime) as unknown as Runtime;
	return {
		jobs: () => {
			const page = (closed: boolean, first: number) =>
				of === "ofBot"
					? self.liveQuery(store.jobs.ofBot, { bot: thing as BotId, closed }, { first })
					: self.liveQuery(store.jobs.ofCoordinator, { coordinator: thing as CoordinatorId, closed }, { first });
			const all = self.derive([page(false, EVERY), page(true, CLOSED_SHOWN)], ([open, closed]) => [
				...open.rows,
				...closed.rows,
			]);
			return self.follow(attachJobs(() => runtime.value.host, caller, all, false, marksOf(self)));
		},
		proposal: () => {
			const row = self.liveQuery(store.proposals.of, { thing: thing as ThingId }, { first: 1 });
			const stored = self.derive([row], ([{ rows }]) => rows[0]?.proposal ?? null);
			return self.follow(
				attachProposal(() => runtime.value.host, { thing: thing as BotId, caller, stored, marks: marksOf(self) }),
			);
		},
	};
}

type Draft = { role?: string; soul?: string; why: string };
type Named = { thing: string; coordinator: boolean };

/** Stores a new text for a bot, in place of one still open; the loop asks the people. */
async function propose({ thing, coordinator }: Named, session: SessionId, draft: Draft, root: Call): Promise<null> {
	const workspace = await homeOf(thing, root);
	if (workspace === undefined) throw refused("the bot is gone");
	const held = await heldBot({ thing: thing as ThingId, coordinator, workspace, name: "" }, root);
	const { rev, role, soul } = held.profile.value;
	const next = { role: draft.role ?? role, soul: draft.soul ?? soul };
	if (next.role === role && next.soul === soul) throw refused("give a role or a soul that differs from the one now");
	const proposal: Proposal = {
		...{ id: uuidv7(), session, at: epochNow(), why: draft.why, now: { role, soul }, next },
		...{ request: null, state: "open", by: null, note: "" },
	};
	const row = { thing: thing as ThingId, coordinator, name: held.name.value, rev, proposal };
	await (await root.get(JobStore, {})).propose(row, root);
	ring();
	return null;
}

const personOnly = (caller: Caller) => {
	if (caller.kind === "agent") throw refused("a person does this");
	return caller.kind === "person" ? caller : ({ kind: "plugin" } as const);
};

async function close(
	{ outcome, note = "" }: Static<typeof JobClose>,
	by: NonNullable<Job["closed"]>["by"],
	store: Pick<JobStoreRef, "step">,
	ctx: Call,
	{ id, session, stopAt, closed: before }: JobRow,
): Promise<null> {
	if (before !== null) throw refused("the job is closed already");
	// One being opened can't be closed yet: its session would get the goal, or be left behind.
	const from: JobRow["state"][] =
		outcome === "accepted"
			? ["reported", "failed", "stopped"]
			: ["asked", "running", "waiting", "stopping", "reported", "failed", "stopped"];
	const closed = { outcome, by, note };
	// All that is at work there by now ends, also what somebody started since an earlier stop, which counts as older.
	const now = Math.max(epochNow(), (stopAt ?? 0) + 1) as EpochMs;
	const to =
		outcome === "accepted"
			? ({ state: "closed", closed, todo: "archive" } as const)
			: session === null
				? ({ state: "closed", closed } as const)
				: ({ state: "stopping", closed, stopAt: now } as const);
	if ((await store.step({ id, from, to }, ctx)) === null)
		throw refused(
			outcome === "accepted"
				? "only a job that is reported, failed or stopped can be accepted"
				: "the job is closed already, or just being opened: look again in a moment",
		);
	ring();
	return null;
}
type JobStoreRef = Awaited<ReturnType<typeof storeOf>>;
const storeOf = (ctx: Call) => ctx.get(JobStore, {});

/** A project's bot's members for jobs and proposals; `settings` is where it keeps those for jobs. */
export function botMembers(
	self: Self<PiRoamPrincipal>,
	{ thing, caller }: { thing: BotId; caller: Caller },
	settings: { readonly value: Watchable<JobSettings>; update(fn: () => JobSettings, ctx: Call): Promise<null> },
	standing: { readonly value: Watchable<Standing>; update(fn: (now: Standing) => Standing, ctx: Call): Promise<null> },
) {
	const store = self.get(JobStore, {});
	const runtime = self.registry(ServerRuntime);
	const own = caller.kind === "agent" ? caller.session : ("" as SessionId);
	const ownJob = self.liveQuery(store.jobs.ofSession, { session: own }, { first: 1 });
	const ofThis = async (id: string, ctx: Call) => {
		const job = (await store.jobs.one.page({ id }, 1, ctx)).items[0];
		if (job?.bot !== thing) throw refused("there is no such job here");
		return job;
	};
	return {
		...followed(self, { thing, caller, of: "ofBot" }),
		jobSettings: () => settings.value,
		ownJob: () =>
			self.derive([ownJob], ([{ rows }]) => {
				const job = own === "" ? undefined : rows[0];
				return job === undefined || job.state === "closed"
					? null
					: { id: job.id, title: job.title, state: shownOf(job).state };
			}),
		setJobs: async (next: JobSettings, ctx: Call) => {
			personOnly(caller);
			// First: what was allowed under another mode never comes back by itself.
			if (next.mode !== settings.value.value.mode) await standing.update(() => NO_STANDING, ctx);
			return settings.update(() => next, ctx);
		},
		standing: () => standing.value,
		setStanding: async ({ rule, on }: { rule: (typeof STANDING_RULES)[number]; on: boolean }, ctx: Call) => {
			if (caller.kind !== "person") throw refused("only a person allows something in advance or takes it back");
			if (on && settings.value.value.mode !== "on")
				throw refused("jobs ask first in this project: let coordinators open them first");
			const { host } = runtime.value;
			const grant = await host.root((root) => grantOf(caller.person, host, root), ctx);
			return standing.update((now) => ({ ...now, [rule]: on ? (now[rule] ?? grant) : null }), ctx);
		},
		stopJob: async ({ job: id }: { job: string }, ctx: Call) => {
			const by = personOnly(caller);
			const { session } = await ofThis(id, ctx);
			const stoppedBy = by.kind === "person" ? by.person : null;
			const to = stopStep(stoppedBy);
			const job = session === null ? null : await store.step({ id, from: ["running", "waiting"], to }, ctx);
			if (job === null) throw refused("the job isn't running");
			// At once, not when the loop comes to it, which goes on with what hasn't ended.
			await runtime.value.host.root((root) => endStopped(job, root), ctx);
			ring();
			return null;
		},
		closeJob: async (args: Static<typeof JobClose>, ctx: Call) => {
			const by = personOnly(caller);
			return close(args, by, store, ctx, await ofThis(args.job, ctx));
		},
		report: async (
			{ outcome, summary, evidence }: { outcome: "done" | "blocked"; summary: string; evidence: string },
			ctx: Call,
		) => {
			if (own === "") throw refused("only the session of a job reports on it");
			const { host: server } = runtime.value;
			await server.root(async (root) => {
				// Its report counts also where that can't be read.
				await takeLeaveAnswer(own, server, root).catch((error: unknown) => {
					root.abortSignal?.throwIfAborted();
					reportError("bots: reading an answer before a report", error, root);
				});
				await takeReport(own, { outcome, summary, evidence }, root);
			}, ctx);
			ring();
			return null;
		},
		progress: async ({ text }: { text: string }, ctx: Call) => {
			if (own === "") throw refused("only the session of a job says where it stands");
			await runtime.value.host.root((root) => takeProgress(own, text, root), ctx);
			return null;
		},
		askLeave: async ({ needs }: { needs: StandingKind[] }, ctx: Call) => {
			if (own === "") throw refused("only the session of a job asks for what it may do");
			const said = await runtime.value.host.root((root) => takeNeeds(own, needs, root), ctx);
			ring();
			return said;
		},
		askCoordinator: async (said: Asking, ctx: Call) => {
			if (own === "") throw refused("only the session of a job asks its coordinator");
			const number = await runtime.value.host.root((root) => takeQuestion(own, said, root), ctx);
			ring();
			return { number };
		},
		propose: async (draft: Draft, ctx: Call) =>
			runtime.value.host.root(async (root) => {
				const home = await homeOf(thing, root);
				const at = home && own && (await standingNow(home, own as unknown as WorkspaceId, root));
				if (!at || !at.below || at.nested) throw refused("only a session of the bot's project may do this");
				return propose({ thing, coordinator: false }, own, draft, root);
			}, ctx),
	};
}

/** The model for a job of `project`; refused where its new sessions aren't offered exactly that. */
async function modelFor(project: WorkspaceId, choice: ModelChoice, ctx: Call): Promise<JobModel> {
	const found = await offeredIn(project, choice, ctx);
	if ("model" in found) return found.model;
	throw invalid(
		"args",
		found.why === "model"
			? `bots: new sessions of the project aren't offered model ${choice.model} of provider ${choice.provider}: take both from the list of models, or leave model out`
			: `bots: model ${choice.model} doesn't run at thinking ${choice.thinking}, only at ${found.levels.join(", ")}`,
		{ message: messages.message(found.why === "model" ? "modelNotOffered" : "modelNotAtLevel") },
	);
}

const HINDERED = {
	"let-go": "this session no longer has the coordinator",
	gone: "there is no such project here: take one from list",
	paused: "the bot or the coordinator is paused: only a person changes that",
	off: "jobs are off in this project: a person who is Editor there can change that on its bot's page",
} as const;

/** A coordinator's; `reader` answers the calling session, or refuses one that didn't take it on. */
export function coordinatorMembers(
	self: Self<PiRoamPrincipal>,
	{ thing, caller, reader }: { thing: CoordinatorId; caller: Caller; reader: () => SessionId },
) {
	const store = self.get(JobStore, {});
	const runtime = self.registry(ServerRuntime);
	const asServer = <A>(act: (root: Call) => Promise<A>, ctx: Call) => runtime.value.host.root(act, ctx);
	/** The bot of a project that nothing hides from the coordinator. */
	const botIn = async (project: WorkspaceId, root: Call): Promise<BotId> => {
		if (!(await isSeen({ coordinator: thing, project, session: null }, root))) throw refused(HINDERED.gone);
		const bot = await botOf(project, root);
		if (bot === undefined) throw refused("the project has no bot: a person makes one on the Bots page");
		return bot;
	};
	const holding = async (root: Call): Promise<SessionId> => {
		const asker = reader();
		if (!(await holds({ coordinator: thing, asker }, root))) throw refused(HINDERED["let-go"]);
		return asker;
	};
	return {
		...followed(self, { thing, caller, of: "ofCoordinator" }),
		openJob: async (
			{
				project,
				byPerson,
				model: choice,
				needs,
				...said
			}: {
				project: WorkspaceId;
				title: string;
				goal: string;
				doneWhen: string;
				byPerson?: boolean;
				model?: ModelChoice;
				needs?: StandingKind[];
			},
			ctx: Call,
		) =>
			asServer(async (root) => {
				const asker = await holding(root);
				const title = titled(said.title);
				if (title === "") throw refused("a job needs a title");
				const bot = await botIn(project, root);
				const why = await hindrance({ bot, coordinator: thing, project, asker }, root);
				if (why !== null) throw refused(HINDERED[why]);
				const model = choice && (await modelFor(project, choice, root));
				const { mode } = (await jobSettingsOf(project, bot, root)).jobSettings.value;
				const allowed = await standingFor({ project, bot, asker }, root);
				const isAlone = byPerson === false && allowed.unattended !== null;
				const wanted = mode === "on" && (byPerson === true || isAlone) ? "opening" : "asked";
				const given = isAlone ? allowed : { ...allowed, unattended: null };
				const home = (await homeOf(thing, root))!;
				const me = { thing: thing as unknown as ThingId, coordinator: true, workspace: home, name: "" };
				const coordinatorName = (await heldBot(me, root)).name.value;
				const projectName = (await root.get(Workspace, { workspace: project })).info.value.name;
				const job = { bot, coordinator: thing, coordinatorName, project, projectName, asker, ...said, title };
				const { id, state } = await store.ask(
					{ job, state: wanted, given, ...(model && { model }), ...(needs && { needs }) },
					root,
				);
				ring();
				return { job: id, state: state === "opening" ? state : ("asked" as const) };
			}, ctx),
		seeJobs: async ({ project }: { project?: WorkspaceId }, ctx: Call): Promise<JobSeen[]> =>
			asServer(async (root) => {
				const reader = await holding(root);
				const open = await allOf((options) =>
					store.jobs.ofCoordinator.page({ coordinator: thing, closed: false }, PAGE, root, options),
				);
				const last = { coordinator: thing, closed: true };
				const rows = [...open, ...(await store.jobs.ofCoordinator.page(last, CLOSED_SHOWN, root)).items];
				const jobs: JobSeen[] = [];
				for (const row of rows) {
					if (project !== undefined && row.project !== project) continue;
					const gone = row.why === "gone" || !(await isOpenTo(row, runtime.value.host, root));
					await noteWords(reader, gone ? { ...row, report: null, detail: "", left: "" } : row, root);
					const { title, detail: said, closed } = await wordsOf(row, root, reader);
					const { id: job, changedAt } = row;
					const { state, why, detail } = shownOf({ ...row, detail: said });
					const base = { job, project: row.project, title, gone, changedAt };
					jobs.push(
						gone
							? {
									...base,
									state: "closed",
									session: null,
									report: null,
									why: "gone",
									detail: NOT_OPEN,
									closed: null,
								}
							: {
									...base,
									...{ state, session: row.session, report: row.report, why, detail },
									closed: closed && {
										outcome: closed.outcome,
										byPerson: closed.by.kind === "person",
										note: closed.note,
									},
								},
					);
				}
				return jobs;
			}, ctx),
		pauseBot: async (
			{ project, paused, persons }: { project: WorkspaceId; paused: boolean; persons: PersonId[] },
			ctx: Call,
		) =>
			asServer(async (root) => {
				await holding(root);
				const bot = await botIn(project, root);
				const may = await Promise.all(persons.map((person) => mayEdit(person, bot, project, root)));
				if (may.length === 0 || may.includes(false))
					throw refused(
						"only a person who is Editor in the project has its bot paused or resumed, in a run they started",
					);
				await (await jobSettingsOf(project, bot, root)).pause({ paused }, root);
				return { paused: paused || (await settingsAt(project, root)).paused };
			}, ctx),
		closeOwnJob: async (args: Static<typeof JobClose>, ctx: Call) =>
			asServer(async (root) => {
				const session = await holding(root);
				const job = (await store.jobs.one.page({ id: args.job }, 1, root)).items[0];
				if (job?.coordinator !== thing) throw refused("there is no such job: take one from jobs");
				return close(args, { kind: "agent", session }, store, root, job);
			}, ctx),
		answerQuestion: async (
			{ job: id, number, answer }: { job: string; number: number; answer?: string },
			ctx: Call,
		): Promise<{ to: "job" | "person" }> =>
			asServer(async (root) => {
				const session = await holding(root);
				const job = (await store.jobs.one.page({ id }, 1, root)).items[0];
				if (job?.coordinator !== thing || job.asker !== session || job.session === null)
					throw refused("this session has no such job: take one from jobs");
				const why = await whyHanded(job, root);
				const text = answer?.trim() ?? "";
				const isAnswered = why === "none" && text !== "";
				const by = { by: "coordinator", name: job.coordinatorName, text, at: epochNow() } as const;
				const to = isAnswered
					? ({ state: "answered", answer: by, untold: true } as const)
					: ({ state: "person", handed: why === "none" ? "handed" : why } as const);
				if ((await store.questionStep({ id, number, from: ["coordinator"], to }, root)) === null)
					throw refused("that question isn't yours any more: it was answered, a person has it, or its job ended");
				ring();
				return { to: isAnswered ? "job" : "person" };
			}, ctx),
		propose: async ({ project, ...draft }: { project?: WorkspaceId } & Draft, ctx: Call) =>
			asServer(async (root) => {
				const session = await holding(root);
				const to =
					project === undefined
						? { thing, coordinator: true }
						: { thing: await botIn(project, root), coordinator: false };
				return propose(to, session, draft, root);
			}, ctx),
	};
}

const NOT_OPEN = "Nothing shows that you may still read its session, so its report is no longer open to you.";

/**
 * Whether the coordinator may read of the job's session. An accepted job's stays open to it while it is archived as this
 * plugin did it: restored and archived anew, it may have been made Private in between.
 */
async function isOpenTo(row: JobRow, host: Runtime["value"]["host"], root: Call): Promise<boolean> {
	const { id, state, session, project } = row;
	if (state !== "closed" || session === null || (await rowNow(session, root)) !== undefined) return isSeen(row, root);
	const archivedAt = await (await storeOf(root)).archivedAt({ id }, root);
	if (archivedAt === null || !(await isSeen({ ...row, session: null }, root))) return false;
	return (await archivedAtOf(session, project, host, root)) === archivedAt;
}

export async function jobsGone(
	what: { workspace: WorkspaceId } | { bot: BotId } | { coordinator: CoordinatorId },
	ctx: Call,
): Promise<void> {
	await (await storeOf(ctx)).gone({ what }, ctx);
	ring();
}

/** Whether a look finds nothing to do until somebody acts: also when telling or archiving has been kept up for a minute. */
const isAtRest = ({ state, retrying, tell, todo, changedAt }: JobRow): boolean =>
	!retrying &&
	(state !== "stopping" || Date.now() - changedAt > LOOK_MS) &&
	state !== "opening" &&
	state !== "running" &&
	((tell === 0 && todo === "none") || Date.now() - changedAt > LOOK_MS);

/** Whether the person is Editor in the job's project and in its session, which may be Private. */
async function mayWrite(person: PersonId, { bot, project, session }: JobRow, root: Call): Promise<boolean> {
	if (session === null || !(await mayEdit(person, bot, project, root))) return false;
	const callerKey = callerKeyOf({ kind: "person", person });
	const workspace = session as unknown as WorkspaceId;
	const answer = await (await root.get(Things, {})).answerOf({ workspace, thing: session, callerKey }, root);
	return answer?.ticks.includes("rename") === true;
}

type Report = { outcome: "done" | "blocked"; summary: string; evidence: string };
type Pressed = Pick<Back, "id" | "reportedAt" | "note" | "person" | "name">;
const READ_FIRST = "a person has just sent the job back: read their message first, it is on its way";

const NOT_BACK = { "let-go": "backLetGo", gone: "backGone", paused: "backPaused", off: "backOff" } as const;
const notBack = (text: string, key: Parameters<typeof messages.message>[0]) =>
	invalid("args", `bots: ${text}`, { message: messages.message(key) });

/** Stores what the agent of the job's session reports. */
export async function takeReport(session: SessionId, said: Report, ctx: Call): Promise<void> {
	const { outcome, summary, evidence } = said;
	const store = await storeOf(ctx);
	const job = (await store.jobs.ofSession.page({ session }, 1, ctx)).items[0];
	if (job === undefined) throw refused("only the session of a job reports on it");
	if (outcome === "done" && evidence.trim() === "")
		throw refused("done needs evidence: what you ran and what came out");
	const last = await lastBack(job.id, ctx);
	if (await isNoteUnread(job, last, ctx)) throw refused(READ_FIRST);
	const from: JobRow["state"][] = ["running", "waiting", "failed", "stopped"];
	// Blocked may become done once somebody helped; the same said twice wakes nobody.
	if (job.report?.outcome === "blocked" && outcome === "done") from.push("reported");
	const report = { outcome, summary: summary.slice(0, REPORT_MAX), evidence: evidence.slice(0, REPORT_MAX) };
	const to = { state: "reported", why: "none", detail: "", report } as const;
	const back = last?.reportedAt ?? null;
	if ((await store.step({ id: job.id, from, to, tell: true, back }, ctx)) === null)
		throw refused(
			(await lastBack(job.id, ctx))?.reportedAt === last?.reportedAt
				? "the job was reported or closed already"
				: READ_FIRST,
		);
}

/** Stores where the job of `session` stands, in its agent's words. */
export async function takeProgress(session: SessionId, said: string, ctx: Call): Promise<void> {
	const store = await storeOf(ctx);
	const job = (await store.jobs.ofSession.page({ session }, 1, ctx)).items[0];
	const text = titled(said).slice(0, PROGRESS_MAX);
	if (text === "") throw refused("say in a few words where the job stands");
	if (!(await mayStandOutside(session, ctx)))
		throw refused("this session has read a calendar's words, so its progress is shown nowhere: go on without it");
	if (job === undefined || !(await store.setProgress({ id: job.id, text }, ctx)))
		throw refused("only a job at work says where it stands");
}

type Asking = { question: string; choices?: string[]; advice?: string };
/** Stores what the agent of the job's session asks; its number. */
export async function takeQuestion(
	session: SessionId,
	{ question, choices = [], advice = "" }: Asking,
	ctx: Call,
): Promise<number> {
	if (titled(question) === "") throw refused("write the question");
	const store = await storeOf(ctx);
	const job = (await store.jobs.ofSession.page({ session }, 1, ctx)).items[0];
	const asked = job && (await store.question({ id: job.id, question, choices, advice }, ctx));
	if (asked == null) throw refused("only a job at work asks its coordinator");
	return asked.number;
}

/** Has people asked whether the job of `session` may do `needs`: not again for what they allowed or declined. */
export async function takeNeeds(session: SessionId, needs: readonly StandingKind[], ctx: Call) {
	const store = await storeOf(ctx);
	const job = (await store.jobs.ofSession.page({ session }, 1, ctx)).items[0];
	if (needs.length === 0) throw refused("name what the job needs");
	if (job === undefined || !isGoing(job)) throw refused("only a job at work asks for what it may do");
	const given = await stillGiven(job, ctx);
	const leave = await leaveOf(job.id, ctx);
	const of = (fits: (kind: StandingKind) => boolean) => STANDING.filter((kind) => needs.includes(kind) && fits(kind));
	const isAllowed = (kind: StandingKind) => (given[kind] ?? leave?.allowed[kind] ?? null) !== null;
	const isDeclined = (kind: StandingKind) => !isAllowed(kind) && leave?.refused.includes(kind) === true;
	const asked = of((kind) => !isAllowed(kind) && !isDeclined(kind));
	if (asked.length > 0 && !(await store.need({ id: job.id, kinds: asked }, ctx)))
		throw refused("only a job at work asks for what it may do");
	return { asked, allowed: of(isAllowed), declined: of(isDeclined) };
}

/** Stores the note a person sends a reported job back with; refused with why it can't go on. */
export async function takeBack({ id, person, ...said }: Pressed, ctx: Call): Promise<void> {
	const store = await storeOf(ctx);
	// Before the stop is looked at: one that begins after that raises it.
	const stops = await store.stops({}, ctx);
	const job = (await store.jobs.one.page({ id }, 1, ctx)).items[0];
	const changed = () => notBack("the job changed since you read it: look again", "backChanged");
	if (job === undefined || !(await mayWrite(person, job, ctx))) {
		// Closed, its session may be archived: who is Editor in the project still sees the job.
		const isChanged = job !== undefined && (job.state !== "reported" || job.changedAt !== said.reportedAt);
		if (isChanged && (await mayEdit(person, job.bot, job.project, ctx))) throw changed();
		throw notBack("there is no such job here", "backGone");
	}
	const why = await hindrance(job, ctx);
	if (why !== null) throw notBack(HINDERED[why], NOT_BACK[why]);
	// Else it would be closed before the note is sent.
	if (!(await isSeen(job, ctx)))
		throw notBack("the coordinator can't see its session any more: write in that session yourself", "backHidden");
	// Else the stop would end what the note starts.
	const stop = await stopNow(ctx);
	const stopping = () => notBack("its work is still being stopped: look again in a moment", "backStopping");
	if (stop !== undefined && (stop.jobs === null || stop.jobs.includes(id))) throw stopping();
	const done = await store.sendBack({ id, person, ...said, stops }, ctx);
	if (done === "stopped") throw stopping();
	if (done === "changed") throw changed();
}

/** The job's branch, for a caller who may open its session: by the rules of Pi's own review, which the row links to. */
async function changesOf(job: JobRow, caller: Caller, keep: MachineKeep, root: Call): Promise<Changes> {
	const workspace = job.session as unknown as WorkspaceId;
	const at = await locationOf(job.session!, root);
	if (at === null) return { kind: "none" };
	const things = await root.get(Things, {});
	const reach = await placeReachNow(things, { workspace, machine: at.machine }, caller, root);
	const on = reach.kind === "none" ? undefined : await reachMachine(things, keep, workspace, at.machine, root);
	if (reach.kind === "none" || on === undefined) return { kind: "unread" };
	const start = await nearestDefaults(job.project, root).catch(() => {
		root.abortSignal?.throwIfAborted();
		return undefined;
	});
	const location = start?.location?.kind === "folder" ? start.location.location : undefined;
	return readChanges(
		on.env,
		{
			folder: await reachablePath(on, reach, workspace, at.folder, root),
			project: location?.machine === at.machine ? location.folder : null,
			since: job.askedAt,
			mayRead: (repository) => reach.kind === "use" || inFolders(reach.folders, repository),
		},
		root,
	);
}

const shownLeave = (leave: Leave | null) => ({
	needs: leave?.needs ?? [],
	asks: leave?.asks ?? [],
	request: leave?.open?.request ?? null,
	allowed: STANDING.flatMap((kind) => {
		const by = leave?.allowed[kind] ?? null;
		return by === null ? [] : { kind, by };
	}),
});

const NEEDS: readonly JobRow["state"][] = ["waiting", "failed", "stopped", "reported"];

export function serveJobs(host: FacetHost<PiRoamPrincipal>): void {
	serveJobStore(host);
	serveAskedStore(host);
	const since = epochNow();
	host.serve(
		JobsForMe,
		(_params, principal, _admitted, own) => {
			const caller = callerOfPrincipal(principal);
			const runtime = own.registry(ServerRuntime) as unknown as Runtime;
			const open = own.liveQuery(own.get(JobStore, {}).jobs.open, {}, { first: EVERY });
			const rows = own.derive([open], ([now]) => now.rows.filter(({ state }) => NEEDS.includes(state)));
			return { jobs: own.follow(attachJobs(() => runtime.value.host, caller, rows, true, marksOf(own))) };
		},
		peopleOnly,
	);
	host.serve(
		JobBack,
		({ job: id }, principal, _admitted, own) => {
			const caller = callerOfPrincipal(principal);
			const store = own.get(JobStore, {});
			const runtime = own.registry(ServerRuntime) as unknown as Runtime;
			const one = own.liveQuery(store.jobs.one, { id }, { first: 1 });
			const backs = own.liveQuery(store.backs.of, { id }, { first: EVERY });
			const stored = own.derive([one, backs], ([job, all]): [JobRow | null, Back[]] => [
				job.rows[0] ?? null,
				[...all.rows],
			]);
			return {
				earlier: own.follow(
					attachHeld(
						() => runtime.value.host,
						stored,
						async ([job, all], held, server, live) => {
							if (job === null) return [];
							const at = await givenAt(held, server, job.project, caller, live);
							if (at === undefined || !Object.hasOwn(at, job.project)) return [];
							const hidden = await isHidden(job, { host: runtime.value.host, caller, held, server, live });
							const { session } = job;
							const isOnlyThere =
								session !== null &&
								!(await runtime.value.host.root((root) => mayStandOutside(session, root), live));
							const unsent = unsentOf(job, all);
							const shown = hidden ? unsent.filter((back) => isBy(back, caller)) : all;
							return shown.map((back) => {
								const { report, reportedAt, note, name, at } = back;
								const isUnsent = unsent.includes(back);
								return { report: hidden || isOnlyThere ? null : report, reportedAt, note, name, at, isUnsent };
							});
						},
						undefined,
						marksOf(own),
					),
				),
				send: async ({ reportedAt, note }, ctx) => {
					// `peopleOnly` lets persons in alone.
					const { person, name } = principal as Extract<PiRoamPrincipal, { kind: "person" }>;
					const text = note.trim();
					if (text === "") throw notBack("write what is still missing", "backEmpty");
					await runtime.value.host.root(
						(root) => takeBack({ id, reportedAt, note: text, person, name }, root),
						ctx,
					);
					ring();
					return null;
				},
			};
		},
		peopleOnly,
	);
	host.serve(
		JobChanges,
		({ job: id }, principal, _admitted, own) => {
			const caller = callerOfPrincipal(principal);
			const store = own.get(JobStore, {});
			const runtime = own.registry(ServerRuntime);
			const keep = own.registry(MachineConnections);
			return {
				read: async (_args, ctx) => {
					const job = (await store.jobs.one.page({ id }, 1, ctx)).items[0];
					const within = job?.session as unknown as WorkspaceId | null | undefined;
					const isOpen =
						within != null &&
						(await (
							await ctx.get(Things, {})
						).answerOf({ workspace: within, thing: within, callerKey: callerKeyOf(caller) }, ctx)) !== null;
					if (job === undefined || !isOpen) throw refused("no such job here");
					try {
						return await runtime.value.host.root(async (root) => {
							const changes = await changesOf(job, caller, keep.value, root);
							// The session named its branch.
							return changes.kind !== "branch" || (await mayStandOutside(job.session!, root))
								? changes
								: { kind: "none" };
						}, ctx);
					} catch {
						// Its words may name a folder of the machine.
						ctx.abortSignal?.throwIfAborted();
						return { kind: "unread" };
					}
				},
			};
		},
		peopleOnly,
	);
	host.serve(
		JobProgress,
		({ job: id }, principal, _admitted, own) => {
			const caller = callerOfPrincipal(principal);
			const store = own.get(JobStore, {});
			const runtime = own.registry(ServerRuntime) as unknown as Runtime;
			const one = own.liveQuery(store.jobs.one, { id }, { first: 1 });
			const said = own.liveQuery(store.progress.of, { id }, { first: 1 });
			const stored = own.derive([one, said], ([job, now]): [JobRow | null, Progress | null] => [
				job.rows[0] ?? null,
				now.rows[0] ?? null,
			]);
			return {
				progress: own.follow(
					attachHeld(
						() => runtime.value.host,
						stored,
						async ([job, now], held, server, live) => {
							if (job === null || job.session === null || now === null) return null;
							const { session } = job;
							const at = await givenAt(held, server, job.project, caller, live);
							if (at === undefined || !Object.hasOwn(at, job.project)) return null;
							if (await isHidden(job, { host: runtime.value.host, caller, held, server, live })) return null;
							const isOpen = await runtime.value.host.root((root) => mayStandOutside(session, root), live);
							return isOpen ? { text: now.text, at: now.at } : null;
						},
						undefined,
						marksOf(own),
					),
				),
			};
		},
		peopleOnly,
	);
	host.serve(
		JobQuestions,
		({ job: id }, principal, _admitted, own) => {
			const caller = callerOfPrincipal(principal);
			const store = own.get(JobStore, {});
			const runtime = own.registry(ServerRuntime) as unknown as Runtime;
			const one = own.liveQuery(store.jobs.one, { id }, { first: 1 });
			const asked = own.liveQuery(store.questions.of, { id }, { first: EVERY });
			const stored = own.derive([one, asked], ([job, all]): [JobRow | null, Question[]] => [
				job.rows[0] ?? null,
				[...all.rows],
			]);
			const seesProject = async (job: JobRow, held: Holds, server: Server, live: Context) =>
				Object.hasOwn((await givenAt(held, server, job.project, caller, live)) ?? {}, job.project);
			return {
				questions: own.follow(
					attachHeld(
						() => runtime.value.host,
						stored,
						async ([job, all], held, server, live) => {
							if (job === null || job.session === null || all.length === 0) return [];
							const { session, asker } = job;
							if (!(await seesProject(job, held, server, live))) return [];
							if (await isHidden(job, { host: runtime.value.host, caller, held, server, live })) return [];
							const isShown = await runtime.value.host.root(
								async (root) => (await mayStandOutside(session, root)) && (await mayStandOutside(asker, root)),
								live,
							);
							if (!isShown) return [];
							return all.map(({ number, question, choices, advice, at, state, request, answer }) => ({
								...{ number, question, choices, advice, at, state, request, answer },
							}));
						},
						undefined,
						marksOf(own),
					),
				),
				waiting: own.follow(
					attachHeld(
						() => runtime.value.host,
						stored,
						async ([job, all], held, server, live) =>
							job !== null && (await seesProject(job, held, server, live))
								? all.flatMap(({ state, request }) => (state === "person" && request !== null ? [request] : []))
								: null,
					),
				),
			};
		},
		peopleOnly,
	);
	host.serve(
		JobTerms,
		({ job: id }, principal, _admitted, own) => {
			const caller = callerOfPrincipal(principal);
			const store = own.get(JobStore, {});
			const runtime = own.registry(ServerRuntime) as unknown as Runtime;
			const one = own.liveQuery(store.jobs.one, { id }, { first: 1 });
			const models = own.liveQuery(store.model.of, { id }, { first: 1 });
			const leaves = own.liveQuery(store.leave.of, { id }, { first: 1 });
			const stored = own.derive(
				[one, models, leaves],
				([job, model, leave]): [JobRow | null, JobModel | null, Leave | null] => [
					job.rows[0] ?? null,
					model.rows[0] ?? null,
					leave.rows[0] ?? null,
				],
			);
			/** The job, for a caller who is Editor in its project. */
			const edited = async (root: Call): Promise<JobRow> => {
				const job = (await store.jobs.one.page({ id }, 1, root)).items[0];
				if (
					job === undefined ||
					caller.kind !== "person" ||
					!(await mayEdit(caller.person, job.bot, job.project, root))
				)
					throw notBack("there is no such job here for you to change", "backGone");
				return job;
			};
			return {
				terms: own.follow(
					attachHeld(
						() => runtime.value.host,
						stored,
						async ([job, model, leave], held, server, live) => {
							if (job === null) return null;
							const at = await givenAt(held, server, job.project, caller, live);
							return at !== undefined && Object.hasOwn(at, job.project) ? { model, ...shownLeave(leave) } : null;
						},
					),
				),
				allow: async ({ needs }, ctx) => {
					const { host } = runtime.value;
					await host.root(async (root) => {
						const { person } = principal as Extract<PiRoamPrincipal, { kind: "person" }>;
						await edited(root);
						if (!(await store.allow({ id, kinds: needs, by: await grantOf(person, host, root) }, root)))
							throw notBack("only a job that has begun and isn't over can be allowed more", "allowOver");
						// At once, not when the loop comes to it.
						await closeAsked(host, root, id);
					}, ctx);
					ring();
					return null;
				},
				setModel: async ({ model: choice }, ctx) => {
					await runtime.value.host.root(async (root) => {
						const { project, request } = await edited(root);
						const model = choice && (await modelFor(project, choice, root));
						// Once it is approved, that was with the model it had then.
						const waits = request === null || (await isUnanswered(request, root));
						if (!waits || !(await store.setModel({ id, model }, root)))
							throw notBack("the job was approved or has its session already, so its model stays", "modelStays");
					}, ctx);
					return null;
				},
			};
		},
		peopleOnly,
	);
	host.serve(
		JobRun,
		(_params, principal, _admitted, own) => {
			const store = own.get(JobStore, {});
			const runtime = own.registry(ServerRuntime);
			return {
				stopped: async (ctx) => {
					if (principal.kind !== "worker") throw refused("a session's worker tells this");
					const { session } = principal;
					const job = (await store.jobs.ofSession.page({ session }, 1, ctx)).items[0];
					const from: JobRow["state"][] = ["opening", "running", "waiting"];
					if (job === undefined || !from.includes(job.state)) return null;
					const report = await runtime.value.host.root((root) => lastAnswer(session, root), ctx);
					await store.step(
						{
							...{ id: job.id, from, tell: true },
							to: {
								...{ state: "stopped", why: "run-stopped", detail: STOPPED_IN_SESSION, report },
								stopAt: epochNow(),
							},
						},
						ctx,
					);
					ring();
					return null;
				},
			};
		},
		{
			admit: (_params, principal) =>
				constant(principal.kind === "worker" ? allow({}) : deny("bots: a session's worker tells this")),
		},
	);
	contribute(host, botsPlugin.id("job-loop"), (part) => {
		const runtime = part.registry(ServerRuntime);
		part.onLive(async (live) => {
			try {
				await following(live);
			} catch (error) {
				if (live.abortSignal?.aborted !== true) throw error;
			}
		});
		async function following(live: Context): Promise<void> {
			const work = <A>(act: (ctx: Call) => Promise<A>) => runtime.value.host.root(act, live);
			const attempt = async (what: string, act: (ctx: Call) => Promise<void>) => {
				try {
					await work(act);
				} catch (error) {
					live.abortSignal?.throwIfAborted();
					reportError(`bots: ${what}`, error, live);
				}
			};
			let lookedAtAll = 0;
			for (;;) {
				const rung = bell.promise;
				const waiting: RequestId[] = [];
				let busy = false;
				let lookMs = LOOK_MS;
				const closeOver = () =>
					attempt("closing what jobs no longer ask", (ctx) => closeAsked(runtime.value.host, ctx));
				await closeOver();
				await attempt("looking at the jobs", async (ctx) => {
					const store = await storeOf(ctx);
					const jobs = await allOf((options) => store.jobs.active.page({}, PAGE, ctx, options));
					const proposals = await allOf((options) => store.proposals.open.page({}, PAGE, ctx, options));
					const all = Date.now() - lookedAtAll > LOOK_MS - BUSY_MS;
					const awaited = await everAwaited(ctx);
					if (all) lookedAtAll = Date.now();
					/** One that only waits for its answer is looked at then, and once a minute. */
					const isDue = async (request: RequestId | null) => {
						const waits = request !== null && (await isUnanswered(request, ctx));
						if (waits) waiting.push(request);
						else busy = true;
						return all || !waits;
					};
					const isJobDue = async (job: JobRow) => {
						if (job.state === "asked") return isDue(job.request);
						// Done but for its session's archiving, which waits until Dream Mode has read it.
						if (job.state === "closed" && job.tell === 0 && job.session !== null && awaited.has(job.session))
							return all;
						let waits = false;
						for (const one of isGoing(job) ? await questionsOf(job.id, ctx) : []) {
							if (one.untold || (one.state === "person" && one.request === null)) return isDue(null);
							if (one.state === "coordinator" && (!one.sent || Date.now() - one.at > QUESTION_MS))
								return isDue(null);
							if (one.state !== "person" || one.request === null) continue;
							if (!(await isUnanswered(one.request, ctx))) return isDue(null);
							waiting.push(one.request);
							waits = true;
						}
						const leave = await leaveOf(job.id, ctx);
						const asks = leave?.open?.request ?? null;
						if (asks !== null && (await isUnanswered(asks, ctx))) {
							waiting.push(asks);
							waits = true;
						} else if (leave !== undefined && (asks !== null || (isGoing(job) && isAsking(leave))))
							// Answered, or still to be asked or told.
							return isDue(null);
						if (
							waits &&
							job.state === "waiting" &&
							(await openRequest(job.session!, runtime.value.host, ctx).catch(() => null)) === null
						)
							return all;
						if (job.state === "waiting") {
							// A session that can't be read is looked at, which says why.
							const request = await openRequest(job.session!, runtime.value.host, ctx).catch(() => null);
							return isDue(request);
						}
						if (isAtRest(job)) {
							// This look may open it: then it is followed like any other.
							if (all && isLeftFull(job)) busy = true;
							return all;
						}
						return isDue(null);
					};
					for (const job of jobs)
						if (await isJobDue(job))
							await attempt(`following job ${job.id}`, (one) =>
								followJob(job.id, runtime.value.host, one, since),
							);
					for (const brake of await allOf((options) => store.brakes.untold.page({}, PAGE, ctx, options)))
						await attempt("telling of too many jobs", (one) => tellBrake(brake, one));
					for (const row of proposals)
						if (await isDue(row.proposal.request))
							await attempt("following a proposal", async (one) => void (await followProposal(row, one)));
				});
				// Also of a job that ended during this look.
				await closeOver();
				await attempt("looking whether people are asked", async (ctx) => {
					const { items } = await (await ctx.get(AskedStore, {})).asked.all.page({}, 1, ctx);
					if (items.length > 0) lookMs = ASKED_MS;
				});
				const { context, cancel } = withCancel(live);
				const answer = (request: RequestId) =>
					runtime.value.host.root((ctx) => answered(request, ctx), context).catch(() => sleep(LOOK_MS, context));
				await Promise.race([rung, sleep(busy ? BUSY_MS : lookMs, context), ...waiting.map(answer)]);
				cancel();
			}
		}
	});
}
