// Three kinds. A bot lives in a project: who it is, the memory its sessions share, and the sessions with a standing role.
// A coordinator lives outside projects, and sessions take it on. The settings, seeded in Pi, hold the pause, Dream Mode
// and the archiving of idle sessions; a place that wants them different makes its own. Jobs, the work a coordinator hands
// out, and the texts agents propose for a bot are in the kinds' second version; a coordinator's looks, its reading of a
// project's repository and what it knows of its person in the third, what it waits for in the fourth. What only one part uses is in that part's contract.ts.
import {
	admin,
	arr,
	attention,
	bool,
	EpochMs,
	editor,
	evolve,
	type IdOf,
	int,
	lit,
	method,
	nul,
	obj,
	oneOf,
	opt,
	PersonId,
	participant,
	type RequestId,
	Server,
	SessionId,
	type Static,
	str,
	union,
	viewer,
	WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { LOOK, LOOK_V1, LookedAt, LookedAtV1 } from "./gate/contract.ts";
import { ANSWER_MAX, Asked, CHOICES_MAX, Looks, Mute, PersonAsk } from "./looks/contract.ts";
import { messages } from "./messages.ts";
import { botsPlugin } from "./plugin.ts";
import { WaitAnswer, WaitAsk, WaitCancel, Waits } from "./waits/contract.ts";

export { messages } from "./messages.ts";

export const BotsApp = botsPlugin.app("app");

/** Every project below a place, and every session right in one, the newest activity first. */
export const BotProjects = botsPlugin.selection("projects", {
	kinds: [Project],
	depth: "below",
	sort: [{ by: "name", dir: "asc" }],
});
export const BotSessions = botsPlugin.selection("sessions", {
	kinds: [SessionWorkspace],
	depth: "here",
	sort: [{ by: "touchedAt", dir: "desc" }],
});

const Rev = int({ min: 0 });
const Color = str({ pattern: "^#[0-9a-fA-F]{6}$" });

/** Those a bot's stored look may name: an older Bots reads no other, so `DRAWN` are stored beside it. */
export const FIRST_SHAPES = [
	"round",
	"blob",
	"squircle",
	"capsule",
	"triangle",
	"hexagon",
	"cloud",
	"droplet",
] as const;
export const DRAWN = ["star", "flower", "heart", "leaf"] as const;
export const SHAPES = [...FIRST_SHAPES, ...DRAWN] as const;
export const EXPRESSIONS = [
	"curious",
	"happy",
	"focused",
	"sleepy",
	"neutral",
	"surprised",
	"excited",
	"laughing",
	"angry",
	"sad",
	"scared",
	"suspicious",
	"confused",
	"proud",
	"shy",
	"unimpressed",
] as const;
export const MOTIONS = ["calm", "playful", "still"] as const;
const lookWith = <const S extends readonly [string, ...string[]]>(shapes: S) =>
	obj({
		color: Color,
		shape: oneOf(...shapes),
		expression: oneOf(...EXPRESSIONS),
		motion: oneOf(...MOTIONS),
	});
export const Look = lookWith(SHAPES);
export type Look = Static<typeof Look>;
const LookV1 = lookWith(FIRST_SHAPES);

export const NAME_MAX = 120;
export const SOUL_MAX = 8_000;
const Name = str({ min: 1, max: NAME_MAX });
const PROFILE_V1 = { role: str({ max: NAME_MAX }), soul: str({ max: SOUL_MAX }), look: LookV1 };
export const PROFILE = { ...PROFILE_V1, look: Look };
/** Who a bot is, besides its name, which is its thing's own (`ref.name`). `edited`: a person picked its look. */
export const Profile = obj({ rev: Rev, edited: bool(), ...PROFILE });
export type Profile = Static<typeof Profile>;
/** As it is stored. */
export const ProfileV1 = obj({ rev: Rev, edited: bool(), ...PROFILE_V1 });
const EDIT_PROFILE = {
	/** The profile's `rev` as the editor read it: refused when it changed since. */
	rev: Rev,
	name: opt(Name),
	role: opt(PROFILE.role),
	soul: opt(PROFILE.soul),
};
export const ProfileEdit = obj({ ...EDIT_PROFILE, look: opt(Look) });

/** Who wrote something: a person, a session's agent, or this plugin (Dream Mode). */
export const By = union([
	obj({ kind: lit("person"), person: PersonId }),
	obj({ kind: lit("agent"), session: SessionId }),
	obj({ kind: lit("plugin") }),
]);
export type By = Static<typeof By>;

export const SECTIONS = ["facts", "lessons", "preferences"] as const;
export const CONFIDENCES = ["high", "medium", "low"] as const;
/** The most characters of one memory entry, and of a whole memory. */
export const ENTRY_MAX = 2_000;
export const MEMORY_MAX = 24_000;
/** An entry not written or confirmed for this many days is stale: to be checked before anyone relies on it. */
export const STALE_DAYS = 14;
export const isStale = (entry: { readonly at: number }, now: number): boolean =>
	now - entry.at > STALE_DAYS * 86_400_000;

const EntryId = str({ min: 1, max: 80 });
export const ENTRY = {
	section: oneOf(...SECTIONS),
	text: str({ min: 1, max: ENTRY_MAX }),
	confidence: oneOf(...CONFIDENCES),
};
/** The last day an entry counts, as 2026-12-31. */
export const Day = str({ min: 10, max: 10 });
const EntryDraftV1 = obj(ENTRY);
export const EntryDraft = obj({ ...ENTRY, until: opt(Day) });
export type EntryDraft = Static<typeof EntryDraft>;
/** `at`: when it was written or last confirmed. `by`: who wrote its text; confirming it doesn't change that. */
const ENTRY_V1 = { id: EntryId, rev: Rev, ...ENTRY, at: EpochMs, by: By };
/** As it is stored, and as an older Bots knows it: src/until.ts makes the one of the other. */
const EntryV1 = obj(ENTRY_V1);
export type EntryV1 = Static<typeof EntryV1>;
const MemoryV1 = obj({ rev: Rev, entries: arr(EntryV1) });
export const Entry = obj({ ...ENTRY_V1, until: opt(Day) });
export type Entry = Static<typeof Entry>;
export const MemoryKept = obj({ rev: Rev, entries: arr(Entry) });
export type MemoryKept = Static<typeof MemoryKept>;
/** `zone`: the time zone of the machine Pi runs on, in which its days count; there only where an entry has a last day. */
export const Memory = obj({ rev: Rev, entries: arr(Entry), zone: opt(str()) });
export type Memory = Static<typeof Memory>;

/**
 * One change, all or nothing. An entry is named with the `rev` it was read at: refused when it changed since. An update
 * dates its entry anew, also one that names no new field (a confirmation). `note`: what the change was for. `id`: the
 * change's own; an edit with the id of a change made already changes nothing, so a repeat after a restart is safe
 * while that change is kept.
 */
const UPDATE = {
	id: EntryId,
	rev: Rev,
	section: opt(ENTRY.section),
	text: opt(ENTRY.text),
	confidence: opt(ENTRY.confidence),
};
const EDIT_REST = {
	remove: opt(arr(obj({ id: EntryId, rev: Rev }), { max: 1_000 })),
	note: opt(str({ max: 1_000 })),
};
/** A dream's answer is stored in this form. */
export const MemoryEditV1 = obj({
	id: opt(EntryId),
	add: opt(arr(EntryDraftV1, { max: 200 })),
	update: opt(arr(obj(UPDATE), { max: 1_000 })),
	...EDIT_REST,
});
export type MemoryEditV1 = Static<typeof MemoryEditV1>;
/** `until` null: it has no last day any more. */
export const Until = union([Day, nul()]);
export const MemoryEdit = obj({
	id: opt(EntryId),
	add: opt(arr(EntryDraft, { max: 200 })),
	update: opt(arr(obj({ ...UPDATE, until: opt(Until) }), { max: 1_000 })),
	...EDIT_REST,
});
export type MemoryEdit = Static<typeof MemoryEdit>;
/** How many changes a memory keeps, to look at and undo, and how many characters they take stored; the newest always. */
export const CHANGES_KEPT = 50;
export const CHANGES_SIZE = 200_000;
/** A change made: the entries it took away (an updated one as it was) and those it put there. */
const CHANGE = { id: EntryId, at: EpochMs, by: By, note: str() };
const MemoryChangeV1 = obj({ ...CHANGE, removed: arr(EntryV1), added: arr(EntryV1), undone: bool() });
export const MemoryChange = obj({ ...CHANGE, removed: arr(Entry), added: arr(Entry), undone: bool() });
export type MemoryChange = Static<typeof MemoryChange>;
/** A memory as it is stored: never changed, so that an older Bots opens it. */
export const KeptV1 = obj({ memory: MemoryV1, changes: arr(MemoryChangeV1) });
/** One text a change kept: that of its entry `entry`, as the change took it away or put it there. */
export const KeptText = obj({ change: EntryId, entry: EntryId, side: oneOf("removed", "added") });
export type KeptText = Static<typeof KeptText>;
/** `change`: the id to undo it by; null when nothing changed. */
const MemoryAnswerV1 = obj({ change: union([EntryId, nul()]), memory: MemoryV1 });
export const MemoryAnswer = obj({ change: union([EntryId, nul()]), memory: Memory });
/** The shared members of 0.3.0, which later contracts start from. */
export const MEMORY_V1 = {
	Memory: MemoryV1,
	MemoryEdit: MemoryEditV1,
	MemoryAnswer: MemoryAnswerV1,
	MemoryChange: MemoryChangeV1,
};

export const ICONS = ["rocket", "merge", "shield", "sparkles", "flame", "compass", "wrench", "crown"] as const;
export const ROLE_TEXT_MAX = 4_000;
export const ROLE = {
	name: str({ min: 1, max: 80 }),
	icon: oneOf(...ICONS),
	color: Color,
	/** What the project's other sessions are told about it. */
	instruction: str({ min: 1, max: ROLE_TEXT_MAX }),
	/** What the session itself is told. */
	prompt: str({ max: ROLE_TEXT_MAX }),
};
export const RoleDraft = obj(ROLE);
export type RoleDraft = Static<typeof RoleDraft>;
/** A project session with a standing role ("special thread"), found by its name, unique in the project whatever its case. */
export const SpecialRole = obj({ session: SessionId, rev: Rev, ...ROLE, by: By, at: EpochMs });
export type SpecialRole = Static<typeof SpecialRole>;
/**
 * `rev`: the role's as read, left out for a session that has none; refused when it changed since. An agent sets a role of
 * `ROLE_PRESETS` as it is, on its own session, and never in place of one a person set.
 */
export const RoleSet = obj({ session: SessionId, rev: opt(Rev), ...ROLE });

/** Dream Mode's runs on one bot: the one under way, and the last ones, the newest first; `PERSONAL` ones count apart. */
export const DREAMS_KEPT = 20;
export const DreamRun = obj({
	/** Also the id of the memory change it made (`undoMemory` takes it back), if it made one. */
	id: EntryId,
	at: EpochMs,
	/** Who asked for it: a person, or the plugin on its schedule. */
	by: By,
	sessions: arr(SessionId),
	tokens: int({ min: 0 }),
	/** Empty when it went well; `PERSONAL` when it read nothing for that reason. */
	error: str(),
});
/** Every session with news may hold what is known about a person, which others who read the memory must not learn. */
export const PERSONAL = "personal";
export type DreamRun = Static<typeof DreamRun>;
export const Dreams = obj({
	open: union([obj({ id: EntryId, startedAt: EpochMs, sessions: arr(SessionId) }), nul()]),
	runs: arr(DreamRun),
});
export type Dreams = Static<typeof Dreams>;

const SHARED_STATE = { profile: ProfileV1, paused: bool(), memory: MemoryV1, dreams: Dreams };
const SHARED_METHODS = {
	editProfile: method(obj({ ...EDIT_PROFILE, look: opt(LookV1) }), ProfileV1),
	pause: method(obj({ paused: bool() })),
	changeMemory: method(MemoryEditV1, MemoryAnswerV1),
	/** The changes kept, the newest first: `CHANGES_KEPT` at most, fewer when they are large. */
	memoryChanges: method(obj({}), arr(MemoryChangeV1)),
	/** Takes a change back: what it added goes, what it removed returns; entries changed since stay as they are. */
	undoMemory: method(obj({ change: EntryId }), MemoryAnswerV1),
	/** Starts a dream now, whether or not Dream Mode is on; refused while one is under way or the bot is paused. */
	dreamNow: method(),
};
const SHARED_READS = ["profile", "paused", "memory", "memoryChanges", "dreams"] as const;
const INPUT_V1 = obj({ role: opt(PROFILE.role), soul: opt(PROFILE.soul), look: opt(LookV1) });
const INPUT = obj({ role: opt(PROFILE.role), soul: opt(PROFILE.soul), look: opt(Look) });

/** One per project, made by the plugin for each project it sees; one a person deletes stays away until they make one. */
const BotKindV1 = botsPlugin.thing("bot", {
	version: 1,
	override: true,
	make: { atLeast: { people: editor, agents: admin } },
	state: { ...SHARED_STATE, roles: arr(SpecialRole) },
	methods: {
		...SHARED_METHODS,
		setRole: method(RoleSet, SpecialRole),
		removeRole: method(obj({ session: SessionId })),
	},
	ticks: {
		read: { label: messages.message("tickRead"), gives: [...SHARED_READS, "roles"], atLeast: viewer },
		work: {
			label: messages.message("tickWork"),
			for: "agents",
			gives: ["read", "changeMemory", "setRole", "removeRole"],
			atLeast: participant,
		},
		edit: {
			label: messages.message("tickEdit"),
			for: "people",
			gives: ["read", "editProfile", "pause", "changeMemory", "undoMemory", "dreamNow", "setRole", "removeRole"],
			atLeast: editor,
		},
	},
	input: INPUT_V1,
});
export type BotId = IdOf<typeof BotKindV1>;
export const BotId = str<BotId>();

/** What a coordinator sees of the projects below its place; Private ones, and Private sessions, are left out. */
export const Overview = obj({
	projects: arr(
		obj({
			project: WorkspaceId,
			name: str(),
			bot: union([obj({ name: str(), role: str(), paused: bool() }), nul()]),
			roles: arr(obj({ name: str(), session: SessionId })),
		}),
	),
	coordinators: arr(obj({ name: str(), role: str(), paused: bool(), sessions: arr(SessionId) })),
});
export type Overview = Static<typeof Overview>;
/** The most sessions `inspect` answers, the last active first. */
export const INSPECT_SESSIONS = 30;
const inspectedWith = <E extends typeof EntryV1 | typeof Entry>(Each: E) =>
	obj({
		name: str(),
		bot: union([obj({ name: str(), role: str(), soul: str(), paused: bool(), memory: arr(Each) }), nul()]),
		sessions: arr(
			obj({
				session: SessionId,
				name: str(),
				role: opt(str()),
				state: oneOf("none", "working", "needs-you", "failed"),
				lastActive: EpochMs,
			}),
		),
	});
const InspectedV1 = inspectedWith(EntryV1);
export const Inspected = inspectedWith(Entry);
export type Inspected = Static<typeof Inspected>;

/** Belongs to no project; the sessions below its place may take it on, each at most one. */
const CoordinatorKindV1 = botsPlugin.thing("coordinator", {
	version: 1,
	make: { atLeast: editor, for: "people" },
	state: { ...SHARED_STATE, sessions: arr(SessionId) },
	methods: {
		...SHARED_METHODS,
		takeOn: method(obj({ session: SessionId })),
		letGo: method(obj({ session: SessionId })),
		/** For the agents of a session that took it on. */
		overview: method(obj({}), Overview),
		inspect: method(obj({ project: WorkspaceId }), InspectedV1),
	},
	ticks: {
		read: { label: messages.message("tickRead"), gives: [...SHARED_READS, "sessions"], atLeast: viewer },
		work: {
			label: messages.message("tickWork"),
			for: "agents",
			gives: ["read", "changeMemory", "overview", "inspect"],
			atLeast: participant,
		},
		edit: {
			label: messages.message("tickEdit"),
			for: "people",
			gives: ["read", "editProfile", "pause", "changeMemory", "undoMemory", "dreamNow", "takeOn", "letGo"],
			atLeast: editor,
		},
	},
	input: INPUT_V1,
});
export type CoordinatorId = IdOf<typeof CoordinatorKindV1>;
export const CoordinatorId = str<CoordinatorId>();

/** Whether coordinators may open jobs in a project: after a person approves each, at once, or not. */
export const JOB_MODES = ["ask", "on", "off"] as const;
/** `max` limits nothing: older versions, which read the same data, keep to it and refuse settings without it. */
export const JobSettings = obj({ mode: oneOf(...JOB_MODES), max: int({ min: 1, max: 3 }) });
export type JobSettings = Static<typeof JobSettings>;
export const FIRST_JOB_SETTINGS: JobSettings = { mode: "ask", max: 1 };

/** What people may allow every job of a project in advance, each for the job's own work alone. Anything else has no switch. */
export const STANDING = ["push", "pullRequest", "merge", "cleanUp"] as const;
export type StandingKind = (typeof STANDING)[number];
/** `unattended`: also a job the coordinator opens in a run that no person started begins without a question. */
export const STANDING_RULES = [...STANDING, "unattended"] as const;
/** Who allowed it, their name then, and when. */
export const Grant = obj({ person: PersonId, name: str(), at: EpochMs });
export type Grant = Static<typeof Grant>;
const GrantOrNull = union([Grant, nul()]);
/** Null: not allowed. It counts only while the project's mode is `on`, and each change of the mode takes all of it back. */
export const Standing = obj({
	push: GrantOrNull,
	pullRequest: GrantOrNull,
	merge: GrantOrNull,
	cleanUp: GrantOrNull,
	unattended: GrantOrNull,
});
export type Standing = Static<typeof Standing>;
export const NO_STANDING: Standing = {
	...{ push: null, pullRequest: null, merge: null, cleanUp: null },
	unattended: null,
};
/** Some of what a job may be allowed; what has no kind here needs a goal that names it and a person's approval of the job. */
export const StandingKinds = arr(oneOf(...STANDING));
/** So many jobs may a coordinator open by itself within `BRAKE_MS`; then each further one asks, for as long. */
export const BRAKE_JOBS = 10;
export const BRAKE_MS = 3_600_000;
/** The line of a running job that says where it stands. */
export const PROGRESS_MAX = 200;

export const RequestIdSchema = str<RequestId>({ min: 1 });
export const JobId = str({ min: 1, max: 80 });
export const JOB_TITLE_MAX = 80;
export const JOB_TEXT_MAX = 8_000;
export const REPORT_MAX = 8_000;
export const JOB = {
	title: str({ min: 1, max: JOB_TITLE_MAX }),
	goal: str({ min: 1, max: JOB_TEXT_MAX }),
	doneWhen: str({ min: 1, max: 2_000 }),
};
/** The model a job was asked for with, and its name at that time; the thinking level is one it runs at. */
export const JobModel = obj({ choice: ModelChoice, name: str() });
export type JobModel = Static<typeof JobModel>;
/**
 * `asked`: waits for a person's approval. `waiting`: its session waits for a person. `reported`: its agent says it is
 * done or blocked, which nobody accepted yet. `stopped`: its run ended without a report. Not closed: all but `closed`.
 */
export const JOB_STATES = [
	"asked",
	"opening",
	"running",
	"waiting",
	"reported",
	"failed",
	"stopped",
	"closed",
] as const;
/**
 * Why a job is failed, stopped or closed, where nobody said it by closing it. `gone`: its session or project was
 * archived, deleted, moved or made Private. `let-go`, `paused`, `off`: what kept it from being opened. `full`: an older version had a limit
 * for each project; such a job is opened now, unless it is closed.
 */
export const JOB_WHYS = [
	"none",
	"no-report",
	"run-stopped",
	"run-failed",
	"declined",
	"expired",
	"gone",
	"let-go",
	"paused",
	"off",
	"full",
	"not-made",
] as const;
export const JOB_OUTCOMES = ["accepted", "dropped"] as const;
const JobNote = str({ max: 1_000 });
/** An agent's words, not checked by anyone. `none`: the run ended without a report, `summary` is its last answer. */
export const JobReport = obj({
	outcome: oneOf("done", "blocked", "none"),
	summary: str({ max: REPORT_MAX }),
	/** What was run and what came out. */
	evidence: str({ max: REPORT_MAX }),
});
export type JobReport = Static<typeof JobReport>;
export const JobClosed = obj({ outcome: oneOf(...JOB_OUTCOMES), by: By, note: str() });
/**
 * A job as a reader may see it. The names are those of the time it was asked for; `coordinatorName` is empty for who sees
 * neither the coordinator's place nor the session that asked.
 */
export const Job = obj({
	id: JobId,
	coordinator: CoordinatorId,
	coordinatorName: str(),
	project: WorkspaceId,
	projectName: str(),
	/** The project's bot: a person's `stopJob` and `closeJob` are on it, held at `project`. */
	bot: BotId,
	/** Null before it is opened. */
	session: union([SessionId, nul()]),
	/** The coordinator's session that asked for it. */
	asker: SessionId,
	...JOB,
	state: oneOf(...JOB_STATES),
	/** The open request to approve it, while `asked`. */
	request: union([RequestIdSchema, nul()]),
	report: union([JobReport, nul()]),
	why: oneOf(...JOB_WHYS),
	/** More on `why`: a person's words, the error, or, while `running` with `run-stopped`, the agents still at work. Of a dropped one also what may still run. */
	detail: str(),
	askedAt: EpochMs,
	/** When its session got the goal. */
	openedAt: union([EpochMs, nul()]),
	changedAt: EpochMs,
	closed: union([JobClosed, nul()]),
	/** The reader may stop and close it: Editor in the project. */
	canAct: bool(),
	/** The reader can't open its session: `report` is null, `detail` and the note of `closed` empty then. */
	hidden: bool(),
});
export type Job = Static<typeof Job>;
export const JobClose = obj({ job: JobId, outcome: oneOf(...JOB_OUTCOMES), note: opt(JobNote) });
/** What a coordinator's agent reads of its jobs. `gone`: it can't be seen any more, and nothing else is told of it. */
export const JobSeen = obj({
	job: JobId,
	project: WorkspaceId,
	title: str(),
	state: oneOf(...JOB_STATES),
	gone: bool(),
	session: union([SessionId, nul()]),
	report: union([JobReport, nul()]),
	why: oneOf(...JOB_WHYS),
	detail: str(),
	closed: union([obj({ outcome: oneOf(...JOB_OUTCOMES), byPerson: bool(), note: str() }), nul()]),
	changedAt: EpochMs,
});
export type JobSeen = Static<typeof JobSeen>;

const PROPOSED = { role: PROFILE.role, soul: PROFILE.soul };
/**
 * The last text an agent proposed for a bot. `changed`: applied by a person, but the bot changed meanwhile, so nothing
 * was written. `refused`: the person was no longer allowed to. `closed`: nobody answered, or its session is gone.
 */
export const Proposal = obj({
	id: str(),
	/** The session whose agent proposed it. */
	session: SessionId,
	at: EpochMs,
	why: str(),
	now: obj(PROPOSED),
	/** Both texts whole, also one that stays. */
	next: obj(PROPOSED),
	/** The request to answer, while `open`. */
	request: union([RequestIdSchema, nul()]),
	state: oneOf("open", "applied", "declined", "changed", "refused", "closed"),
	/** Who answered it. */
	by: union([PersonId, nul()]),
	note: str(),
});
export type Proposal = Static<typeof Proposal>;
export const PROPOSAL_WHY_MAX = 1_000;
/** How many proposals one bot gets within 24 hours: each asks people anew. */
export const PROPOSALS_A_DAY = 10;
const ProposalDraft = {
	role: opt(PROFILE.role),
	soul: opt(PROFILE.soul),
	why: str({ min: 1, max: PROPOSAL_WHY_MAX }),
};

/** May a coordinator open this job? Decline is the request's own. `always` also sets the project's mode to `on`. */
export const JobRequest = botsPlugin.request("job", {
	version: 1,
	input: obj({ job: JobId, workspace: WorkspaceId, bot: BotId, coordinator: str(), project: str(), ...JOB }),
	answer: obj({ choice: oneOf("approve", "always") }),
	answeredBy: { atLeast: editor },
	raisedBy: "agents",
	title: messages.message("requestJob"),
	describe: ({ coordinator, project, title }) => `${coordinator} wants to open a job in ${project}: ${title}`,
	waiting: "Waiting for a person to approve a job",
	// The coordinator is told of a decline only, by the plugin.
	notice: false,
});
/** May this one job do these, for its own work? Raised for a job that began without its approval, or that needs more. */
export const LeaveRequest = botsPlugin.request("job-leave", {
	version: 1,
	input: obj({
		...{ job: JobId, workspace: WorkspaceId, bot: BotId, project: str(), title: JOB.title, goal: JOB.goal },
		needs: StandingKinds,
	}),
	answer: obj({}),
	answeredBy: { atLeast: editor },
	raisedBy: "agents",
	// Only what a session's worker raised can be withdrawn.
	workerRaise: true,
	title: messages.message("requestLeave"),
	describe: ({ project, title }) => `A job in ${project} asks to be allowed more: ${title}`,
	waiting: "Waiting for a person to allow a job more",
	// The job's agent is told by the plugin.
	notice: false,
});
/**
 * Apply this text to a bot? An answer applies it, unless the bot's `proposal` is another one by then or the bot
 * changed: `proposal` on the thing says what came of it.
 */
export const ProfileRequest = botsPlugin.request("profile", {
	version: 1,
	input: obj({
		proposal: str(),
		workspace: WorkspaceId,
		thing: union([obj({ kind: lit("bot"), id: BotId }), obj({ kind: lit("coordinator"), id: CoordinatorId })]),
		name: str(),
		now: obj(PROPOSED),
		next: obj(PROPOSED),
	}),
	answer: obj({}),
	answeredBy: { atLeast: editor },
	raisedBy: "agents",
	title: messages.message("requestProfile"),
	describe: ({ name }) => `An agent proposes a new role or soul for ${name}`,
	waiting: "Waiting for a person to look at a new role or soul",
	toAgent: (outcome) =>
		outcome.kind === "resolved"
			? "A person agreed to the proposed text. It was applied unless the bot changed meanwhile."
			: undefined,
});
/** What a job's agent may ask its coordinator. `advice`: what it would do itself. */
export const QUESTION = {
	question: str({ min: 1, max: 2_000 }),
	choices: opt(arr(str({ min: 1, max: 200 }), { max: CHOICES_MAX })),
	advice: opt(str({ max: 1_000 })),
};
/** So long a coordinator has for a job's question before it goes to a person. */
export const QUESTION_MS = 600_000;
/** So many questions of one job go to its coordinator within an hour; each further one goes to a person. */
export const QUESTIONS_AN_HOUR = 10;
/** So many questions of one job may be open at once. */
export const QUESTIONS_OPEN = 5;
/**
 * Why a question went to a person. `handed`: the coordinator said so. `away`: it is paused, or its session let it go.
 * `marked`: one of the two sessions has a calendar's mark. `late`, `many`: past the two limits above.
 */
export const HANDED = ["none", "handed", "away", "marked", "late", "many"] as const;
/** What a job's agent asks and its coordinator didn't answer. The answer allows the job nothing. */
export const QuestionRequest = botsPlugin.request("job-question", {
	version: 1,
	input: obj({
		...{ job: JobId, project: str(), title: JOB.title, question: QUESTION.question },
		...{ choices: arr(str()), advice: str(), handed: oneOf(...HANDED) },
	}),
	answer: obj({ choice: opt(str({ max: 200 })), text: opt(str({ max: ANSWER_MAX })) }),
	answeredBy: { atLeast: editor },
	raisedBy: "agents",
	// Only what a session's worker raised can be withdrawn.
	workerRaise: true,
	title: messages.message("requestQuestion"),
	describe: ({ project, title, question }) => `A job in ${project} (${title}) asks: ${question}`,
	waiting: "Waiting for a person to answer a job's question",
	// The job's agent is told by the plugin.
	notice: false,
});
/** What a job's agents do at the moment, as far as Pi tells. `lane`: a command waits for its turn in the heavy lane. */
export const Doing = union([
	obj({ kind: lit("lane"), ahead: int({ min: 1 }) }),
	obj({ kind: lit("tool"), name: str() }),
	obj({ kind: lit("model") }),
]);
export type Doing = Static<typeof Doing>;
/** Tells people that a job at work had nothing new for a while. To decline it is to keep waiting. */
export const QuietRequest = botsPlugin.request("job-quiet", {
	version: 1,
	input: obj({
		...{ job: JobId, project: str(), title: JOB.title, minutes: int({ min: 1 }), doing: Doing },
		/** The last line its agent said of where it stands; empty: none, or none that may be told. */
		said: str(),
	}),
	answer: obj({ choice: lit("stop") }),
	answeredBy: { atLeast: editor },
	raisedBy: "agents",
	// Only what a session's worker raised can be withdrawn.
	workerRaise: true,
	// An older Bots can't withdraw it, nobody can answer it there, and its job counts as waiting until it ends by itself.
	lasts: 12 * 3_600_000,
	title: messages.message("requestQuiet"),
	describe: ({ project, title, minutes }) =>
		`A job in ${project} has had nothing new for ${minutes} minutes: ${title}`,
	// No agent is told how it ended, which would start a run.
	notice: false,
});
/** What a session asks people while it goes on, or Bots for its job: it keeps no session from resting. */
export const ASIDE: readonly string[] = [
	ProfileRequest.name,
	LeaveRequest.name,
	QuestionRequest.name,
	QuietRequest.name,
];

const FOLLOW = {
	state: {
		/** Those not closed first, then the last closed ones, each the newest change first. */
		jobs: arr(Job),
		proposal: union([Proposal, nul()]),
	},
	tick: { label: messages.message("tickFollow"), gives: ["jobs", "proposal"] },
	data: { for: { follow: "people" }, atLeast: { follow: viewer } },
} as const;
/**
 * Takes a text no longer in the memory out of every change kept, for good, with the notes of those changes. The changes and
 * their ids stay. Refused while an entry still says it.
 */
const FORGET = { methods: { forgetText: method(KeptText) } };
const EDIT = ["read", "editProfile", "pause", "changeMemory", "undoMemory", "dreamNow"] as const;

const BotKindV2 = BotKindV1.evolve(
	(e) =>
		e
			.addMembers({
				state: {
					...FOLLOW.state,
					jobSettings: JobSettings,
					/** The job the calling agent's session works on, while it isn't closed. */
					ownJob: union([obj({ id: JobId, title: str(), state: oneOf(...JOB_STATES) }), nul()]),
				},
				methods: {
					setJobs: method(JobSettings),
					/** Stops its session's agents, `running` with why `run-stopped` until all have ended. Refused before it is opened: drop it instead. */
					stopJob: method(obj({ job: JobId })),
					/** `accepted` archives its session once that is idle; `dropped` stops all agents there first. */
					closeJob: method(JobClose),
					/** For the agents of a job's session. */
					report: method(obj({ outcome: oneOf("done", "blocked"), summary: str(), evidence: str() })),
					/** For the agents of the project's sessions. */
					propose: method(obj(ProposalDraft)),
				},
			})
			.addTick("follow", FOLLOW.tick)
			.changeTick("read", { gives: [...SHARED_READS, "roles", "jobSettings"] })
			.changeTick("work", {
				gives: ["read", "changeMemory", "setRole", "removeRole", "ownJob", "report", "propose"],
			})
			.changeTick("edit", { gives: [...EDIT, "setRole", "removeRole", "setJobs", "stopJob", "closeJob"] }),
	FOLLOW.data,
);

const BotKindV3 = BotKindV2.evolve((e) => e.state("profile", Profile).method("editProfile", ProfileEdit, Profile), {
	input: INPUT,
});

const BotKindV4 = BotKindV3.evolve((e) =>
	e.addMembers(FORGET).changeTick("edit", {
		gives: [...EDIT, "setRole", "removeRole", "setJobs", "stopJob", "closeJob", "forgetText"],
	}),
);

/** An entry of a memory may have a last day. */
const BotKindV5 = BotKindV4.evolve((e) =>
	e
		.state("memory", Memory)
		.method("changeMemory", MemoryEdit, MemoryAnswer)
		.result("memoryChanges", arr(MemoryChange))
		.result("undoMemory", MemoryAnswer),
);

export const BotKind = BotKindV5.evolve((e) =>
	e
		.addMembers({
			state: { standing: Standing },
			methods: {
				/** For a person alone. Refused to allow anything while the mode isn't `on`. */
				setStanding: method(obj({ rule: oneOf(...STANDING_RULES), on: bool() })),
				/** For the agents of a job's session, while it is at work: one line on where it stands. */
				progress: method(obj({ text: str() })),
				/** For the agents of a job's session, while it is at work: people are asked to allow this job more. It allows nothing. */
				askLeave: method(
					obj({ needs: StandingKinds }),
					obj({ asked: StandingKinds, allowed: StandingKinds, declined: StandingKinds }),
				),
				/** For the same: one question to the job's coordinator, or to a person where that one can't answer. */
				askCoordinator: method(obj(QUESTION), obj({ number: int({ min: 1 }) })),
			},
		})
		.changeTick("work", {
			gives: [
				...["read", "changeMemory", "setRole", "removeRole", "ownJob", "report", "propose"],
				...["progress", "askLeave", "askCoordinator"],
			] as const,
		})
		.changeTick("read", { gives: [...SHARED_READS, "roles", "jobSettings", "standing"] })
		.changeTick("edit", {
			gives: [
				...EDIT,
				...(["setRole", "removeRole", "setJobs", "stopJob", "closeJob", "forgetText", "setStanding"] as const),
			],
		}),
);

/** Every project's bot below a place, for the rail. */
export const RailBots = botsPlugin.selection("rail-bots", {
	kinds: [BotKind],
	depth: "below",
	sort: [{ by: "name", dir: "asc" }],
});

/** The sessions at work below a place. */
export const WorkingSessions = botsPlugin.selection("working-sessions", {
	kinds: [SessionWorkspace],
	depth: "below",
	where: attention("working"),
	sort: [{ by: "touchedAt", dir: "desc" }],
});

const CoordinatorKindV2 = CoordinatorKindV1.evolve(
	(e) =>
		e
			.addMembers({
				state: FOLLOW.state,
				methods: {
					/** These are for the agents of a session that took it on. */
					openJob: method(
						obj({ project: WorkspaceId, ...JOB }),
						obj({ job: JobId, state: oneOf("asked", "opening") }),
					),
					seeJobs: method(obj({ project: opt(WorkspaceId) }), arr(JobSeen)),
					closeOwnJob: method(JobClose),
					/** `project`: for that project's bot instead. */
					propose: method(obj({ project: opt(WorkspaceId), ...ProposalDraft })),
				},
			})
			.addTick("follow", FOLLOW.tick)
			.changeTick("work", {
				gives: ["read", "changeMemory", "overview", "inspect", "openJob", "seeJobs", "closeOwnJob", "propose"],
			}),
	FOLLOW.data,
);

export const Removal = obj({
	name: str(),
	inside: arr(str()),
	atWork: bool(),
});
/** What a person reads before they allow it. */
export const REMOVE = {
	name: str({ max: 500 }),
	inside: arr(str({ max: 500 })),
};

const CoordinatorKindV3 = CoordinatorKindV2.evolve((e) =>
	e
		.addMembers({
			state: { looks: Looks },
			methods: {
				/** Whether changes in a project may wake it. */
				mute: method(Mute),
				/** These are for the agents of a session that took it on. */
				askPerson: method(obj(PersonAsk), Asked),
				lookAt: method(obj(LOOK_V1), LookedAtV1),
				/**
				 * The memory about the one person who can open the calling session; null where that isn't so, or `persons`,
				 * whose messages are in the run, has anybody else.
				 */
				aboutPerson: method(obj({ persons: arr(PersonId) }), union([MemoryV1, nul()])),
				/** Refused unless `person`, whose messages alone are in the run, is that one. */
				rememberPerson: method(obj({ person: PersonId, edit: MemoryEditV1 }), MemoryAnswerV1),
			},
		})
		/** `byPerson`: whether a person started the run that asks. Left out, a person is asked first, whatever the project allows. */
		.args("openJob", obj({ project: WorkspaceId, ...JOB, byPerson: opt(bool()) }))
		.changeTick("follow", { gives: [...FOLLOW.tick.gives, "looks"] })
		.changeTick("work", {
			gives: [
				...["read", "changeMemory", "overview", "inspect", "openJob", "seeJobs", "closeOwnJob", "propose"],
				...["askPerson", "lookAt", "aboutPerson", "rememberPerson"],
			] as const,
		})
		.changeTick("edit", { gives: [...EDIT, "takeOn", "letGo", "mute"] }),
);

const CoordinatorKindV4 = CoordinatorKindV3.evolve((e) =>
	e
		.addMembers({
			methods: {
				/**
				 * For the agents of a session that took it on. Refused unless `persons`, whose messages alone are in the run, may
				 * all edit the project's bot. Answers whether the bot is paused now, by itself or by the settings.
				 */
				pauseBot: method(
					obj({ project: WorkspaceId, paused: bool(), persons: arr(PersonId) }),
					obj({ paused: bool() }),
				),
				/**
				 * `inside`: the projects in it, archived with it.
				 */
				checkRemoval: method(obj({ project: WorkspaceId }), Removal),
				/**
				 * Archives the project; its folder is never touched. Refused unless all that is said of it is as `checkRemoval`
				 * would answer now, and `persons` may all archive it.
				 */
				removeProject: method(
					obj({ project: WorkspaceId, ...REMOVE, persons: arr(PersonId) }),
					obj({ archived: bool() }),
				),
			},
		})
		.changeTick("work", {
			gives: [
				...["read", "changeMemory", "overview", "inspect", "openJob", "seeJobs", "closeOwnJob", "propose"],
				...["askPerson", "lookAt", "aboutPerson", "rememberPerson", "pauseBot", "checkRemoval", "removeProject"],
			] as const,
		}),
);

const CoordinatorKindV5 = CoordinatorKindV4.evolve(
	(e) => e.state("profile", Profile).method("editProfile", ProfileEdit, Profile),
	{ input: INPUT },
);

const CoordinatorKindV6 = CoordinatorKindV5.evolve((e) =>
	e
		.addMembers({
			state: { waits: Waits },
			methods: {
				cancelWait: method(WaitCancel),
				/** For the agents of a session that took it on. */
				waitFor: method(obj(WaitAsk), WaitAnswer),
			},
		})
		.changeTick("follow", { gives: [...FOLLOW.tick.gives, "looks", "waits"] })
		.changeTick("work", {
			gives: [
				...["read", "changeMemory", "overview", "inspect", "openJob", "seeJobs", "closeOwnJob", "propose"],
				...["askPerson", "lookAt", "aboutPerson", "rememberPerson", "pauseBot", "checkRemoval", "removeProject"],
				"waitFor",
			] as const,
		})
		.changeTick("edit", { gives: [...EDIT, "takeOn", "letGo", "mute", "cancelWait"] }),
);

const CoordinatorKindV7 = CoordinatorKindV6.evolve((e) =>
	e.addMembers(FORGET).changeTick("edit", { gives: [...EDIT, "takeOn", "letGo", "mute", "cancelWait", "forgetText"] }),
);

const CoordinatorKindV8 = CoordinatorKindV7.evolve((e) =>
	e
		.state("memory", Memory)
		.method("changeMemory", MemoryEdit, MemoryAnswer)
		.result("memoryChanges", arr(MemoryChange))
		.result("undoMemory", MemoryAnswer)
		.result("inspect", Inspected)
		.result("aboutPerson", union([Memory, nul()]))
		.method("rememberPerson", obj({ person: PersonId, edit: MemoryEdit }), MemoryAnswer),
);

/**
 * In `openJob`, `model`: what the job's session runs on from its first run; left out, what new sessions of the project start with.
 * `needs`: what a person is asked to allow this job, where its project doesn't allow it in advance. It allows nothing.
 */
const CoordinatorKindV9 = CoordinatorKindV8.evolve((e) =>
	e
		.addMembers({
			methods: {
				/**
				 * For the agents of a session that took it on: answers question `number` of a job of its own, once, as an agent's
				 * word. Without `answer` a person is asked. `to`: who has it now.
				 */
				answerQuestion: method(
					obj({ job: JobId, number: int({ min: 1 }), answer: opt(str({ min: 1, max: ANSWER_MAX })) }),
					obj({ to: oneOf("job", "person") }),
				),
			},
		})
		.args(
			"openJob",
			obj({
				...{ project: WorkspaceId, ...JOB, byPerson: opt(bool()) },
				...{ model: opt(ModelChoice), needs: opt(StandingKinds) },
			}),
		)
		.changeTick("work", {
			gives: [
				...["read", "changeMemory", "overview", "inspect", "openJob", "seeJobs", "closeOwnJob", "propose"],
				...["askPerson", "lookAt", "aboutPerson", "rememberPerson", "pauseBot", "checkRemoval", "removeProject"],
				...["waitFor", "answerQuestion"],
			] as const,
		}),
);

export const CoordinatorKind = CoordinatorKindV9.evolve((e) => e.method("lookAt", obj(LOOK), LookedAt));

/**
 * An open request as Bots' pages may show it. Not `named`: a session with a calendar's mark has to do with it, or that can't
 * be told. `description` and `place`, which names the session, are empty then, and it is answered in its own chat alone.
 */
const ASK_V1 = {
	request: RequestIdSchema,
	type: str(),
	/** Whose chat shows it; null: only the Inbox does. */
	session: union([SessionId, nul()]),
	workspace: WorkspaceId,
	named: bool(),
	description: str(),
	place: str(),
};
/** `job`: the job it is about. Only a session's agent has its session on a request, not the server that asks for a job. */
const ASK_V2 = { ...ASK_V1, job: opt(str()) };
/** `raisedAt`: since when it waits. */
export const Ask = obj({ ...ASK_V2, raisedAt: EpochMs });
export type Ask = Static<typeof Ask>;
const AsksForMeV1 = botsPlugin.remote("asks-for-me", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	admission: obj({}),
	/** Another one once a session got a mark: `open` may say less then. */
	state: { marks: str() },
	/** What the reader may answer now, the newest first. */
	methods: { open: method(obj({}), arr(obj(ASK_V1))) },
});
const AsksForMeV2 = evolve(AsksForMeV1, (e) => e.result("open", arr(obj(ASK_V2))));
export const AsksForMe = evolve(AsksForMeV2, (e) => e.result("open", arr(Ask)));

