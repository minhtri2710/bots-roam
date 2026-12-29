// The last day of a memory's entry, with a set clock and zone: when it ends, how it is stored, and that all that finds an entry
// by its id still does when the day changes.
import assert from "node:assert/strict";
import { it } from "node:test";
import type { EpochMs } from "@earendil-works/pi-roam/v1";
import { type By, ENTRY_MAX, type Entry, MEMORY_MAX, type MemoryEdit } from "../contract.ts";
import { changeMemory, forgetText, type Kept, MemoryError, NO_MEMORY, undoMemory } from "../src/memory.ts";
import { memoryText } from "../src/prompt.ts";
import { dayIn, inForce, isDay, isEnded, keptOf, storedKept, told } from "../src/until.ts";

const at = Date.parse("2026-12-20T12:00:00Z") as EpochMs;
const zone = "Asia/Ho_Chi_Minh";
const ANN: By = { kind: "person", person: "ann" as never };
const AGENT: By = { kind: "agent", session: "s" as never };
let ids = 0;
/** As the server does it: from what is stored, and stored again. */
const edit = (kept: Kept, what: MemoryEdit, by: By = ANN): Kept & { change: string } => {
	const change = `c${++ids}`;
	const made = changeMemory(keptOf(storedKept(kept)), what, { change, by, at, zone, newId: () => `e${++ids}` });
	return { ...keptOf(storedKept(made.kept)), change };
};
const undo = (kept: Kept, change: string) =>
	keptOf(storedKept(undoMemory(keptOf(storedKept(kept)), change, { at, zone })));
const fact = (text: string, until?: string) =>
	({ section: "facts", text, confidence: "high", ...(until !== undefined && { until }) }) as const;
const only = ({ id, rev }: Entry) => ({ id, rev });
const seen = ({ memory }: Kept) => memory.entries.map(({ text, until }) => [text, until]);
const storedIds = (kept: Kept) => storedKept(kept).memory.entries.map(({ id }) => id);

it("counts to the end of its last day in the zone given, also where the clocks change", () => {
	const until = "2026-12-31";
	const last = Date.parse("2026-12-31T23:59:59.999+07:00");
	assert.equal(isEnded({ until }, last, zone), false);
	assert.equal(isEnded({ until }, last + 1, zone), true);
	assert.equal(isEnded({ until }, last + 1, "UTC"), false, "there it is still that day");
	assert.equal(isEnded({}, last + 1, zone), false);
	// A day of 25 hours in Berlin.
	const autumn = Date.parse("2026-10-25T23:59:59.999+01:00");
	assert.equal(isEnded({ until: "2026-10-25" }, autumn, "Europe/Berlin"), false);
	assert.equal(isEnded({ until: "2026-10-25" }, autumn + 1, "Europe/Berlin"), true);
	assert.equal(dayIn(Date.parse("2026-03-05T00:00:00Z"), "UTC"), "2026-03-05");
});

it("stores the day in the entry's id, and leaves all else as an older Bots knows it", () => {
	const kept = edit(NO_MEMORY, { add: [fact("Stays."), fact("The shop is closed.", "2026-12-31")] });
	const [stays, closed] = kept.memory.entries;
	assert.deepEqual(storedIds(kept), [stays!.id, `${closed!.id}@2026-12-31`]);
	assert.ok(!JSON.stringify(storedKept(kept)).includes('"until"'), "no field that is not known there");
	assert.deepEqual([closed!.until, stays!.until], ["2026-12-31", undefined]);
	assert.deepEqual([told(kept.memory).zone === undefined, "zone" in told(NO_MEMORY.memory)], [false, false]);
});

it("takes a day there is not for none: the entry stays in force under its whole id", () => {
	for (const day of ["2026-02-30", "2026-13-01", "2026-00-10", "2026-1-1", "tomorrow", "", "2026-12-31x"]) {
		assert.equal(isDay(day), false, day);
		const [entry] = edit(NO_MEMORY, { add: [fact("Stays.")] }).memory.entries;
		const stored = { memory: { rev: 1, entries: [{ ...entry!, id: `abc@${day}` }] }, changes: [] };
		const kept = keptOf(stored);
		assert.deepEqual([kept.memory.entries[0]!.id, kept.memory.entries[0]!.until], [`abc@${day}`, undefined]);
		assert.equal(inForce(kept.memory, Date.parse("2099-01-01")).length, 1, day);
		assert.deepEqual(storedKept(kept), stored, "and is stored as it was");
	}
	assert.equal(isDay("2028-02-29"), true);
	assert.throws(() => edit(NO_MEMORY, { add: [fact("No.", "2026-02-30")] }), /is no day/);
});

it("changes and takes away the day of one entry, never making a second, and undoes each", () => {
	const none = edit(NO_MEMORY, { add: [fact("Closed.")] });
	const set = edit(none, { update: [{ ...only(none.memory.entries[0]!), until: "2026-12-31" }] });
	const moved = edit(set, { update: [{ ...only(set.memory.entries[0]!), until: "2027-01-05" }] });
	const reworded = edit(moved, { update: [{ ...only(moved.memory.entries[0]!), text: "Shut." }] });
	const gone = edit(reworded, { update: [{ ...only(reworded.memory.entries[0]!), until: null }] });
	assert.deepEqual([none, set, moved, reworded, gone].map(seen), [
		[["Closed.", undefined]],
		[["Closed.", "2026-12-31"]],
		[["Closed.", "2027-01-05"]],
		[["Shut.", "2027-01-05"]],
		[["Shut.", undefined]],
	]);
	assert.equal(new Set([none, set, moved, reworded, gone].map(({ memory }) => memory.entries[0]!.id)).size, 1);
	// Each from where it left the entry: what an undo brings back counts as changed since, so an older change leaves it alone.
	const back = [gone, reworded, moved, set].map((kept) => seen(undo(kept, kept.change)));
	assert.deepEqual(back, [
		[["Shut.", "2027-01-05"]],
		[["Closed.", "2027-01-05"]],
		[["Closed.", "2026-12-31"]],
		[["Closed.", undefined]],
	]);
	const removed = edit(set, { remove: [only(set.memory.entries[0]!)] });
	assert.deepEqual(seen(undo(removed, removed.change)), [["Closed.", "2026-12-31"]], "an undo brings the day back");
	assert.deepEqual(seen(undo(moved, set.change)), [["Closed.", "2027-01-05"]], "what changed since stays, once");
});

