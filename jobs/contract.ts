import {
	arr,
	bool,
	EpochMs,
	int,
	lit,
	method,
	nul,
	obj,
	oneOf,
	PersonId,
	Server,
	Session,
	SessionId,
	type Static,
	str,
	union,
} from "@earendil-works/pi-roam/v1";
import { ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import { Doing, Grant, JobId, JobModel, JobReport, RequestIdSchema, STANDING, StandingKinds } from "../contract.ts";
import { botsPlugin } from "../plugin.ts";

export const BACK_NOTE_MAX = 4_000;
/** Ends the detail of a job that ended before the note it was sent back with was sent. */
export const BACK_UNSENT = "The note it was sent back with was not sent.";
/** Pi's own Stop reaches the main agent alone. */
export const STOPPED_IN_SESSION =
	"Stopped in its session: subagents at work there go on until they are done, or until the job is dropped.";
/** Said of every dropped job that had a session: no plugin is told what a command that has ended left running. */
export const MAY_RUN =
	"A program its agents left running in the background may go on, and one in an open terminal does until the session is archived: Bots can't end it.";
/** In place of a report or last answer that only the job's own chat shows. */
export const ONLY_THERE = "Shown only in the job's session.";
export const isBackUnsent = ({ detail }: { readonly detail: string }): boolean => detail.endsWith(BACK_UNSENT);
/** A report a person sent back: what they wrote, their name then, and when. No report for who can't open the job's session. */
export const EarlierReport = obj({
	...{ report: union([JobReport, nul()]), reportedAt: EpochMs, note: str(), name: str(), at: EpochMs },
	/** The note never reached the session, and won't any more. */
	isUnsent: bool(),
});
export type EarlierReport = Static<typeof EarlierReport>;

/** For people alone: no agent holds it. */
export const JobBack = botsPlugin.remote("job-back", {
	version: 1,
	params: { job: JobId },
	hostAddress: () => Server(),
	admission: obj({}),
	/** The last one first; for who can't open the job's session only their own notes that were not sent. */
	state: { earlier: arr(EarlierReport) },
	methods: {
		/**
		 * The job goes on in its session with `note`. `reportedAt`: the `changedAt` of the reported job the person saw; refused
		 * when it changed since. The same said twice counts once.
		 */
		send: method(obj({ reportedAt: EpochMs, note: str({ min: 1, max: BACK_NOTE_MAX }) })),
	},
});

export const Changes = union([
	/** Its session works in no folder, or in one of no repository. */
	obj({ kind: lit("none") }),
	/** Its session stands where other people's work may be too. */
	obj({ kind: lit("apart") }),
	obj({ kind: lit("unread") }),
	/** In a worktree of its own; no branch: "". */
	obj({ kind: lit("branch"), branch: str() }),
]);
export type Changes = Static<typeof Changes>;

/** For people who can open the job's session. */
export const JobChanges = botsPlugin.remote("job-changes", {
	version: 1,
	params: { job: JobId },
	hostAddress: () => Server(),
	admission: obj({}),
	methods: { read: method(obj({}), Changes) },
});

export const FAILURES_SEEN_MAX = 200;
/** The `jobKey` of each job that failed and that the person looked at since, the last one last. */
export const FailuresSeen = botsPlugin.preference<string[]>("failures-seen", {
	version: 1,
	schema: arr(str({ max: 200 }), { max: FAILURES_SEEN_MAX }),
	default: [],
});

/** What the agent of a running job last said of where it stands. */
export const Progress = obj({ text: str(), at: EpochMs });
export type Progress = Static<typeof Progress>;

/** For people; null where nothing was said, the job isn't at work, or the reader may not read its session's words. */
export const JobProgress = botsPlugin.remote("job-progress", {
	version: 1,
	params: { job: JobId },
	hostAddress: () => Server(),
	admission: obj({}),
	state: { progress: union([Progress, nul()]) },
});

/** What a job works with, beside what it is to do. */
export const Terms = obj({
	/** Null: what new sessions of the project start with. */
	model: union([JobModel, nul()]),
	/** What the coordinator said the job needs: approving the job allows it. */
	needs: StandingKinds,
	/** What people are still to be asked, or are asked now. */
	asks: StandingKinds,
	/** The open request for it. */
	request: union([RequestIdSchema, nul()]),
	/** What people allowed this very job. */
	allowed: arr(obj({ kind: oneOf(...STANDING), by: Grant })),
});
export type Terms = Static<typeof Terms>;

/** For people alone: no agent holds it. Null for who doesn't see the job's project. */
export const JobTerms = botsPlugin.remote("job-terms", {
	version: 1,
	params: { job: JobId },
	hostAddress: () => Server(),
	admission: obj({}),
	state: { terms: union([Terms, nul()]) },
	methods: {
		/** For who is Editor in the project, while the job waits for its approval. */
		setModel: method(obj({ model: union([ModelChoice, nul()]) })),
		/** For who is Editor in the project, from when the job begins until it is closed: this job may do these for its own work. */
		allow: method(obj({ needs: StandingKinds })),
	},
});

/** A question of a job's agent as people see it. */
export const QuestionSeen = obj({
	...{ number: int({ min: 1 }), question: str(), choices: arr(str()), advice: str(), at: EpochMs },
	state: oneOf("coordinator", "person", "answered", "unanswered", "over"),
	/** The open or settled request, where a person was asked. */
	request: union([RequestIdSchema, nul()]),
	answer: union([obj({ by: oneOf("coordinator", "person"), name: str(), text: str(), at: EpochMs }), nul()]),
});
export type QuestionSeen = Static<typeof QuestionSeen>;

/** For people alone. */
export const JobQuestions = botsPlugin.remote("job-questions", {
	version: 1,
	params: { job: JobId },
	hostAddress: () => Server(),
	admission: obj({}),
	state: {
		/** The first one first; none for who may not read the words of the job's session. */
		questions: arr(QuestionSeen),
		/** The requests that still wait for a person, for who sees the project; null for who doesn't. */
		waiting: union([arr(RequestIdSchema), nul()]),
	},
});

/** For a session's worker alone: a run of its main conversation was stopped, so its job, if it has one, is stopped too. */
export const JobRun = botsPlugin.remote("job-run", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	admission: obj({}),
	methods: { stopped: method() },
});

