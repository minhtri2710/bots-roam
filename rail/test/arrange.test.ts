import assert from "node:assert/strict";
import { it } from "node:test";
import { addSection, editSection, groupOf, inOrder, PINNED, put, REST, removeSection, thingOf } from "../arrange.ts";
import { type ArrangedBot, type Arrangement, RailArrangement } from "../contract.ts";

const bot = (name: string) => ({ bot: name, project: `of ${name}` }) as unknown as ArrangedBot;
const none = RailArrangement.default;
const names = (bots: readonly ArrangedBot[]) => bots.map(thingOf).join("");
const LIST = [..."ABCDE"].map(bot);
const shown = (now: Arrangement) =>
	inOrder(
		LIST.filter((one) => groupOf(now, thingOf(one)) === REST),
		now,
		thingOf,
	);
const move = (now: Arrangement, name: string, side: "before" | "after", by: string) =>
	put(now, bot(name), REST, { by, side }, shown(now));

it("has a bot in one group at a time", () => {
	const work = addSection(none, "work", "Work");
	const pinned = put(work, bot("A"), PINNED);
	assert.deepEqual([groupOf(pinned, "A"), groupOf(pinned, "B")], [PINNED, REST]);
	const moved = put(pinned, bot("A"), "work");
	assert.deepEqual([names(moved.pinned), names(moved.sections[0]!.bots)], ["", "A"]);
	assert.deepEqual(put(moved, bot("A"), REST), work);
});

it("puts a bot before or after another, and at the end without one", () => {
	let now = none;
	for (const name of "ABC") now = put(now, bot(name), PINNED);
	assert.equal(names(put(now, bot("C"), PINNED, { by: "A", side: "before" }).pinned), "CAB");
	assert.equal(names(put(now, bot("A"), PINNED, { by: "B", side: "after" }).pinned), "BAC");
	assert.equal(names(put(now, bot("D"), PINNED, { by: "B", side: "before" }).pinned), "ADBC");
	assert.equal(names(put(now, bot("A"), PINNED, { by: "gone", side: "before" }).pinned), "BCA");
	assert.equal(names(put(now, bot("A"), PINNED, { by: "A", side: "after" }).pinned), "BCA");
});

it("orders the others as far as one was moved by hand, and leaves the rest by name", () => {
	const up = move(none, "D", "before", "B");
	assert.deepEqual([names(up.rest), names(shown(up))], ["AD", "ADBCE"]);
	const down = move(up, "A", "after", "C");
	assert.deepEqual([names(down.rest), names(shown(down))], ["DBCA", "DBCAE"]);
	assert.equal(names(inOrder([...LIST, bot("New")], down, thingOf)), "DBCAENew");
	const home = put(down, bot("B"), REST);
	assert.equal(names(shown(home)), "DCABE");
});

it("keeps the order of another list of the others", () => {
	const other = put(none, bot("Z"), REST, { by: "Y", side: "before" }, [bot("Y"), bot("Z")]);
	assert.equal(names(move(other, "B", "before", "A").rest), "BZ");
});

it("makes, renames, folds and removes a section, and loses no bot with it", () => {
	const made = put(addSection(none, "one", "New section"), bot("A"), "one");
	const named = editSection(made, "one", { name: "Work" });
	assert.deepEqual(named.sections, [{ id: "one", name: "Work", folded: false, bots: [bot("A")] }]);
	assert.equal(editSection(named, "one", { folded: true }).sections[0]!.folded, true);
	assert.deepEqual(removeSection(named, "one"), none);
	assert.equal(names(shown(removeSection(named, "one"))), "ABCDE");
});