it("refuses the second of two crossing edits, also where the first changed the day alone", () => {
	const start = edit(NO_MEMORY, { add: [fact("Closed.", "2026-12-31")] });
	const read = only(start.memory.entries[0]!);
	const first = edit(start, { update: [{ ...read, until: "2027-01-05" }] });
	for (const second of [
		{ update: [{ ...read, text: "Open." }] },
		{ update: [{ ...read, until: null }] },
		{ remove: [read] },
	])
		assert.throws(() => edit(first, second), /changed since you read it/);
	assert.deepEqual(seen(first), [["Closed.", "2027-01-05"]]);
});

it("forgets a text for good whatever day it had", () => {
	const start = edit(NO_MEMORY, { add: [fact("Ann is away.", "2026-12-31")] });
	const moved = edit(start, { update: [{ ...only(start.memory.entries[0]!), until: "2027-01-05" }] });
	const entry = moved.memory.entries[0]!;
	const at = { change: moved.change, entry: entry.id, side: "removed" } as const;
	assert.throws(() => forgetText(moved, at), /still in the memory/, "also where the entry has ended");
	const removed = edit(moved, { remove: [only(entry)] });
	const forgotten = storedKept(forgetText(removed, at));
	assert.ok(!JSON.stringify(forgotten).includes("Ann is away."));
	assert.deepEqual(seen(undo(keptOf(forgotten), removed.change)), []);
});

it("gives an agent what is in force with its last day, and nothing of what has ended", () => {
	const kept = edit(NO_MEMORY, { add: [fact("Stays."), fact("Closed.", "2026-12-31")] });
	const memory = { ...kept.memory, zone };
	const last = Date.parse("2026-12-31T23:59:59.999+07:00");
	assert.match(memoryText(memory, last), /high \| until 2026-12-31\] Closed\./);
	assert.doesNotMatch(memoryText(memory, last + 1), /Closed/);
	assert.match(memoryText(memory, last + 1), /Stays\./);
	const alone = { ...memory, entries: memory.entries.slice(1) };
	assert.equal(memoryText(alone, last + 1), "(empty)");
});

it("lets an agent write no day that is over, and a person any", () => {
	assert.throws(() => edit(NO_MEMORY, { add: [fact("Late.", "2026-12-19")] }, AGENT), /is over, today is 2026-12-20/);
	assert.deepEqual(seen(edit(NO_MEMORY, { add: [fact("Today.", "2026-12-20")] }, AGENT)), [["Today.", "2026-12-20"]]);
	const ended = edit(NO_MEMORY, { add: [fact("Late.", "2026-12-19")] });
	assert.deepEqual(seen(ended), [["Late.", "2026-12-19"]]);
	const same = edit(
		ended,
		{ update: [{ ...only(ended.memory.entries[0]!), text: "Later.", until: "2026-12-19" }] },
		AGENT,
	);
	assert.deepEqual(seen(same), [["Later.", "2026-12-19"]], "the day it has already is no new one");
});

it("names what has ended as the first to remove when the memory is full", () => {
	const long = "x".repeat(ENTRY_MAX);
	const full = Array.from({ length: MEMORY_MAX / ENTRY_MAX }, (_, n) => fact(long, n < 2 ? "2026-12-01" : undefined));
	const kept = edit(NO_MEMORY, { add: full });
	const why = (act: () => unknown) => {
		try {
			act();
		} catch (error) {
			assert.ok(error instanceof MemoryError);
			return [error.message, error.words.params] as const;
		}
		return assert.fail("not refused");
	};
	const [text, args] = why(() => edit(kept, { add: [fact("One more.")] }));
	assert.match(text, /2 of its entries ended and still count/);
	assert.deepEqual(args, [MEMORY_MAX, 2]);
	const cleared = edit(kept, { remove: kept.memory.entries.map(only) });
	const [undoText] = why(() => undo(edit(cleared, { add: [fact("New.")] }), cleared.change));
	assert.match(undoText, /then undo\. 2 of its entries ended/);
	const none = edit(NO_MEMORY, { add: full.map(({ until: _, ...one }) => one) });
	assert.doesNotMatch(why(() => edit(none, { add: [fact("One more.")] }))[0], /ended/);
});

it("keeps the first of two versions of one entry that an older Bots left side by side", () => {
	const start = edit(NO_MEMORY, { add: [fact("Closed."), fact("Other.")] });
	const [closed, other] = storedKept(start).memory.entries;
	const changed = { ...closed!, id: `${closed!.id}@2026-12-31`, rev: 3, text: "Shut." };
	// Its undo gives what it brings back the newest revision, and puts it last.
	const both = { ...storedKept(start), memory: { rev: 4, entries: [changed, other!, { ...closed!, rev: 4 }] } };
	assert.deepEqual(seen(keptOf(both)), [
		["Shut.", "2026-12-31"],
		["Other.", undefined],
	]);
	assert.ok(JSON.stringify(keptOf(both).changes).includes("Closed."), "the other's text is under Changes");
});
