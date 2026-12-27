// What a coordinator is told of its job, where who stopped it and why say different things.
import assert from "node:assert/strict";
import { it } from "node:test";
import type { JobRow } from "../store.ts";
import { newsText } from "../text.ts";

const JOB = {
	...{ id: "j1", title: "Fix the cart", projectName: "Shop", detail: "", report: null, closed: null },
	...{ retries: 0, left: "", stoppedBy: "p1" },
} as unknown as JobRow;

it("says of a job that a stop kept from being opened that it wasn't opened, not that it was stopped", () => {
	const paused = newsText({ ...JOB, state: "failed", why: "paused" });
	assert.match(paused, /wasn't opened: the bot or the coordinator is paused/);
	assert.doesNotMatch(paused, /A person stopped it/);
	assert.match(newsText({ ...JOB, state: "stopped", why: "run-stopped" }), /A person stopped it\./);
});