/** The jobs of all projects that wait for the reader: waiting, failed, stopped or reported, where they are Editor. */
export const JobsForMe = botsPlugin.remote("jobs-for-me", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	admission: obj({}),
	state: { jobs: arr(Job) },
});

const DREAM = {
	on: bool(),
	everyHours: int({ min: 1, max: 720 }),
	/** Null: that of the session read first. A model works only when one of the bot's sessions runs on it. */
	model: union([ModelChoice, nul()]),
	/** The most tokens of conversation one run reads. */
	maxTokens: int({ min: 1_000, max: 1_000_000 }),
};
const ARCHIVE = { on: bool(), idleHours: int({ min: 1, max: 8_760 }) };
const SETTINGS_V1 = { paused: bool(), dream: obj(DREAM), archive: obj(ARCHIVE) };
const SettingsV1 = obj(SETTINGS_V1);
export type SettingsV1 = Static<typeof SettingsV1>;
const Hour = int({ min: 0, max: 23 });
const LOOKS = {
	on: bool(),
	everyMinutes: int({ min: 5, max: 1_440 }),
	/** Full hours of the clock of the machine Pi runs on. No coordinator is woken from the one to the other; equal: never quiet. */
	quietFrom: Hour,
	quietTo: Hour,
	wakesPerDay: int({ min: 1, max: 24 }),
};
export const LANGUAGES = ["vi", "en"] as const;
/** Bots does no speech any more. Kept for the plugin Voice to copy, and for a Bots set back to a version with speech. */
const VOICE = { listen: bool(), speak: bool(), language: oneOf(...LANGUAGES) };
/**
 * `paused` pauses every bot there and below, as each bot's own `paused` does it alone. `retries`: how often a job that
 * failed or stopped by itself is tried again.
 */
