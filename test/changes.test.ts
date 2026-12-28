// What a job's row says of a review that Pi can read only in part, or not compare with anything.
import assert from "node:assert/strict";
import { it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { readChanges } from "../view/changes.ts";

const AT = { machine: "m", folder: "/own" } as never;
const FILE = { path: "a.txt", status: "modified", additions: 1, deletions: 0, binary: false };
const review = (stack: object) =>
	({
		stack: async () => ({
			kind: "repository",
			stack: {
				root: "/own",
				branch: "job-fix",
				base: null,
				revisions: [{ revision: "b" }, { revision: "a" }],
				...stack,
			},
		}),
		files: async () => ({ files: [FILE], folders: [], cut: false }),
	}) as never;
const BASE = { name: "main", revision: "0" };

it("says that the lines are only a part when Pi lists only the newest commits", async () => {
	const read = (cut: boolean) => readChanges(review({ base: BASE, cut }), { at: AT, project: null }, context);
	assert.deepEqual(await read(true), { kind: "read", branch: "job-fix", files: [FILE], folders: [], cut: true });
	assert.deepEqual(await read(false), { kind: "read", branch: "job-fix", files: [FILE], folders: [], cut: false });
});

it("shows no whole history as a job's changes when there is no branch to compare with", async () => {
	assert.deepEqual(await readChanges(review({ cut: false }), { at: AT, project: null }, context), { kind: "no-base" });
});
