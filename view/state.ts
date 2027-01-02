// What a bot is doing, as its words and its face say it. Both come from `stateOf` alone, so they can't differ.
import type { Job, Look } from "../contract.ts";
import { jobKey } from "../notices/contract.ts";

/** The first that is true counts. `done`: a job of it was done just now, before the reader's eyes. */
export const MOODS = ["needs", "failed", "paused", "working", "done", "idle"] as const;
export type Mood = (typeof MOODS)[number];
/** What is said of each that is true; `idle`: of a bot of which nothing else is. */
export type Lines<Line> = { readonly [M in Mood]?: Line | undefined };

/** `all`: what is said of everything that is true, in the same order, without `idle`. */
export function stateOf<Line>(lines: Lines<Line>) {
	const mood = MOODS.find((one) => lines[one] !== undefined) ?? "idle";
	const all = MOODS.flatMap((one) => (one === "idle" ? [] : (lines[one] ?? [])) as Line | []);
	return { mood, line: lines[mood], all: all as Line[] };
}

const FACES = { needs: "surprised", failed: "sad", paused: "sleepy", working: "focused", done: "happy" } as const;
/** The look to draw, never to store: `idle` has the expression that was picked. */
export const faceOf = (look: Look, mood: Mood): Look => (mood === "idle" ? look : { ...look, expression: FACES[mood] });

/**
 * Whether a job counts as broken: it failed, isn't closed or sent back since, and its reader hasn't looked at it. After
 * that it waits for them like any other that ended. `seen`: the `jobKey` of each they looked at.
 */
export const isBroken = (job: Job, seen: ReadonlySet<string>): boolean =>
	job.state === "failed" && !seen.has(jobKey(job));

export const isDone = (job: Job): boolean => job.closed?.outcome === "accepted";

/** Longer ago a job wasn't done just now: the page was asleep or offline meanwhile. The clocks may differ a little. */
const JUST_MS = 5 * 60_000;

/** Those of `closed` that were done since the last call; `known` keeps the open ones in between. */
export function newlyDone(
	known: Set<string>,
	open: readonly Job[],
	closed: readonly Job[],
	now: number,
): readonly Job[] {
	const fresh = closed
		.filter(({ id }) => known.delete(id))
		.filter((job) => isDone(job) && job.changedAt > now - JUST_MS);
	const over = new Set(closed.map(({ id }) => id));
	// The two lists come apart: one that is closed may still stand among the open ones.
	for (const { id } of open) if (!over.has(id)) known.add(id);
	return fresh;
}
