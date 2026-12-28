// The brief: one message a day from a coordinator to an owner, made by code from what is stored. What the settings page
// holds, what the server asks of a session's worker, and the entry in the conversation, which no model reads.
import {
	arr,
	bool,
	EpochMs,
	int,
	method,
	nul,
	obj,
	oneOf,
	opt,
	Server,
	Session,
	SessionId,
	type Static,
	str,
	union,
	WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { CoordinatorId, LANGUAGES, RequestIdSchema } from "../contract.ts";
import { botsPlugin } from "../plugin.ts";

export const Language = oneOf(...LANGUAGES);
export type Language = Static<typeof Language>;

/** Names and titles are others' words: shown as quoted text only. */
const Job = { title: str(), project: str() };
/** A change the looks held back. `more`: of branches and tags, how many aren't named. */
export const HeldLine = obj({
	project: str(),
	kind: oneOf("pull", "review", "changes", "run", "refs", "other"),
	number: int({ min: 0 }),
	title: str(),
	/** The branch a run failed on, who requested changes, or what became of a pull request. */
	about: str(),
	url: str(),
	more: int({ min: 0 }),
});
export type HeldLine = Static<typeof HeldLine>;

const Count = int({ min: 0 });
/** Stored in conversations, which are never migrated: only optional fields may join. */
export const Brief = obj({
	at: EpochMs,
	zone: str(),
	language: Language,
	needs: arr(
		obj({
			/** Empty title and project: a session with a calendar's mark asks, so it says only that something waits. */
			...Job,
			state: oneOf("request", "waiting", "failed", "stopped", "reported"),
			place: WorkspaceId,
			session: union([SessionId, nul()]),
			request: union([RequestIdSchema, nul()]),
		}),
	),
	done: arr(obj(Job)),
	/** `stopping`: it was stopped or dropped, but not all of it has ended yet. */
	working: arr(obj({ ...Job, stopping: opt(bool()) })),
	held: arr(HeldLine),
	/** While "Stop all work" holds: when it was pressed, and the jobs of this coordinator that it stopped. */
	stopped: opt(
		obj({
			at: EpochMs,
			jobs: arr(obj({ ...Job, place: WorkspaceId, session: union([SessionId, nul()]), stopping: opt(bool()) })),
			more: Count,
		}),
	),
	/** How many of each aren't listed. */
	more: obj({ needs: Count, done: Count, working: Count, held: Count }),
});
export type Brief = Static<typeof Brief>;
export const BriefEntry = botsPlugin.entry<Brief>("brief");

export const WHYS = ["", "paused", "not-owner", "no-session", "not-alone"] as const;
export const Minute = int({ min: 0, max: 1_439 });
export const BriefRow = obj({
	coordinator: CoordinatorId,
	name: str(),
	on: bool(),
	minute: Minute,
	/** Empty, and `language` null, until somebody first turned it on. */
	zone: str(),
	language: union([Language, nul()]),
	next: union([EpochMs, nul()]),
	last: union([EpochMs, nul()]),
	/** Why it doesn't come while it is on; empty when it does. */
	why: oneOf(...WHYS),
	/** Why the last try failed; empty when it went well. */
	broken: str(),
});
export type BriefRow = Static<typeof BriefRow>;

export const BriefEdit = obj({
	coordinator: CoordinatorId,
	on: opt(bool()),
	minute: opt(Minute),
	zone: opt(str({ min: 1, max: 100 })),
	language: opt(Language),
});

/** The briefs of the coordinators at `workspace` and below, for owners alone. */
export const Briefs = botsPlugin.remote("briefs", {
	version: 1,
	params: { workspace: WorkspaceId },
	hostAddress: () => Server(),
	admission: obj({}),
	state: { rows: arr(BriefRow) },
	methods: {
		set: method(BriefEdit),
		/** What it would say now; null when that is nothing. Sends nothing, and the next one says it all the same. */
		show: method(
			obj({ coordinator: CoordinatorId, zone: str({ min: 1, max: 100 }), language: Language }),
			union([Brief, nul()]),
		),
	},
});

/** `id`: a brief with the same one is written once. */
const Id = str({ min: 1, max: 200 });
export const BriefWork = botsPlugin.remote("brief-work", {
	version: 1,
	params: { session: SessionId },
	hostAddress: ({ session }) => Session({ session }),
	admission: obj({}),
	methods: {
		give: method(obj({ id: Id, brief: Brief })),
		has: method(obj({ id: Id }), bool()),
	},
});
