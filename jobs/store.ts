// The jobs, and the last text proposed for each bot. Every step of a job is one commit that names the states it may start
// from, so two that meet can't both take it. Server code of this plugin only: it checks no caller.
import {
	and,
	arr,
	bool,
	type Ctx,
	EpochMs,
	epochNow,
	eq,
	evolveTable,
	type FacetHost,
	gt,
	int,
	invalid,
	json,
	method,
	nul,
	obj,
	oneOf,
	opt,
	PersonId,
	type PiRoamPrincipal,
	queries,
	query,
	SessionId,
	type Static,
	str,
	ThingId,
	type Tx,
	union,
	uuidv7,
	WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import {
	BotId,
	BRAKE_JOBS,
	BRAKE_MS,
	CoordinatorId,
	Grant,
	HANDED,
	JOB,
	JOB_STATES,
	JOB_WHYS,
	JobClosed,
	JobId,
	JobModel,
	JobReport,
	NO_STANDING,
	PROPOSALS_A_DAY,
	Proposal,
	QUESTIONS_AN_HOUR,
	QUESTIONS_OPEN,
	RequestIdSchema,
	STANDING,
	Standing,
	type StandingKind,
	StandingKinds,
} from "../contract.ts";
import { MESSAGES_AN_HOUR } from "../gate/contract.ts";
import { botsPlugin } from "../plugin.ts";
import { BACK_UNSENT, isBackUnsent } from "./contract.ts";

const DAY_MS = 24 * 3_600_000;
const NO_SESSION = "" as SessionId;

const ASKED = {
	bot: BotId,
	coordinator: CoordinatorId,
	coordinatorName: str(),
	project: WorkspaceId,
	projectName: str(),
	asker: SessionId,
	...JOB,
};
const StateV1 = oneOf(...JOB_STATES);
/** `stopping`: it was stopped, or dropped (then `closed` is there already), but its session isn't known to be at rest. */
const State = oneOf(...JOB_STATES, "stopping");
const SessionOrNull = union([SessionId, nul()]);
const RequestOrNull = union([RequestIdSchema, nul()]);
const ReportOrNull = union([JobReport, nul()]);
const ClosedOrNull = union([JobClosed, nul()]);
const TimeOrNull = union([EpochMs, nul()]);
const HOUR_MS = 3_600_000;
const Why = oneOf(...JOB_WHYS);
const Todo = oneOf("none", "archive", "stop");
const ROW_V1 = {
	id: JobId,
	...ASKED,
	state: StateV1,
	session: SessionOrNull,
	request: RequestOrNull,
	report: ReportOrNull,
	why: Why,
	detail: str(),
	openedAt: TimeOrNull,
	closed: ClosedOrNull,
	/** How often making its session was begun. */
	tries: int({ min: 0 }),
	/** What is left to do with the session of a closed one. */
	todo: Todo,
	/** In the name of its session until that is stored here: by it a session made before a crash is found. */
	mark: str(),
	/** Rises with each step. */
	rev: int({ min: 0 }),
	/** The step the coordinator is still to be told of; 0: none. */
	tell: int({ min: 0 }),
	askedAt: EpochMs,
	changedAt: EpochMs,
};
const JobRowV1 = obj(ROW_V1);
const ROW_V2 = {
	...ROW_V1,
	/** How often it was tried again after it failed or stopped by itself. */
	retries: int({ min: 0 }),
	/** The message that starts the last retry is still to be sent. */
	retrying: bool(),
	/** The person who stopped it on the Bots page. */
	stoppedBy: union([PersonId, nul()]),
};
const JobRowV2 = obj(ROW_V2);
export const JobRow = obj({
	...ROW_V2,
	state: State,
	/** When it was stopped or dropped: what others start in its session later isn't the job's. */
	stopAt: TimeOrNull,
	/** The person who approved this very job by its request; null where it started without one, or before this was kept. */
	approvedBy: union([PersonId, nul()]),
	/** What still worked there after the last try to stop it; empty before the first. */
	left: str(),
});
export type JobRow = Static<typeof JobRow>;
/** What a step may change. */
const Step = obj({
	state: opt(State),
	session: opt(SessionOrNull),
	request: opt(RequestOrNull),
	report: opt(ReportOrNull),
	why: opt(Why),
	detail: opt(str()),
	openedAt: opt(TimeOrNull),
	closed: opt(ClosedOrNull),
	tries: opt(int({ min: 0 })),
	retries: opt(int({ min: 0 })),
	retrying: opt(bool()),
	stoppedBy: opt(union([PersonId, nul()])),
	todo: opt(Todo),
	stopAt: opt(TimeOrNull),
	left: opt(str()),
});
export type Step = Static<typeof Step>;

const Proposed = {
	thing: ThingId,
	coordinator: bool(),
	name: str(),
	/** The profile's revision the text is for. */
	rev: int({ min: 0 }),
	proposal: Proposal,
};
/** `times`: when the last ones for this bot were made, those of 24 hours. */
export const ProposalRow = obj({ ...Proposed, times: arr(EpochMs) });
export type ProposalRow = Static<typeof ProposalRow>;

/** A report a person sent back. `sent`: their note has reached the session. */
const Back = obj({
	id: JobId,
	reportedAt: EpochMs,
	report: JobReport,
	note: str(),
	person: PersonId,
	name: str(),
	at: EpochMs,
	sent: bool(),
});
export type Back = Static<typeof Back>;

/**
 * What the project allowed in advance when the job was asked for, and from `isSent` on, what its agent was told of it.
 * `given.unattended` is there only where the job began without a question for that reason.
 */
const JobStanding = obj({ given: Standing, isSent: bool() });

const GrantOrNull = union([Grant, nul()]);
/** What one job needs, and what people said to that. It goes once the job is closed. */
export const Leave = obj({
	/** What the coordinator said it needs. */
	needs: StandingKinds,
	/** What is still to be asked, what `open` asks included. */
	asks: StandingKinds,
	/** Declined by a person: not asked again. */
	refused: StandingKinds,
	allowed: obj({ push: GrantOrNull, pullRequest: GrantOrNull, merge: GrantOrNull, cleanUp: GrantOrNull }),
	/** The question as it is asked, stored before it is raised; `round` counts them. */
	open: union([obj({ kinds: StandingKinds, request: RequestOrNull }), nul()]),
	round: int({ min: 0 }),
	/** Raised by each answer its agent has to hear of; `toldAt`: when it last heard of one. */
	rev: int({ min: 0 }),
	untold: bool(),
	toldAt: TimeOrNull,
});
export type Leave = Static<typeof Leave>;
const NO_LEAVE: Leave = {
	...{ needs: [], asks: [], refused: [], open: null, round: 0, rev: 0, untold: false, toldAt: null },
	allowed: { push: null, pullRequest: null, merge: null, cleanUp: null },
};
/** Whether people are still asked, or its agent is still to hear what they said: until then its run may rest. */
export const isAsking = ({ asks, untold }: Leave): boolean => asks.length > 0 || untold;
const without = (all: readonly StandingKind[], these: readonly StandingKind[]) =>
	all.filter((one) => !these.includes(one));

const QuestionState = oneOf("coordinator", "person", "answered", "unanswered", "over");
const Answer = union([obj({ by: oneOf("coordinator", "person"), name: str(), text: str(), at: EpochMs }), nul()]);
/**
 * One question of a job at work. `coordinator`, `person`: who has it. `unanswered`: a person declined it, or it expired.
 * `over`: the job ended first. An answer is kept as whose it is, and allows nothing: that is `Leave` alone.
 */
export const Question = obj({
	id: JobId,
	/** The first of a job is 1. */
	number: int({ min: 1 }),
	...{ question: str(), choices: arr(str()), advice: str(), at: EpochMs },
	state: QuestionState,
	/** The coordinator's session was told. */
	sent: bool(),
	handed: oneOf(...HANDED),
	request: RequestOrNull,
	answer: Answer,
	/** Its agent is still to hear how it ended; `toldAt`: when it did. */
	untold: bool(),
	toldAt: TimeOrNull,
});
export type Question = Static<typeof Question>;
const QuestionStep = obj({
	state: opt(QuestionState),
	sent: opt(bool()),
	handed: opt(oneOf(...HANDED)),
	request: opt(RequestOrNull),
	answer: opt(Answer),
	untold: opt(bool()),
	toldAt: opt(TimeOrNull),
});
/** Whether somebody still has it to answer. */
export const isOpen = ({ state }: Question): boolean => state === "coordinator" || state === "person";

/** The jobs a coordinator opened by itself of late. Until `until` each further one asks. */
const Brake = obj({
	coordinator: CoordinatorId,
	opened: arr(EpochMs),
	until: EpochMs,
	/** The session whose job was the one too many: it is told, once. */
	asker: SessionId,
	told: bool(),
});
export type Brake = Static<typeof Brake>;

const Gone = union([obj({ workspace: WorkspaceId }), obj({ bot: BotId }), obj({ coordinator: CoordinatorId })]);

export const JobStore = botsPlugin.local("job-store", {
	version: 9,
	params: {},
	members: {
		jobs: queries(JobRow, {
			one: obj({ id: JobId }),
			/** The last changed first, as in `ofCoordinator`. */
			ofBot: obj({ bot: BotId, closed: bool() }),
			ofCoordinator: obj({ coordinator: CoordinatorId, closed: bool() }),
			/** The one its session was made for, also once it is closed. */
			ofSession: obj({ session: SessionId }),
			open: obj({}),
			/** The last changed first. */
			closedSince: obj({ since: EpochMs }),
			/** Those with something left to do. */
			active: obj({}),
		}),
		proposals: queries(ProposalRow, { of: obj({ thing: ThingId }), open: obj({}), all: obj({}) }),
		/** The last one first. */
		backs: queries(Back, { of: obj({ id: JobId }) }),
		/**
		 * From `reported`, as it was at `reportedAt`, to `running`; `sent` too when the same was sent before. `changed`: it is no
		 * longer that report. `stopped`: all work was stopped since `stops` was read.
		 */
		sendBack: method(
			obj({
				...{ id: JobId, reportedAt: EpochMs, note: str(), person: PersonId, name: str() },
				stops: opt(int()),
			}),
			oneOf("sent", "changed", "stopped"),
		),
		/** How often all work was stopped. */
		stops: method(obj({}), int()),
		/** All work is being stopped: said before its jobs are looked up. */
		stopped: method(obj({})),
		/** The note of the one of `reportedAt` is sent. */
		backSent: method(obj({ id: JobId, reportedAt: EpochMs })),
		/** That note never reached the session, and won't: the job ended first. Its row says so from now on. */
		backUnsent: method(obj({ id: JobId, reportedAt: EpochMs })),
		/** Refused for a session that works on a job itself. */
		/**
		 * `given`: what the project allows in advance; kept only for one that begins at once. With `unattended` in it, a job too
		 * many of its coordinator within the hour is `asked` all the same.
		 */
		ask: method(
			obj({
				job: obj(ASKED),
				state: oneOf("asked", "opening"),
				given: opt(Standing),
				model: opt(JobModel),
				needs: opt(StandingKinds),
			}),
			JobRow,
		),
		/** None where nothing was asked for the job, or once it is closed. */
		leave: queries(Leave, { of: obj({ id: JobId }) }),
		/** People are to be asked these too; false: the job isn't at work. */
		need: method(obj({ id: JobId, kinds: StandingKinds }), bool()),
		/** Begins the next question with all that is to be asked, or answers the one begun; null: there is nothing to ask. */
		askLeave: method(obj({ id: JobId }), union([Leave, nul()])),
		leaveAsked: method(obj({ id: JobId, round: int(), request: RequestIdSchema })),
		/**
		 * How question `round`, for `kinds`, ended. `by`: who allowed it; null: `isRefused`, a person declined, else nobody
		 * answered. What a person said counts also where the job had stopped asking by then.
		 */
		leaveSettled: method(obj({ id: JobId, round: int(), kinds: StandingKinds, by: GrantOrNull, isRefused: bool() })),
		/** Question `round` ended without an answer that counts: the next one asks the same. */
		leaveAnew: method(obj({ id: JobId, round: int() })),
		/** A person allows the job these; false: it hasn't begun, or is closed. */
		allow: method(obj({ id: JobId, kinds: StandingKinds, by: Grant }), bool()),
		leaveTold: method(obj({ id: JobId, rev: int() })),
		/** The first one first. */
		questions: queries(Question, { of: obj({ id: JobId }) }),
		/** The job's next question, or the open one that asks the same; null: the job isn't at work. */
		question: method(
			obj({ id: JobId, question: str(), choices: arr(str()), advice: str() }),
			union([Question, nul()]),
		),
		/** Changes one that is in one of the states `from`; null when it is in none of them. */
		questionStep: method(
			obj({ id: JobId, number: int(), from: arr(QuestionState), to: QuestionStep }),
			union([Question, nul()]),
		),
		/** The model its session is made with; none: what new sessions of the project start with. */
		model: queries(JobModel, { of: obj({ id: JobId }) }),
		/** False: the job no longer waits for its approval. */
		setModel: method(obj({ id: JobId, model: union([JobModel, nul()]) }), bool()),
		/** What was allowed in advance when it was asked for, or what its agent was told; null: nothing is kept. */
		standing: method(obj({ id: JobId }), union([JobStanding, nul()])),
		/** Keeps what its agent is about to be told, and has people asked for what else it needs, which it answers. */
		stand: method(obj({ id: JobId, given: Standing }), Leave),
		/** What a job at work last said of where it stands; gone once it is at work no more. */
		progress: queries(obj({ id: JobId, text: str(), at: EpochMs }), { of: obj({ id: JobId }) }),
		/** False: the job isn't at work. */
		setProgress: method(obj({ id: JobId, text: str() }), bool()),
		/**
		 * Counts a message its coordinator sends its session by itself, in the tool call `call`. `no`: the job takes none now;
		 * `many`: one too many, a person is to be asked; `wait`: a person was asked about another one.
		 */
		message: method(obj({ id: JobId, call: str() }), oneOf("yes", "no", "many", "wait")),
		/** Whether the job still takes such messages. */
		takesMessages: method(obj({ id: JobId }), bool()),
		/** A person let its coordinator go on: they are counted anew. */
		messagesAllowed: method(obj({ id: JobId })),
		/** The brakes that nobody was told of yet. */
		brakes: queries(Brake, { untold: obj({}) }),
		brakeTold: method(obj({ coordinator: CoordinatorId, until: EpochMs })),
		/** `by`: the approval, which allows what the job needs. To `opening`, from `asked` or from what an older version left `full`; null when it is neither any more. */
		begin: method(obj({ id: JobId, approvedBy: opt(PersonId), by: opt(Grant) }), union([JobRow, nul()])),
		/**
		 * Changes a job in one of the states `from`; null when it is in none of them. `tell`: the coordinator is told. `back`:
		 * the `reportedAt` of the last report sent back that the caller knew of (null: none); null too when there is another.
		 */
		step: method(
			obj({ id: JobId, from: arr(State), to: Step, tell: opt(bool()), back: opt(TimeOrNull) }),
			union([JobRow, nul()]),
		),
		/**
		 * From `stopping` to stopped, or closed when it was dropped, with its session still to be archived; null where it was
		 * stopped anew since `at`.
		 */
		rested: method(obj({ id: JobId, at: TimeOrNull }), union([JobRow, nul()])),
		/** When a dropped job whose session is still to be archived had stopped before that, or was dropped; null: it isn't one. */
		endedAt: method(obj({ id: JobId }), TimeOrNull),
		told: method(obj({ id: JobId, tell: int() })),
		/** A retry's message is sent, or not wanted any more. */
		sent: method(obj({ id: JobId })),
		/** Its session is about to be archived. `at`: now, when nothing hides it from the coordinator; else null. */
		archiving: method(obj({ id: JobId, at: TimeOrNull })),
		/** Nothing is left to do with its session. `archivedAt`: what the method of that name gives from now on. */
		done: method(obj({ id: JobId, archivedAt: TimeOrNull })),
		/**
		 * When this plugin archived its session, while nothing hid that from the coordinator; null: never, or by a version
		 * that didn't keep it. While the job still waits for it: the time given to `archiving`. Nobody can ask of an archived
		 * session whether it is Private, nor make one so.
		 */
		archivedAt: method(obj({ id: JobId }), TimeOrNull),
		/** Refused past the day's most. */
		propose: method(obj(Proposed)),
		/** Changes the thing's proposal while it is the one of `to.id` and open. */
		settle: method(obj({ thing: ThingId, to: Proposal })),
		/** Safe to repeat, as the hooks that call it are. */
		gone: method(obj({ what: Gone })),
	},
});

const JobsV1 = botsPlugin.table("jobs", {
	version: 1,
	columns: {
		id: str(),
		bot: BotId,
		coordinator: CoordinatorId,
		project: WorkspaceId,
		session: SessionId,
		closed: bool(),
		active: bool(),
		askedAt: EpochMs,
		changedAt: EpochMs,
		row: json(JobRowV1, { version: 1 }),
	},
	key: ["id"],
	indexes: {
		bot: ["bot", "closed", "changedAt"],
		coordinator: ["coordinator", "closed", "changedAt"],
		/** Unused, as is the one of `Backs`: to drop it raises the table's version, which older ones of this plugin refuse. */
		asked: ["coordinator", "askedAt"],
		project: ["project"],
		session: ["session"],
		closed: ["closed"],
		active: ["active"],
	},
});
const JobsV2 = evolveTable(JobsV1, (t) =>
	t
		.json(
			"row",
			json(JobRowV2, {
				version: 2,
				migrate: (old) => ({ ...(old as Static<typeof JobRowV1>), retries: 0, retrying: false, stoppedBy: null }),
			}),
		)
		.dropIndex("closed")
		.index("ended", ["closed", "changedAt"]),
);
const Jobs = evolveTable(JobsV2, (t) =>
	t.json(
		"row",
		json(JobRow, {
			version: 3,
			// Called alone, whichever version `old` has.
			migrate: (old) => ({
				...{ retries: 0, retrying: false, stoppedBy: null },
				...(old as Static<typeof JobRowV1> | Static<typeof JobRowV2>),
				...{ stopAt: null, left: "", approvedBy: null },
			}),
		}),
	),
);
/** Apart from the row: 0.6.0 refuses a newer version of the table above, and doesn't know this one. */
const Archived = botsPlugin.table("jobs-archived", {
	version: 1,
	columns: { id: str(), archivedAt: EpochMs },
	key: ["id"],
});
/** Apart from the row as well: the jobs dropped here whose session is still to be archived. */
const Dropped = botsPlugin.table("jobs-dropped", {
	version: 1,
	columns: { id: str(), endedAt: EpochMs },
	key: ["id"],
});
/** Apart from the row too: the older versions keep it unread. */
const Backs = botsPlugin.table("jobs-back", {
	version: 1,
	columns: {
		id: str(),
		reportedAt: EpochMs,
		coordinator: CoordinatorId,
		at: EpochMs,
		row: json(Back, { version: 1 }),
	},
	key: ["id", "reportedAt"],
	indexes: { coordinator: ["coordinator", "at"] },
});
/** Apart from the row too: an older version doesn't know them, and tells a job's agent that nothing is allowed in advance. */
const Standings = botsPlugin.table("jobs-standing", {
	version: 1,
	columns: { id: str(), row: json(JobStanding, { version: 1 }) },
	key: ["id"],
});
const Progresses = botsPlugin.table("jobs-progress", {
	version: 1,
	columns: { id: str(), text: str(), at: EpochMs },
	key: ["id"],
});
/** Apart from the row too: an older version opens such a job on the project's model. */
const Models = botsPlugin.table("jobs-model", {
	version: 1,
	columns: { id: str(), row: json(JobModel, { version: 1 }) },
	key: ["id"],
});
/** Apart from the row too: an older version tells the job's agent nothing of it. */
const Leaves = botsPlugin.table("jobs-leave", {
	version: 1,
	columns: { id: str(), row: json(Leave, { version: 1 }) },
	key: ["id"],
});
/** Apart from the row too: an older version answers none of them. */
const Questions = botsPlugin.table("jobs-question", {
	version: 1,
	columns: { id: str(), number: int(), row: json(Question, { version: 1 }) },
	key: ["id", "number"],
});
const AT_WORK: readonly JobRow["state"][] = ["running", "waiting"];
/** A stopped job takes no message by itself: that would start again what a person may have ended. */
const TAKES_MESSAGES: readonly JobRow["state"][] = [...AT_WORK, "reported"];
/** Apart from the row too: when its coordinator messaged its session by itself of late. */
const Messages = botsPlugin.table("jobs-messages", {
	version: 1,
	/** `asked`: the call that a person was asked about, once there were too many; else empty. */
	columns: { id: str(), asked: str(), sent: json(arr(EpochMs), { version: 1 }) },
	key: ["id"],
});
const Brakes = botsPlugin.table("jobs-brake", {
	version: 1,
	columns: { coordinator: CoordinatorId, untold: bool(), row: json(Brake, { version: 1 }) },
	key: ["coordinator"],
	indexes: { untold: ["untold"] },
});
/** How often all work was stopped: a table of the stop's own store can't be read where a note is stored. */
const Stops = botsPlugin.table("jobs-stops", { version: 1, columns: { id: str(), times: int() }, key: ["id"] });
const ALL = { id: "all" } as const;
const Proposals = botsPlugin.table("proposals", {
	version: 1,
	columns: { thing: ThingId, open: bool(), row: json(ProposalRow, { version: 1 }) },
	key: ["thing"],
	indexes: { open: ["open"] },
});

const ofBot = ({ bot, closed }: { bot: BotId; closed: boolean }) =>
	query(Jobs)
		.where((row) => and(eq(row.bot, bot), eq(row.closed, closed)))
		.orderBy((row) => row.changedAt, "desc");
const ofCoordinator = ({ coordinator, closed }: { coordinator: CoordinatorId; closed: boolean }) =>
	query(Jobs)
		.where((row) => and(eq(row.coordinator, coordinator), eq(row.closed, closed)))
		.orderBy((row) => row.changedAt, "desc");
const backsOf = ({ id }: { id: string }) =>
	query(Backs)
		.where((row) => eq(row.id, id))
		.orderBy((row) => row.reportedAt, "desc");
const questionsOf = ({ id }: { id: string }) =>
	query(Questions)
		.where((row) => eq(row.id, id))
		.orderBy((row) => row.number, "asc");
const ofSession = ({ session }: { session: SessionId }) => query(Jobs).where((row) => eq(row.session, session));

/** Whether a note it was sent back with is still sent. */
export const isGoing = ({ state }: Pick<JobRow, "state">): boolean => state === "running" || state === "waiting";

/** Whether a person approved it, but an older version didn't open it, as the project had as many open as it might. */
export const isLeftFull = ({ state, why }: Pick<JobRow, "state" | "why">): boolean =>
	state === "failed" && why === "full";

export function serveJobStore(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(JobStore, (_params, self) => {
		const jobs = self.table(Jobs);
		const proposals = self.table(Proposals);
		const archived = self.table(Archived);
		const droppedJobs = self.table(Dropped);
		const backs = self.table(Backs);
		const stops = self.table(Stops);
		const standings = self.table(Standings);
		const brakes = self.table(Brakes);
		const progresses = self.table(Progresses);
		const models = self.table(Models);
		const leaves = self.table(Leaves);
		const questions = self.table(Questions);
		const messages = self.table(Messages);
		const askedIn = async (tx: Tx, id: string): Promise<Question[]> => {
			const all: Question[] = [];
			for await (const { row } of tx.rows(questions, questionsOf({ id }))) all.push(row);
			return all;
		};
		const putQuestion = (tx: Tx, row: Question) => {
			tx.put(questions, { id: row.id, number: row.number, row });
			return row;
		};
		const leaveOf = async (tx: Tx, id: string) => (await tx.get(leaves, { id }))?.row ?? NO_LEAVE;
		/** A question that asks for none of `asks` is over. */
		const withAsks = (now: Leave, asks: StandingKind[]): Leave => ({
			...{ ...now, asks },
			open: now.open?.kinds.some((kind) => asks.includes(kind)) ? now.open : null,
		});
		const allowedBy = (now: Leave, kinds: readonly StandingKind[], by: Grant): Leave => ({
			...withAsks(now, without(now.asks, kinds)),
			allowed: {
				...now.allowed,
				...Object.fromEntries(kinds.map((kind) => [kind, now.allowed[kind] ?? by])),
			},
			refused: without(now.refused, kinds),
		});
		/** Counts a job that `asker` opens by itself; false where it is one too many. */
		const mayOpenAlone = async (tx: Tx, { coordinator, asker }: Pick<JobRow, "coordinator" | "asker">) => {
			const at = epochNow();
			const now = (await tx.get(brakes, { coordinator }))?.row;
			if (now !== undefined && now.until > at) return false;
			const opened = (now?.opened ?? []).filter((one) => at - one < BRAKE_MS);
			const isTooMany = opened.length >= BRAKE_JOBS;
			const until = (isTooMany ? at + BRAKE_MS : 0) as EpochMs;
			const row = { coordinator, opened: isTooMany ? opened : [...opened, at], until, asker, told: !isTooMany };
			tx.put(brakes, { coordinator, untold: isTooMany, row });
			return !isTooMany;
		};
		const put = (tx: Tx, row: JobRow) => {
			const { id, bot, coordinator, project, askedAt, changedAt } = row;
			tx.put(jobs, {
				...{ id, bot, coordinator, project, askedAt, changedAt, row },
				session: row.session ?? NO_SESSION,
				closed: row.state === "closed",
				active: row.state !== "closed" || row.tell > 0 || row.todo !== "none",
			});
			return row;
		};
		const change = async (tx: Tx, id: string, from: readonly JobRow["state"][], to: Step, tell = false) => {
			const now = (await tx.get(jobs, { id }))?.row;
			if (now === undefined || !from.includes(now.state)) return null;
			// What was allowed in advance counts no more: a person decides on this job.
			if (to.state === "asked") tx.delete(standings, { id });
			if (to.state !== undefined && !AT_WORK.includes(to.state)) {
				tx.delete(progresses, { id });
				for (const one of await askedIn(tx, id))
					if (isOpen(one)) putQuestion(tx, { ...one, state: "over" });
					// Sent back, the job doesn't hear an answer to what it did before.
					else if (one.untold) putQuestion(tx, { ...one, untold: false });
			}
			// Its agent can't hear the answer any more; back at work it asks anew for what it still needs.
			const leave = (await tx.get(leaves, { id }))?.row;
			if (leave !== undefined && leave.open !== null && to.state !== undefined && !AT_WORK.includes(to.state))
				tx.put(leaves, { id, row: { ...leave, open: null } });
			// What people allowed it ends with it.
			if (to.state === "closed" || to.closed) {
				tx.delete(leaves, { id });
				tx.delete(messages, { id });
			}
			const rev = now.rev + 1;
			// A step nobody is told of leaves nothing to tell of the state before it.
			const news = tell ? rev : to.state === undefined ? now.tell : 0;
			// A report sent back is known by its time: the next one's is later, also within a millisecond or on a clock set back.
			const last = (to.state ?? now.state) === "reported" ? await lastOf(tx, id) : null;
			const changedAt = Math.max(epochNow(), (last ?? 0) + 1) as EpochMs;
			if (to.state === "stopping" && to.closed && now.closed === null) {
				const hadEnded = !isGoing(now) && now.state !== "asked";
				const endedAt = (hadEnded ? (now.stopAt ?? now.changedAt) : to.stopAt) ?? changedAt;
				tx.put(droppedJobs, { id, endedAt });
			}
			return put(tx, { ...now, ...to, rev, tell: news, changedAt });
		};
		const patch = async (tx: Tx, id: string, act: (row: JobRow) => JobRow) => {
			const now = (await tx.get(jobs, { id }))?.row;
			if (now !== undefined) put(tx, act(now));
			return null;
		};
		const keep = (tx: Tx, id: string, archivedAt: EpochMs | null) =>
			archivedAt === null ? tx.delete(archived, { id }) : tx.put(archived, { id, archivedAt });
		const lastOf = async (tx: Tx, id: string): Promise<EpochMs | null> => {
			for await (const { reportedAt } of tx.rows(backs, backsOf({ id }))) return reportedAt;
			return null;
		};
		const putProposal = (tx: Tx, row: ProposalRow) =>
			tx.put(proposals, { thing: row.thing, open: row.proposal.state === "open", row });
		return {
			jobs: self.queries(
				jobs,
				{ map: ({ row }) => row, reads: ["row"] },
				{
					one: ({ id }: { id: string }) => query(Jobs).where((row) => eq(row.id, id)),
					ofBot,
					ofCoordinator,
					ofSession,
					open: (_args: Record<never, never>) => query(Jobs).where((row) => eq(row.closed, false)),
					closedSince: ({ since }: { since: EpochMs }) =>
						query(Jobs)
							.where((row) => and(eq(row.closed, true), gt(row.changedAt, since)))
							.orderBy((row) => row.changedAt, "desc"),
					active: (_args: Record<never, never>) => query(Jobs).where((row) => eq(row.active, true)),
				},
			),
			proposals: self.queries(
				proposals,
				{ map: ({ row }) => row, reads: ["row"] },
				{
					of: ({ thing }: { thing: ThingId }) => query(Proposals).where((row) => eq(row.thing, thing)),
					open: (_args: Record<never, never>) => query(Proposals).where((row) => eq(row.open, true)),
					all: (_args: Record<never, never>) => query(Proposals),
				},
			),
			ask: ({ job, state: wanted, given = NO_STANDING, model, needs = [] }, ctx) =>
				self.tx(async (tx) => {
					for await (const _own of tx.rows(jobs, ofSession({ session: job.asker })))
						throw invalid("args", "bots: a job's session can't open jobs");
					const at = epochNow();
					const id = uuidv7();
					const isAlone = wanted === "opening" && given.unattended !== null;
					const state = isAlone && !(await mayOpenAlone(tx, job)) ? "asked" : wanted;
					if (state === "opening") tx.put(standings, { id, row: { given, isSent: false } });
					if (model !== undefined) tx.put(models, { id, row: model });
					if (needs.length > 0)
						tx.put(leaves, { id, row: { ...NO_LEAVE, needs: STANDING.filter((kind) => needs.includes(kind)) } });
					return put(tx, {
						...job,
						...{ id, mark: uuidv7(), state, session: null, request: null, report: null },
						...{ why: "none", detail: "", openedAt: null, closed: null, tries: 0, retries: 0, todo: "none" },
						...{ retrying: false, stoppedBy: null, stopAt: null, left: "", approvedBy: null },
						...{ rev: 0, tell: 0, askedAt: at, changedAt: at },
					});
				}, ctx),
			model: self.queries(
				models,
				{ map: ({ row }) => row, reads: ["row"] },
				{ of: ({ id }: { id: string }) => query(Models).where((row) => eq(row.id, id)) },
			),
			setModel: ({ id, model }, ctx) =>
				self.tx(async (tx) => {
					const now = (await tx.get(jobs, { id }))?.row;
					// Its session is made with the model: one that is there already keeps it.
					if (now?.state !== "asked" || now.session !== null) return false;
					if (model === null) tx.delete(models, { id });
					else tx.put(models, { id, row: model });
					return true;
				}, ctx),
			standing: ({ id }, ctx) => self.tx(async (tx) => (await tx.get(standings, { id }))?.row ?? null, ctx),
			stand: ({ id, given }, ctx) =>
				self.tx(async (tx) => {
					tx.put(standings, { id, row: { given, isSent: true } });
					const now = await leaveOf(tx, id);
					const asks = now.needs.filter((kind) => given[kind] === null && now.allowed[kind] === null);
					const row = { ...now, asks, untold: false };
					if (now !== NO_LEAVE) tx.put(leaves, { id, row });
					return row;
				}, ctx),
			leave: self.queries(
				leaves,
				{ map: ({ row }) => row, reads: ["row"] },
				{ of: ({ id }: { id: string }) => query(Leaves).where((row) => eq(row.id, id)) },
			),
			need: ({ id, kinds }, ctx) =>
				self.tx(async (tx) => {
					const state = (await tx.get(jobs, { id }))?.row.state;
					if (state === undefined || !AT_WORK.includes(state)) return false;
					const now = await leaveOf(tx, id);
					const asks = STANDING.filter(
						(kind) =>
							now.asks.includes(kind) ||
							(kinds.includes(kind) && now.allowed[kind] === null && !now.refused.includes(kind)),
					);
					tx.put(leaves, { id, row: { ...now, asks } });
					return true;
				}, ctx),
			askLeave: ({ id }, ctx) =>
				self.tx(async (tx) => {
					const now = await leaveOf(tx, id);
					if (now.open !== null) return now;
					if (now.asks.length === 0) return null;
					const row = { ...now, open: { kinds: now.asks, request: null }, round: now.round + 1 };
					tx.put(leaves, { id, row });
					return row;
				}, ctx),
			leaveAsked: ({ id, round, request }, ctx) =>
				self.tx(async (tx) => {
					const now = await leaveOf(tx, id);
					if (now.open !== null && now.round === round)
						tx.put(leaves, { id, row: { ...now, open: { ...now.open, request } } });
					return null;
				}, ctx),
			leaveSettled: ({ id, round, kinds, by, isRefused }, ctx) =>
				self.tx(async (tx) => {
					const state = (await tx.get(jobs, { id }))?.row.state;
					// What was allowed ends with the job: nothing is added to one that is being closed.
					if (state === undefined || state === "stopping" || state === "closed") return null;
					const now = await leaveOf(tx, id);
					const isNow = now.open !== null && now.round === round;
					const left = kinds.filter((kind) => now.allowed[kind] === null);
					const isNews = by !== null ? left.length > 0 : isRefused && without(left, now.refused).length > 0;
					if (!isNow && !isNews) return null;
					const row =
						by !== null
							? allowedBy(now, kinds, by)
							: {
									...withAsks(now, without(now.asks, kinds)),
									refused: isRefused ? [...without(now.refused, left), ...left] : now.refused,
								};
					const open = isNow ? null : row.open;
					tx.put(leaves, { id, row: { ...row, open, rev: now.rev + 1, untold: true } });
					return null;
				}, ctx),
			leaveAnew: ({ id, round }, ctx) =>
				self.tx(async (tx) => {
					const now = await leaveOf(tx, id);
					if (now.open !== null && now.round === round) tx.put(leaves, { id, row: { ...now, open: null } });
					return null;
				}, ctx),
			allow: ({ id, kinds, by }, ctx) =>
				self.tx(async (tx) => {
					const job = (await tx.get(jobs, { id }))?.row;
					if (job === undefined || !["opening", ...AT_WORK, "reported"].includes(job.state)) return false;
					const now = await leaveOf(tx, id);
					if (kinds.every((kind) => now.allowed[kind] !== null)) return true;
					tx.put(leaves, { id, row: { ...allowedBy(now, kinds, by), rev: now.rev + 1, untold: true } });
					return true;
				}, ctx),
			leaveTold: ({ id, rev }, ctx) =>
				self.tx(async (tx) => {
					const now = await leaveOf(tx, id);
					if (now.untold) tx.put(leaves, { id, row: { ...now, untold: now.rev !== rev, toldAt: epochNow() } });
					return null;
				}, ctx),
			questions: self.queries(questions, { map: ({ row }) => row, reads: ["row"] }, { of: questionsOf }),
			question: ({ id, ...said }, ctx) =>
				self.tx(async (tx) => {
					const state = (await tx.get(jobs, { id }))?.row.state;
					if (state === undefined || !AT_WORK.includes(state)) return null;
					const all = await askedIn(tx, id);
					const same = all.find((one) => isOpen(one) && one.question === said.question);
					if (same !== undefined) return same;
					if (all.filter(isOpen).length >= QUESTIONS_OPEN)
						throw invalid(
							"args",
							`bots: ${QUESTIONS_OPEN} questions of this job are still open: go on with what doesn't depend on them, or end your turn and wait`,
						);
					const at = epochNow();
					const isMany = all.filter((one) => at - one.at < HOUR_MS).length >= QUESTIONS_AN_HOUR;
					return putQuestion(tx, {
						...{ id, number: (all.at(-1)?.number ?? 0) + 1, ...said, at },
						...{ state: isMany ? "person" : "coordinator", handed: isMany ? "many" : "none" },
						...{ sent: false, request: null, answer: null, untold: false, toldAt: null },
					});
				}, ctx),
			questionStep: ({ id, number, from, to }, ctx) =>
				self.tx(async (tx) => {
					const now = (await tx.get(questions, { id, number }))?.row;
					return now === undefined || !from.includes(now.state) ? null : putQuestion(tx, { ...now, ...to });
				}, ctx),
			progress: self.queries(
				progresses,
				{ map: (row) => row, reads: ["id", "text", "at"] },
				{ of: ({ id }: { id: string }) => query(Progresses).where((row) => eq(row.id, id)) },
			),
			setProgress: ({ id, text }, ctx) =>
				self.tx(async (tx) => {
					const state = (await tx.get(jobs, { id }))?.row.state;
					if (state === undefined || !AT_WORK.includes(state)) return false;
					tx.put(progresses, { id, text, at: epochNow() });
					return true;
				}, ctx),
			takesMessages: ({ id }, ctx) =>
				self.tx(async (tx) => {
					const state = (await tx.get(jobs, { id }))?.row.state;
					return state !== undefined && TAKES_MESSAGES.includes(state);
				}, ctx),
			message: ({ id, call }, ctx) =>
				self.tx(async (tx) => {
					const state = (await tx.get(jobs, { id }))?.row.state;
					if (state === undefined || !TAKES_MESSAGES.includes(state)) return "no";
					const at = epochNow();
					const now = await tx.get(messages, { id });
					const sent = (now?.sent ?? []).filter((one) => at - one < HOUR_MS);
					if (sent.length >= MESSAGES_AN_HOUR) {
						const asked = now?.asked || call;
						tx.put(messages, { id, asked, sent });
						return asked === call ? "many" : "wait";
					}
					tx.put(messages, { id, asked: "", sent: [...sent, at] });
					return "yes";
				}, ctx),
			messagesAllowed: ({ id }, ctx) =>
				self.tx(async (tx) => {
					tx.delete(messages, { id });
					return null;
				}, ctx),
			brakes: self.queries(
				brakes,
				{ map: ({ row }) => row, reads: ["row"] },
				{ untold: (_args: Record<never, never>) => query(Brakes).where((row) => eq(row.untold, true)) },
			),
			brakeTold: ({ coordinator, until }, ctx) =>
				self.tx(async (tx) => {
					const now = (await tx.get(brakes, { coordinator }))?.row;
					if (now?.until === until) tx.put(brakes, { coordinator, untold: false, row: { ...now, told: true } });
					return null;
				}, ctx),
			begin: ({ id, approvedBy = null, by }, ctx) =>
				self.tx(async (tx) => {
					const now = (await tx.get(jobs, { id }))?.row;
					if (now === undefined || (now.state !== "asked" && !isLeftFull(now))) return null;
					const row = await change(tx, id, [now.state], { state: "opening", why: "none", detail: "" });
					const leave = await leaveOf(tx, id);
					if (row !== null && by !== undefined && leave.needs.length > 0)
						tx.put(leaves, { id, row: allowedBy(leave, leave.needs, by) });
					return row && put(tx, { ...row, approvedBy });
				}, ctx),
			backs: self.queries(backs, { map: ({ row }) => row, reads: ["row"] }, { of: backsOf }),
			stops: (_args, ctx) => self.tx(async (tx) => (await tx.get(stops, ALL))?.times ?? 0, ctx),
			stopped: (_args, ctx) =>
				self.tx(async (tx) => {
					tx.put(stops, { ...ALL, times: ((await tx.get(stops, ALL))?.times ?? 0) + 1 });
					return null;
				}, ctx),
			sendBack: ({ stops: known, ...back }, ctx) =>
				self.tx(async (tx) => {
					const { id, reportedAt, note, person } = back;
					const before = (await tx.get(backs, { id, reportedAt }))?.row;
					if (before !== undefined) return before.note === note && before.person === person ? "sent" : "changed";
					const now = (await tx.get(jobs, { id }))?.row;
					if (now?.state !== "reported" || now.changedAt !== reportedAt || now.report === null) return "changed";
					if (known !== undefined && known !== ((await tx.get(stops, ALL))?.times ?? 0)) return "stopped";
					const { coordinator, report } = now;
					const at = epochNow();
					tx.put(backs, { id, reportedAt, coordinator, at, row: { ...back, report, at, sent: false } });
					await change(tx, id, ["reported"], {
						...{ state: "running", report: null, why: "none", detail: "", retries: 0, retrying: false },
						...{ stoppedBy: null, stopAt: null, left: "" },
					});
					return "sent";
				}, ctx),
			backSent: ({ id, reportedAt }, ctx) =>
				self.tx(async (tx) => {
					const now = await tx.get(backs, { id, reportedAt });
					if (now !== undefined) tx.put(backs, { ...now, row: { ...now.row, sent: true } });
					return null;
				}, ctx),
			backUnsent: ({ id, reportedAt }, ctx) =>
				self.tx(async (tx) => {
					// Sent back anew, it is about that note.
					if ((await lastOf(tx, id)) !== reportedAt || (await tx.get(backs, { id, reportedAt }))?.row.sent)
						return null;
					return patch(tx, id, (row) =>
						isGoing(row) || isBackUnsent(row)
							? row
							: { ...row, detail: [row.detail, BACK_UNSENT].filter(Boolean).join("\n") },
					);
				}, ctx),
			step: ({ id, from, to, tell, back }, ctx) =>
				self.tx(async (tx) => {
					if (back !== undefined && (await lastOf(tx, id)) !== back) return null;
					return change(tx, id, from, to, tell);
				}, ctx),
			rested: ({ id, at }, ctx) =>
				self.tx(async (tx) => {
					const now = (await tx.get(jobs, { id }))?.row;
					if (now?.stopAt !== at) return null;
					const isDropped = now.closed !== null;
					// One that an older version dropped stays as that one left it.
					const todo = isDropped && (await tx.get(droppedJobs, { id })) !== undefined ? "archive" : "none";
					const to = { state: isDropped ? "closed" : "stopped", left: "", todo } as const;
					// Of a drop the coordinator hears only when it was told before that something went on.
					return change(tx, id, ["stopping"], to, !isDropped || now.left !== "");
				}, ctx),
			endedAt: ({ id }, ctx) => self.tx(async (tx) => (await tx.get(droppedJobs, { id }))?.endedAt ?? null, ctx),
			told: ({ id, tell }, ctx) =>
				self.tx((tx) => patch(tx, id, (row) => (row.tell === tell ? { ...row, tell: 0 } : row)), ctx),
			sent: ({ id }, ctx) => self.tx((tx) => patch(tx, id, (row) => ({ ...row, retrying: false })), ctx),
			archiving: ({ id, at }, ctx) =>
				self.tx(async (tx) => {
					keep(tx, id, at);
					return null;
				}, ctx),
			done: ({ id, archivedAt }, ctx) =>
				self.tx((tx) => {
					keep(tx, id, archivedAt);
					tx.delete(droppedJobs, { id });
					return patch(tx, id, (row) => ({ ...row, todo: "none" }));
				}, ctx),
			archivedAt: ({ id }, ctx) => self.tx(async (tx) => (await tx.get(archived, { id }))?.archivedAt ?? null, ctx),
			propose: (row, ctx) =>
				self.tx(async (tx) => {
					const { thing, proposal } = row;
					const before = (await tx.get(proposals, { thing }))?.row.times ?? [];
					const times = before.filter((at) => at > proposal.at - DAY_MS);
					if (times.length >= PROPOSALS_A_DAY)
						throw invalid(
							"args",
							`bots: a bot gets at most ${PROPOSALS_A_DAY} proposals in 24 hours: tell a person what you would change`,
						);
					putProposal(tx, { ...row, times: [...times, proposal.at] });
					return null;
				}, ctx),
			settle: ({ thing, to }, ctx) =>
				self.tx(async (tx) => {
					const now = (await tx.get(proposals, { thing }))?.row;
					if (now?.proposal.id === to.id && now.proposal.state === "open")
						putProposal(tx, { ...now, proposal: to });
					return null;
				}, ctx),
			gone: ({ what }, ctx) =>
				self.tx(async (tx) => {
					const ids: string[] = [];
					const found =
						"bot" in what
							? query(Jobs).where((row) => eq(row.bot, what.bot))
							: "coordinator" in what
								? query(Jobs).where((row) => eq(row.coordinator, what.coordinator))
								: query(Jobs).where((row) => eq(row.project, what.workspace));
					for await (const { id } of tx.rows(jobs, found)) ids.push(id);
					for (const id of ids) {
						tx.delete(jobs, { id });
						tx.delete(archived, { id });
						tx.delete(droppedJobs, { id });
						tx.delete(standings, { id });
						tx.delete(progresses, { id });
						tx.delete(models, { id });
						tx.delete(leaves, { id });
						tx.delete(messages, { id });
						for (const { number } of await askedIn(tx, id)) tx.delete(questions, { id, number });
						for await (const { reportedAt } of tx.rows(backs, backsOf({ id })))
							tx.delete(backs, { id, reportedAt });
					}
					if ("workspace" in what) return null;
					if ("coordinator" in what) tx.delete(brakes, what);
					const thing = ("bot" in what ? what.bot : what.coordinator) as unknown as ThingId;
					if ((await tx.get(proposals, { thing })) !== undefined) tx.delete(proposals, { thing });
					return null;
				}, ctx),
		};
	});
}

/** Every row of a named query. */
export async function allOf<T>(
	page: (options: { after?: string }) => Promise<{ readonly items: readonly T[]; readonly next?: string }>,
): Promise<T[]> {
	const rows: T[] = [];
	for (let after: string | undefined; ; ) {
		const { items, next } = await page(after === undefined ? {} : { after });
		rows.push(...items);
		if (next === undefined) return rows;
		after = next;
	}
}

/** The sessions with a job that isn't closed. */
export async function sessionsAtWork(ctx: Ctx<PiRoamPrincipal>): Promise<Set<SessionId>> {
	const store = await ctx.get(JobStore, {});
	const rows = await allOf((options) => store.jobs.open.page({}, 100, ctx, options));
	return new Set(rows.flatMap(({ session }) => session ?? []));
}