/** For people; null where the job had something new of late, isn't at work, or its session isn't theirs to open. */
export const JobQuiet = botsPlugin.remote("job-quiet", {
	version: 1,
	params: { job: JobId },
	hostAddress: () => Server(),
	admission: obj({}),
	state: {
		quiet: union([
			/** `request`: what people are asked about it; null once somebody chose to keep waiting. */
			obj({ minutes: int({ min: 1 }), doing: Doing, request: union([RequestIdSchema, nul()]) }),
			nul(),
		]),
	},
});

/**
 * For the server alone, on the worker of a job's session: what its agents do now. `mark` is another one as soon as any of
 * them had something new: a piece of an answer, a tool that began or ended, output of one. Null: none of them works.
 */
export const Pulse = union([obj({ mark: str(), doing: Doing }), nul()]);
export type Pulse = Static<typeof Pulse>;
export const JobPulse = botsPlugin.remote("job-pulse", {
	version: 1,
	params: { session: SessionId },
	hostAddress: ({ session }) => Session({ session }),
	admission: obj({}),
	methods: { read: method(obj({}), Pulse) },
});

/** For the server alone, on the worker of a job's session. */
export const JobSession = botsPlugin.remote("job-session", {
	version: 4,
	params: { session: SessionId },
	hostAddress: ({ session }) => Session({ session }),
	admission: obj({}),
	methods: {
		/**
		 * Ends what the job stopped at `at` has at work in the session, subagents too, and what still starts because of it.
		 * `left`: the agents that still work after some seconds; none: the session is at rest, but for what others started.
		 * `isDrop`: also what else waits in line there, such as another plugin's message, which a Stop leaves for the next run.
		 */
		stop: method(obj({ at: int({ min: 1 }), isDrop: bool() }), obj({ left: arr(str()) })),
		/** Ends the run that the message of session `from` with `requestId` started alone, or takes it out of the line. What others have in line goes on. */
		endMessage: method(obj({ from: SessionId, requestId: str({ min: 1 }) })),
		/** Whether a person wrote or answered in the session after `at`, or had a message in line as it was stopped since. */
		wrote: method(obj({ at: int({ min: 0 }) }), bool()),
		/** Whether the message sent with `requestId` still waits for the main agent to read it. */
		isQueued: method(obj({ requestId: str({ min: 1 }) }), bool()),
		/** Whether the goal of `job` ever reached the session. */
		hasGoal: method(obj({ job: JobId }), bool()),
		/** Whether the message that `person` sent with `requestId` ever reached the session. */
		hasGot: method(obj({ person: PersonId, requestId: str({ min: 1 }) }), bool()),
	},
});