const SETTINGS_V2 = {
	...SETTINGS_V1,
	looks: obj(LOOKS),
	retries: int({ min: 0, max: 1 }),
	voice: obj(VOICE),
};
export const SettingsV2 = obj(SETTINGS_V2);
export type SettingsV2 = Static<typeof SettingsV2>;
/** `quietJobs`: people are told of a job at work that had nothing new for a while. */
const SETTINGS_V3 = { ...SETTINGS_V2, quietJobs: bool() };
const SettingsV3 = obj(SETTINGS_V3);
/** `freeHand`: coordinators do ordinary work without asking; `gate/free` says what that is. */
export const Settings = obj({ ...SETTINGS_V3, freeHand: bool() });
export type Settings = Static<typeof Settings>;
const EDIT_V1 = {
	paused: opt(bool()),
	dream: opt(
		obj({
			on: opt(DREAM.on),
			everyHours: opt(DREAM.everyHours),
			model: opt(DREAM.model),
			maxTokens: opt(DREAM.maxTokens),
		}),
	),
	archive: opt(obj({ on: opt(ARCHIVE.on), idleHours: opt(ARCHIVE.idleHours) })),
};
const EDIT_V2 = {
	...EDIT_V1,
	looks: opt(
		obj({
			on: opt(LOOKS.on),
			everyMinutes: opt(LOOKS.everyMinutes),
			quietFrom: opt(LOOKS.quietFrom),
			quietTo: opt(LOOKS.quietTo),
			wakesPerDay: opt(LOOKS.wakesPerDay),
		}),
	),
	retries: opt(int({ min: 0, max: 1 })),
	voice: opt(obj({ listen: opt(VOICE.listen), speak: opt(VOICE.speak), language: opt(VOICE.language) })),
};
/** The fields to change; every other one stays as it is. */
const EDIT_V3 = { ...EDIT_V2, quietJobs: opt(bool()) };
export const SettingsEdit = obj({ ...EDIT_V3, freeHand: opt(bool()) });
export const FIRST_SETTINGS: Settings = {
	paused: false,
	dream: { on: false, everyHours: 24, model: null, maxTokens: 50_000 },
	archive: { on: false, idleHours: 72 },
	looks: { on: false, everyMinutes: 30, quietFrom: 22, quietTo: 7, wakesPerDay: 6 },
	retries: 1,
	voice: { listen: false, speak: false, language: "en" },
	quietJobs: true,
	freeHand: false,
};

