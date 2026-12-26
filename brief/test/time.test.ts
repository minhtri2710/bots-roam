// The day and time of a brief, over changes of the clocks, sleep and travel.
import assert from "node:assert/strict";
import { it } from "node:test";
import { dayAt, dueAt, dueDay, isZone, nextAt } from "../time.ts";

const at = (text: string) => Date.parse(text);
const iso = (ms: number) => new Date(ms).toISOString();
const EIGHT = 8 * 60;

it("is due once a day from the time picked, and not again that day", () => {
	const when = { minute: EIGHT, zone: "Asia/Ho_Chi_Minh", day: "2026-05-01" };
	assert.equal(dueDay(when, at("2026-05-02T00:59:59Z")), null);
	assert.equal(dueDay(when, at("2026-05-02T01:00:00Z")), "2026-05-02");
	assert.equal(dueDay({ ...when, day: "2026-05-02" }, at("2026-05-02T16:59:00Z")), null);
	assert.equal(iso(nextAt({ ...when, day: "2026-05-02" }, at("2026-05-02T02:00:00Z"))), "2026-05-03T01:00:00.000Z");
});

it("comes late on the same day after a sleep, and only today's after days of it", () => {
	const when = { minute: EIGHT, zone: "Asia/Ho_Chi_Minh", day: "2026-05-01" };
	assert.equal(dueDay(when, at("2026-05-02T15:00:00Z")), "2026-05-02");
	assert.equal(dueDay(when, at("2026-05-06T15:00:00Z")), "2026-05-06");
	// Awake past midnight, before the time: the missed one is gone.
	assert.equal(dueDay(when, at("2026-05-02T18:00:00Z")), null);
});

it("keeps the clock's time over daylight saving, with one brief for a skipped and for a repeated hour", () => {
	const zone = "Europe/Berlin";
	assert.equal(iso(dueAt("2026-03-28", EIGHT, zone)), "2026-03-28T07:00:00.000Z");
	assert.equal(iso(dueAt("2026-03-29", EIGHT, zone)), "2026-03-29T06:00:00.000Z");
	const early = { minute: 150, zone, day: "2026-03-28" };
	assert.equal(iso(dueAt("2026-03-29", 150, zone)), "2026-03-29T01:30:00.000Z");
	assert.equal(dayAt(at("2026-03-29T01:30:00Z"), zone), "2026-03-29");
	assert.equal(dueDay(early, at("2026-03-29T01:30:00Z")), "2026-03-29");
	const twice = { minute: 150, zone, day: "2026-10-24" };
	assert.equal(dueDay(twice, at("2026-10-25T00:30:00Z")), "2026-10-25");
	assert.equal(dueDay({ ...twice, day: "2026-10-25" }, at("2026-10-25T01:30:00Z")), null);
});

it("gives no second one for a day that a journey west brings back", () => {
	const when = { minute: EIGHT, zone: "America/Los_Angeles", day: "2026-05-02" };
	assert.equal(dueDay(when, at("2026-05-02T20:00:00Z")), null);
	assert.equal(dueDay(when, at("2026-05-03T15:00:00Z")), "2026-05-03");
});

it("knows a time zone from any other text", () => {
	assert.deepEqual([isZone("Asia/Ho_Chi_Minh"), isZone("Nowhere/Else"), isZone("")], [true, false, false]);
});
