// What a look makes of what git and gh said, pure: each thing seen with a fingerprint, and what is new since the last look.
import { arr, bool, EpochMs, nul, obj, type Static, str, union } from "@earendil-works/pi-roam/v1";
import { line } from "../src/words.ts";

/** Something to tell. `worth`: a wake; the rest waits for the day's summary. `url`: its matter; empty for branches. */
export const Change = obj({ item: str(), worth: bool(), text: str(), url: str() });
export type Change = Static<typeof Change>;
/** `at`: when its fingerprint last changed. */
const Item = obj({ item: str(), print: str(), url: str(), at: EpochMs });
/** What one source says: git, or one repository on GitHub. A source not seen before only teaches what is there. */
export const Part = obj({ part: str(), items: arr(Item), held: arr(Change) });
export type Part = Static<typeof Part>;
/** `says`: what to tell when this print is new; null when it isn't worth a word. */
const Seen = obj({ item: str(), print: str(), url: str(), says: union([obj({ worth: bool(), text: str() }), nul()]) });
export type Seen = Static<typeof Seen>;
export const PartSeen = obj({ part: str(), seen: arr(Seen) });
export type PartSeen = Static<typeof PartSeen>;

const HELD_MAX = 100;
const TITLE_MAX = 120;
export const REFS_MAX = 3_000;
/** The last ones made, of runs and of pull requests in any state. */
export const LIST_MAX = 100;

/** Of runs and pull requests only the newest are listed: when one goes, an old one comes in that isn't news. */
const numbered = (item: string) => /^(run|pull):(\d+)$/.exec(item);
/** Whether an item is older than every one of its kind in the list. */
function olderThan(list: readonly { item: string }[]): (item: string) => boolean {
	const oldest = new Map<string, number>();
	for (const { item } of list) {
		const [, kind, number] = numbered(item) ?? [];
		if (kind !== undefined) oldest.set(kind, Math.min(oldest.get(kind) ?? Number.POSITIVE_INFINITY, Number(number)));
	}
	return (item) => {
		const [, kind = "", number] = numbered(item) ?? [];
		return Number(number) < (oldest.get(kind) ?? 0);
	};
}

/**
 * `before` brought to what is `seen` now. A change that is gone or overtaken before it was told isn't told any more; one
 * that newer runs or pull requests pushed out of the list still is. `held` has what is worth a wake first, and of each the
 * newest first: the oldest go above the limit.
 */
export function partAfter(before: Part | undefined, { part, seen }: PartSeen, now: EpochMs, muted: boolean): Part {
	const known = new Map(before?.items.map((one) => [one.item, one]));
	const isBelow = olderThan(before?.items ?? []);
	const isPushedOut = olderThan(seen);
	const held = new Map(before?.held.map((one) => [one.item, one]));
	for (const item of held.keys()) if (!isPushedOut(item) && !seen.some((one) => one.item === item)) held.delete(item);
	const fresh = new Map<string, Change>();
	const items = seen.map(({ item, print, url, says }) => {
		const was = known.get(item);
		if (was?.print === print) return was;
		const isOld = was === undefined && isBelow(item) && !held.has(item);
		held.delete(item);
		if (before !== undefined && !muted && !isOld && says !== null) fresh.set(item, { item, url, ...says });
		return { item, print, url, at: now };
	});
	const kept = [...fresh.values(), ...held.values()];
	const first = [...kept.filter(({ worth }) => worth), ...kept.filter(({ worth }) => !worth)];
	return { part, items, held: first.slice(0, HELD_MAX) };
}

/** Of `git for-each-ref --format="%(objectname) %(refname)"`. */
export function refsSeen(text: string): Seen[] {
	const refs = text.split("\n").filter((row) => row !== "" && !/^\S+ refs\/remotes\/[^/]+\/HEAD$/.test(row));
	if (refs.length > REFS_MAX) throw new Error(`git: more than ${REFS_MAX} branches and tags`);
	return refs.map((row) => {
		const space = row.indexOf(" ");
		const item = row.slice(space + 1);
		const text = title(item.replace(/^refs\/(heads|remotes|tags)\//, ""));
		return { item, print: row.slice(0, space), url: "", says: { worth: false, text } };
	});
}

/** Somebody else's words, on one line, short, and unable to end the quotes they are put in. */
export const title = (text: unknown): string => {
	const all = line(String(text ?? "")).replaceAll('"', "'");
	return all.length > TITLE_MAX ? `${all.slice(0, TITLE_MAX)}…` : all;
};

type Json = Record<string, unknown>;
export function rowsIn(text: string, what: string): Json[] {
	let value: unknown;
	try {
		value = JSON.parse(text);
	} catch {}
	if (!Array.isArray(value)) throw new Error(`${what}: an answer that can't be read`);
	return value as Json[];
}
/** A number from GitHub, which goes into an address. */
function numberOf(value: unknown): number {
	if (!Number.isSafeInteger(value) || (value as number) < 0) throw new Error("gh: an answer that can't be read");
	return value as number;
}

const FAILED = ["failure", "timed_out", "startup_failure"];
const PULL = { OPEN: "opened", MERGED: "merged", CLOSED: "closed" } as const;

/** What GitHub said of `repo`: its last pull requests, the person's own open ones, those that ask for their review, and runs. */
export function githubSeen(
	repo: string,
	said: { branch: string; pulls: Json[]; own: Json[]; reviews: Json[]; runs: Json[] },
): Seen[] {
	const web = `https://github.com/${repo}`;
	const pull = (row: Json) => {
		const number = numberOf(row.number);
		return { number, url: `${web}/pull/${number}`, name: `Pull request #${number} "${title(row.title)}"` };
	};
	const seen: Seen[] = [];
	for (const row of said.pulls) {
		const { number, url, name } = pull(row);
		const state = PULL[row.state as keyof typeof PULL] ?? "changed";
		seen.push({ item: `pull:${number}`, print: state, url, says: { worth: false, text: `${name} was ${state}` } });
	}
	for (const row of said.reviews) {
		const { number, url, name } = pull(row);
		const text = `${name} asks for your person's review`;
		seen.push({ item: `review:${number}`, print: "asked", url, says: { worth: true, text } });
	}
	const heads = new Map<string, string>();
	for (const row of said.own) {
		const { number, url, name } = pull(row);
		heads.set(String(row.headRefOid), `your person's pull request #${number}`);
		for (const review of (row.reviews ?? []) as Json[]) {
			if (review.state !== "CHANGES_REQUESTED") continue;
			const by = title((review.author as Json | null)?.login ?? "somebody");
			const says = { worth: true, text: `${name}, your person's own: "${by}" requested changes` };
			// By the review: requested once more, it is another one.
			seen.push({ item: `changes:${number}:${String(review.id)}`, print: String(review.submittedAt), url, says });
		}
	}
	for (const row of said.runs) {
		const id = numberOf(row.databaseId);
		const failed = FAILED.includes(String(row.conclusion));
		// The branch of a pull request from a fork may have the default branch's name.
		const isMain = row.headBranch === said.branch && !String(row.event).startsWith("pull_request");
		const own = heads.get(String(row.headSha));
		const where = isMain || own === undefined ? `the branch "${title(row.headBranch)}"` : own;
		const text = `Run "${title(row.workflowName)}: ${title(row.displayTitle)}" failed on ${where}`;
		seen.push({
			item: `run:${id}`,
			print: `${numberOf(row.attempt)}:${String(row.conclusion || row.status)}`,
			url: `${web}/actions/runs/${id}`,
			says: failed ? { worth: isMain || own !== undefined, text } : null,
		});
	}
	return seen;
}