const SettingsKindV1 = botsPlugin.thing("settings", {
	version: 1,
	override: true,
	make: { atLeast: admin, for: "people" },
	seed: { name: "Bots", input: {} },
	state: { settings: SettingsV1 },
	methods: { set: method(obj(EDIT_V1)) },
	ticks: {
		read: { label: messages.message("tickRead"), gives: ["settings"], atLeast: viewer },
		edit: { label: messages.message("tickEditSettings"), for: "people", gives: ["read", "set"], atLeast: admin },
	},
	input: obj({ settings: opt(SettingsV1) }),
});
const SettingsKindV2 = SettingsKindV1.evolve((e) => e.state("settings", SettingsV2).args("set", obj(EDIT_V2)), {
	input: obj({ settings: opt(SettingsV2) }),
});
const SettingsKindV3 = SettingsKindV2.evolve((e) => e.state("settings", SettingsV3).args("set", obj(EDIT_V3)), {
	input: obj({ settings: opt(SettingsV3) }),
});
export const SettingsKind = SettingsKindV3.evolve((e) => e.state("settings", Settings).args("set", SettingsEdit), {
	// Hiding, moving or removing one gives the place other settings, so that takes as much as an edit.
	placeAtLeast: admin,
	input: obj({ settings: opt(Settings) }),
});
