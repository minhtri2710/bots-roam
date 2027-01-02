// What a bot's words and its face are chosen by.
import assert from "node:assert/strict";
import { it } from "node:test";
import type { EpochMs } from "@earendil-works/pi-roam/v1";
import { type Job, type Look, MOTIONS } from "../../contract.ts";
import { jobKey } from "../../notices/contract.ts";
import { faceOf, isBroken, type Lines, MOODS, newlyDone, stateOf } from "../state.ts";

const ALL: Lines<string> = {
	...{ needs: "Needs you", failed: "Failed", paused: "Paused" },
	...{ working: "Working", done: "Just done", idle: "Keeper of the shop" },
};
const LOOK: Look = { color: "#e44f67", shape: "cloud", expression: "curious", motion: "calm" };
const job = (fields: Partial<Job>) => ({ id: "a", state: "failed", changedAt: 5, closed: null, ...fields }) as Job;

it("takes the first that is true for the words and the face alike, however many are", () => {
	const seen: unknown[] = [];
	let lines = ALL;
	for (const mood of MOODS) {
		const state = stateOf(lines);
		seen.push([state.mood, state.line, faceOf(LOOK, state.mood).expression]);
		lines = { ...lines, [mood]: undefined };
	}
	assert.deepEqual(seen, [
		["needs", "Needs you", "surprised"],
		["failed", "Failed", "sad"],
		["paused", "Paused", "sleepy"],
		["working", "Working", "focused"],
		["done", "Just done", "happy"],
		["idle", "Keeper of the shop", "curious"],
	]);
	assert.deepEqual(stateOf({}), { mood: "idle", line: undefined, all: [] });
	assert.deepEqual(stateOf(ALL).all, Object.values(ALL).slice(0, -1), "the line of one at rest is for rest alone");
});

it("changes nothing of the look but its expression, and not the look that was given", () => {
	for (const motion of MOTIONS) {
		const look = Object.freeze({ ...LOOK, motion });
		for (const mood of MOODS) {
			const { expression, ...rest } = faceOf(look, mood);
			assert.deepEqual({ ...rest, expression: look.expression }, look);
			assert.equal(expression === look.expression, mood === "idle");
		}
	}
});

it("counts a job as broken while it is failed, open and not looked at, and anew when it fails again", () => {
	const none = new Set<string>();
	assert.ok(isBroken(job({}), none));
	for (const state of ["asked", "opening", "running", "waiting", "reported", "stopped", "closed"] as const)
		assert.ok(!isBroken(job({ state }), none), state);
	const seen = new Set([jobKey(job({}))]);
	assert.ok(!isBroken(job({}), seen));
	assert.ok(isBroken(job({ changedAt: 6 as EpochMs }), seen), "failed again");
	assert.ok(isBroken(job({ id: "b" }), seen), "another one");
});

it("calls a job newly done once, and only one it knew while it was open", () => {
	const accepted = { outcome: "accepted", by: { kind: "plugin" }, note: "" } as const;
	const done = (id: string) => job({ id, state: "closed", closed: accepted });
	const known = new Set<string>();
	const ids = (open: Job[], closed: Job[]) => newlyDone(known, open, closed, 10).map(({ id }) => id);
	assert.deepEqual(ids([job({ state: "running" })], [done("old")]), [], "done before the page was there");
	assert.deepEqual(ids([], []), [], "between two lists");
	// The list of what is open may still have it.
	assert.deepEqual(ids([job({ state: "reported" })], [done("a"), done("old")]), ["a"]);
	assert.deepEqual(ids([], [done("a"), done("old")]), []);
	ids([job({ id: "b", state: "reported" })], []);
	const dropped = job({ id: "b", state: "closed", closed: { ...accepted, outcome: "dropped" } });
	assert.deepEqual(ids([], [dropped]), [], "dropped isn't done");
	newlyDone(known, [job({ id: "c", state: "running" })], [], 10);
	assert.deepEqual(newlyDone(known, [], [done("c")], 3_600_000), [], "done while the page was asleep");
});
