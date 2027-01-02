// One answer to ask_person allows the update it names: no second card. On versions before updates/ the card comes.
import assert from "node:assert/strict";
import { after, before, it } from "node:test";
import {
	asked,
	asks,
	boss,
	cardOr,
	close,
	commit,
	go,
	installed,
	merge,
	open,
	respond,
	runs,
	updates,
	YES,
} from "./world.node.ts";

before(open);
after(close);

it("runs the update a person agreed to on the question, without a second card", async () => {
	const plugin = await installed();
	const tested = await commit(plugin, { "more.txt": "new" });
	const session = await boss(asks(plugin, tested), "Asked.", updates(plugin), "Done.");
	await go(session);
	const question = await asked(session);
	// The merge comes before the coordinator hears of the answer, and is a commit nobody knew when it asked.
	const merged = merge(plugin, tested);
	assert.notEqual(merged, tested);
	await respond(question, { choice: YES });
	assert.equal(await cardOr(session), null, "no second card");
	assert.equal(await runs(plugin), merged);
});
