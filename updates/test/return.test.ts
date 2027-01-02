// Back to the version before updates/ and here again, on one server's data, with a question that is open and one that was
// answered. Needs git and the whole history.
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
	goTo,
	installed,
	merge,
	open,
	respond,
	runs,
	UPDATE,
	updates,
	world,
	YES,
} from "./world.node.ts";

const BEFORE = "6a6c70f0f0fe2c5ded856e3372b44aa334977497";
before(open);
after(close);

it("lets the version before open the data, which asks as always, and keeps the yes for the way back", async () => {
	const plugin = await installed();
	const tested = await commit(plugin, { "more.txt": "new" });
	const other = await installed();
	const waits = await boss(asks(other, await commit(other, { "more.txt": "new" })), "Asked.");
	await go(waits);
	const openOne = await asked(waits);
	const session = await boss(
		asks(plugin, tested),
		"Asked.",
		"Heard.",
		updates(plugin),
		"Done.",
		updates(plugin),
		"Again.",
	);
	await go(session);
	const question = await asked(session);
	const merged = merge(plugin, tested);
	await respond(question, { choice: YES });
	assert.equal(await cardOr(session, "Heard."), null);

	await goTo(BEFORE);
	await go(session);
	assert.equal(await cardOr(session), UPDATE);
	assert.equal(await cardOr(session), null);
	assert.equal(await runs(plugin), plugin.first);

	await goTo();
	assert.equal(await asked(waits), openOne, "the open question is there");
	await go(session);
	assert.equal(await cardOr(session, "Again."), null);
	assert.equal(await runs(plugin), merged);
	assert.deepEqual(world.t.errors, []);
});
