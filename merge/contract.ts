// Merging without CI: where a repository has none, Bots runs its whole suite and has a new reviewer read the change, both on
// the very commit, and merges it itself. People switch it on, repository by repository. No agent holds `Merging`.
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
	WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { BotId, JobId } from "../contract.ts";
import { botsPlugin } from "../plugin.ts";

export const COMMAND_MAX = 2_000;
export const RepoName = str({ min: 3, max: 140 });
const Pull = int({ min: 1 });

/** What a person set for one repository of a bot's project. */
export const Rule = obj({
	repo: RepoName,
	on: bool(),
	/** Runs the whole suite in a clean checkout, with what it needs first, such as npm ci. */
	command: str({ max: COMMAND_MAX }),
	/** Rises with each change: evidence counts only under the rule it was gathered under. */
	rev: int({ min: 1 }),
	by: PersonId,
	name: str(),
	at: EpochMs,
});
export type Rule = Static<typeof Rule>;

export const WHYS = [
	...["", "off", "paused", "job", "branch", "pull", "ci", "deploys", "guarded", "behind", "moved", "other", "tried"],
	...["suite", "review", "github", "restarted", "unknown", "stopped", "different"],
] as const;
export const Why = oneOf(...WHYS);
export type Why = Static<typeof Why>;

export const Suite = obj({
	/** `unclear`: nobody can say how it ended. Only `passed` counts. */
	state: oneOf("waiting", "running", "passed", "failed", "cancelled", "timeout", "unclear"),
	exitCode: union([int(), nul()]),
	/** As the output says it; null: it doesn't, in a way known here. */
	tests: union([int({ min: 0 }), nul()]),
	startedAt: union([EpochMs, nul()]),
	endedAt: union([EpochMs, nul()]),
});
export type Suite = Static<typeof Suite>;

export const Review = obj({
	state: oneOf("none", "running", "passed", "blocked", "unclear"),
	text: str(),
	endedAt: union([EpochMs, nul()]),
});
export type Review = Static<typeof Review>;

/** What a run is about. */
export const ASKED = {
	bot: BotId,
	project: WorkspaceId,
	job: JobId,
	session: SessionId,
	repo: RepoName,
	pull: Pull,
	branch: str(),
	sha: str(),
	tree: str(),
	/** The main branch and its commit at the start. */
	main: str(),
	base: str(),
	command: str(),
	/** Where the server works on it, so that a later start can clear it away. */
	folder: str(),
};
export const RunState = oneOf("testing", "reviewing", "merging", "merged", "refused", "unclear");
/** One try to merge one commit. It is a record for people: nothing is merged on the strength of what is stored. */
export const MergeRun = obj({
	id: str(),
	...ASKED,
	at: EpochMs,
	endedAt: union([EpochMs, nul()]),
	state: RunState,
	why: Why,
	detail: str(),
	suite: Suite,
	review: Review,
	/** The merge commit; empty: none is known. */
	merged: str(),
});
export type MergeRun = Static<typeof MergeRun>;
export const isGoing = ({ state }: Pick<MergeRun, "state">): boolean =>
	state === "testing" || state === "reviewing" || state === "merging";

export const MergingSeen = obj({ mayEdit: bool(), rules: arr(Rule), runs: arr(MergeRun) });
export type MergingSeen = Static<typeof MergingSeen>;

/** For people alone: no agent holds it, so none switches it on or changes the command. */
export const Merging = botsPlugin.remote("merging", {
	version: 1,
	params: { bot: BotId, project: WorkspaceId },
	hostAddress: () => Server(),
	admission: obj({}),
	/** Null for who can't read the bot. */
	state: { seen: union([MergingSeen, nul()]) },
	methods: {
		/** `rev`: the one the person saw, 0 for a repository that isn't there yet. Off ends at once what runs for it. */
		set: method(obj({ repo: RepoName, on: bool(), command: str({ max: COMMAND_MAX }), rev: int({ min: 0 }) })),
		remove: method(obj({ repo: RepoName })),
		/** Tries the commit of a run that ended once more. The run stays. */
		again: method(obj({ run: str() })),
		log: method(obj({ run: str() }), obj({ text: str(), cut: bool() })),
	},
});

/** What a job's agent hears: words for it, and whether it is over. */
export const Landing = obj({
	state: RunState,
	sha: str(),
	say: str(),
});
export type Landing = Static<typeof Landing>;

/** For a session's own worker: the job's session is told by it, never by what is said. */
export const JobMerge = botsPlugin.remote("job-merge", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	admission: obj({}),
	methods: { ask: method(obj({ repo: RepoName, pull: Pull }), Landing) },
});

export const ReviewTurn = obj({
	text: str(),
	/** `args`: as JSON. */
	calls: arr(obj({ id: str(), name: str(), args: str() })),
	error: str(),
});
export type ReviewTurn = Static<typeof ReviewTurn>;
export const ReviewSay = union([
	obj({ kind: lit("begin"), system: str(), prompt: str() }),
	obj({ kind: lit("results"), results: arr(obj({ id: str(), name: str(), text: str() })) }),
]);
export type ReviewSay = Static<typeof ReviewSay>;

/** What the server asks of a session's worker, which alone has models and may stand in the heavy lane. */
export const MergeWork = botsPlugin.remote("merge-work", {
	version: 1,
	params: { session: SessionId },
	hostAddress: ({ session }) => Session({ session }),
	admission: obj({}),
	methods: {
		/** One turn of review `id`, whose conversation is the reviewer's own: it holds nothing of the session's. */
		turn: method(obj({ id: str(), conversation: ConversationKey, say: ReviewSay }), ReviewTurn),
		forget: method(obj({ id: str() })),
		/**
		 * The seat `seat` in the heavy lane, taken at the first call and let go a minute after the last. `none`: there is no lane.
		 * `go`: it is its turn, until it is let go.
		 */
		seat: method(obj({ seat: str(), machine: str(), command: str() }), oneOf("wait", "go", "stopped", "none")),
		leave: method(obj({ seat: str() })),
	},
});
