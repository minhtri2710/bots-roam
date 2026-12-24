// Three kinds. A bot lives in a project: who it is, the memory its sessions share, and the sessions with a standing role.
// A coordinator lives outside projects, and sessions take it on. The settings, seeded in Pi, hold the pause, Dream Mode
// and the archiving of idle sessions; a place that wants them different makes its own.
import {
	admin,
	arr,
	bool,
	EpochMs,
	editor,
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
import { messages } from "./messages.ts";
import { botsPlugin } from "./plugin.ts";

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

export const SHAPES = ["round", "blob", "squircle", "capsule", "triangle", "hexagon", "cloud", "droplet"] as const;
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
export const Look = obj({
	color: Color,
	shape: oneOf(...SHAPES),
	expression: oneOf(...EXPRESSIONS),
	motion: oneOf(...MOTIONS),
});
export type Look = Static<typeof Look>;

export const NAME_MAX = 120;
export const SOUL_MAX = 8_000;
const Name = str({ min: 1, max: NAME_MAX });
const PROFILE = { role: str({ max: NAME_MAX }), soul: str({ max: SOUL_MAX }), look: Look };
/** Who a bot is, besides its name, which is its thing's own (`ref.name`). `edited`: a person changed it since it was made. */
export const Profile = obj({ rev: Rev, edited: bool(), ...PROFILE });
export type Profile = Static<typeof Profile>;
export const ProfileEdit = obj({
	/** The profile's `rev` as the editor read it: refused when it changed since. */
	rev: Rev,
	name: opt(Name),
	role: opt(PROFILE.role),
	soul: opt(PROFILE.soul),
	look: opt(Look),
});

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
export const EntryDraft = obj(ENTRY);
export type EntryDraft = Static<typeof EntryDraft>;
/** `at`: when it was written or last confirmed. `by`: who wrote its text; confirming it doesn't change that. */
export const Entry = obj({ id: EntryId, rev: Rev, ...ENTRY, at: EpochMs, by: By });
export type Entry = Static<typeof Entry>;
export const Memory = obj({ rev: Rev, entries: arr(Entry) });
export type Memory = Static<typeof Memory>;

/**
 * One change, all or nothing. An entry is named with the `rev` it was read at: refused when it changed since. An update
 * dates its entry anew, also one that names no new field (a confirmation). `note`: what the change was for. `id`: the
 * change's own; an edit with the id of a change made already changes nothing, so a repeat after a restart is safe
 * while that change is kept.
 */
export const MemoryEdit = obj({
	id: opt(EntryId),
	add: opt(arr(EntryDraft, { max: 200 })),
	update: opt(
		arr(
			obj({
				id: EntryId,
				rev: Rev,
				section: opt(ENTRY.section),
				text: opt(ENTRY.text),
				confidence: opt(ENTRY.confidence),
			}),
			{ max: 1_000 },
		),
	),
	remove: opt(arr(obj({ id: EntryId, rev: Rev }), { max: 1_000 })),
	note: opt(str({ max: 1_000 })),
});
export type MemoryEdit = Static<typeof MemoryEdit>;
/** How many changes a memory keeps, to look at and undo, and how many characters they take stored; the newest always. */
export const CHANGES_KEPT = 50;
export const CHANGES_SIZE = 200_000;
/** A change made: the entries it took away (an updated one as it was) and those it put there. */
export const MemoryChange = obj({
	id: EntryId,
	at: EpochMs,
	by: By,
	note: str(),
	removed: arr(Entry),
	added: arr(Entry),
	undone: bool(),
});
export type MemoryChange = Static<typeof MemoryChange>;
/** `change`: the id to undo it by; null when nothing changed. */
export const MemoryAnswer = obj({ change: union([EntryId, nul()]), memory: Memory });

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

/** Dream Mode's runs on one bot: the one under way, and the last ones, the newest first. */
export const DREAMS_KEPT = 20;
export const DreamRun = obj({
	/** Also the id of the memory change it made (`undoMemory` takes it back), if it made one. */
	id: EntryId,
	at: EpochMs,
	/** Who asked for it: a person, or the plugin on its schedule. */
	by: By,
	sessions: arr(SessionId),
	tokens: int({ min: 0 }),
	/** Empty when it went well. */
	error: str(),
});
export type DreamRun = Static<typeof DreamRun>;
export const Dreams = obj({
	open: union([obj({ id: EntryId, startedAt: EpochMs, sessions: arr(SessionId) }), nul()]),
	runs: arr(DreamRun),
});
export type Dreams = Static<typeof Dreams>;

const SHARED_STATE = { profile: Profile, paused: bool(), memory: Memory, dreams: Dreams };
const SHARED_METHODS = {
	editProfile: method(ProfileEdit, Profile),
	pause: method(obj({ paused: bool() })),
	changeMemory: method(MemoryEdit, MemoryAnswer),
	/** The changes kept, the newest first: `CHANGES_KEPT` at most, fewer when they are large. */
	memoryChanges: method(obj({}), arr(MemoryChange)),
	/** Takes a change back: what it added goes, what it removed returns; entries changed since stay as they are. */
	undoMemory: method(obj({ change: EntryId }), MemoryAnswer),
	/** Starts a dream now, whether or not Dream Mode is on; refused while one is under way or the bot is paused. */
	dreamNow: method(),
};
const SHARED_READS = ["profile", "paused", "memory", "memoryChanges", "dreams"] as const;
const INPUT = obj({ role: opt(PROFILE.role), soul: opt(PROFILE.soul), look: opt(Look) });

/** One per project, made by the plugin for each project it sees; one a person deletes stays away until they make one. */
export const BotKind = botsPlugin.thing("bot", {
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
	input: INPUT,
});
export type BotId = IdOf<typeof BotKind>;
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
export const Inspected = obj({
	name: str(),
	bot: union([obj({ name: str(), role: str(), soul: str(), paused: bool(), memory: arr(Entry) }), nul()]),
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
export type Inspected = Static<typeof Inspected>;

/** Belongs to no project; the sessions below its place may take it on, each at most one. */
export const CoordinatorKind = botsPlugin.thing("coordinator", {
	version: 1,
	make: { atLeast: editor, for: "people" },
	state: { ...SHARED_STATE, sessions: arr(SessionId) },
	methods: {
		...SHARED_METHODS,
		takeOn: method(obj({ session: SessionId })),
		letGo: method(obj({ session: SessionId })),
		/** For the agents of a session that took it on. */
		overview: method(obj({}), Overview),
		inspect: method(obj({ project: WorkspaceId }), Inspected),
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
	input: INPUT,
});
export type CoordinatorId = IdOf<typeof CoordinatorKind>;
export const CoordinatorId = str<CoordinatorId>();

const DREAM = {
	on: bool(),
	everyHours: int({ min: 1, max: 720 }),
	/** Null: that of the session read first. A model works only when one of the bot's sessions runs on it. */
	model: union([ModelChoice, nul()]),
	/** The most tokens of conversation one run reads. */
	maxTokens: int({ min: 1_000, max: 1_000_000 }),
};
const ARCHIVE = { on: bool(), idleHours: int({ min: 1, max: 8_760 }) };
/** `paused` pauses every bot there and below, as each bot's own `paused` does it alone. */
export const Settings = obj({ paused: bool(), dream: obj(DREAM), archive: obj(ARCHIVE) });
export type Settings = Static<typeof Settings>;
/** The fields to change; every other one stays as it is. */
export const SettingsEdit = obj({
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
});
export const FIRST_SETTINGS: Settings = {
	paused: false,
	dream: { on: false, everyHours: 24, model: null, maxTokens: 50_000 },
	archive: { on: false, idleHours: 72 },
};

export const SettingsKind = botsPlugin.thing("settings", {
	version: 1,
	override: true,
	make: { atLeast: admin, for: "people" },
	seed: { name: "Bots", input: {} },
	state: { settings: Settings },
	methods: { set: method(SettingsEdit) },
	ticks: {
		read: { label: messages.message("tickRead"), gives: ["settings"], atLeast: viewer },
		edit: { label: messages.message("tickEditSettings"), for: "people", gives: ["read", "set"], atLeast: admin },
	},
	input: obj({ settings: opt(Settings) }),
});
