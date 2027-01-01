// What counts as new in a job's session, and what its agents are said to do, from live states as Pi keeps them.
import assert from "node:assert/strict";
import { it } from "node:test";
import { pulseOf } from "../pulse.ts";

type Live = Parameters<typeof pulseOf>[0][number];
const live = (more: object): Live => ({ run: { taskId: 7, inputs: [], turns: 1 }, ...more }) as unknown as Live;
const call = (more: object) => ({ callId: "c1", name: "bash", status: "running", ...more });
const lane = (details: object) => call({ name: "beowulf__lane__tools__run", details });
const markOf = (...all: Live[]) => pulseOf(all)!.mark;
const doingOf = (...all: Live[]) => pulseOf(all)!.doing;

it("says nothing of a session where nobody works", () => {
	assert.equal(pulseOf([{} as Live, { runFailure: { reason: "aborted" } } as unknown as Live]), null);
});

it("has another mark once an answer, a call, its output or a subagent goes on, and the same one while nothing does", () => {
	const before = live({ tools: [call({ output: "a" })] });
	const same = markOf(before);
	assert.equal(markOf(live({ tools: [call({ output: "a" })] })), same);
	const later: Live[][] = [
		[live({ tools: [call({ output: "ab" })] })],
		// The output kept is as long as before: the line before it was dropped.
		[live({ tools: [call({ output: "a", droppedBytes: 2 })] })],
		[live({ tools: [call({ status: "done" })] })],
		[live({ tools: [call({ output: "a" })], nestedTools: [call({ callId: "c1/1", parentCallId: "c1" })] })],
		[live({ generation: { attempt: 1, message: { content: [{ type: "thinking", thinking: "Hm" }] } } })],
		[before, live({ generation: { attempt: 1 } })],
	];
	for (const [i, all] of later.entries()) assert.notEqual(markOf(...all), same, `case ${i}`);
});

it("takes no failed model request that is tried again for something new", () => {
	const retry = (attempt: number) =>
		live({ generation: { attempt, retry: { from: attempt, at: 9, error: "overloaded" } } });
	assert.equal(markOf(retry(1)), markOf(retry(4)));
	assert.deepEqual(doingOf(retry(1)), { kind: "model" });
});

it("names the innermost tool, and the heavy lane only while the command waits there and nothing else runs", () => {
	const script = call({ name: "codemode" });
	const inside = (more: object) => ({ ...call(more), callId: "c1/1", parentCallId: "c1" });
	assert.deepEqual(doingOf(live({ tools: [script], nestedTools: [inside({})] })), { kind: "tool", name: "bash" });
	const waits = { ...lane({ ahead: 2 }), callId: "c1/1", parentCallId: "c1" };
	assert.deepEqual(doingOf(live({ tools: [script], nestedTools: [waits] })), { kind: "lane", ahead: 2 });
	assert.deepEqual(doingOf(live({ tools: [waits] }), live({ tools: [call({})] })), { kind: "tool", name: "bash" });
	for (const details of [{ ahead: 0 }, { ahead: 0, running: true }, { ahead: "2" }, {}])
		assert.deepEqual(doingOf(live({ tools: [lane(details)] })), { kind: "tool", name: "beowulf__lane__tools__run" });
});
