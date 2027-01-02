// What was said where a model may not be used never goes to that model, whichever session it runs in.
import assert from "node:assert/strict";
import { after, afterEach, before, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { person } from "@earendil-works/pi-roam/v1/testing";
import { FIRST_SETTINGS } from "../../contract.ts";
import { HOUR, newWorld } from "./world.node.ts";

let w: Awaited<ReturnType<typeof newWorld>>;
before(async () => {
	w = await newWorld();
});
after(() => w?.close());
afterEach(() => w.setSettings({ dream: FIRST_SETTINGS.dream }));

const LONG = "word ".repeat(1_300);
const has = (prompts: readonly string[], word: string) => prompts.join("\n").includes(word);

let made = 0;
/** A coordinator of all of Pi with a session in each of two projects; the one in the second spoke last. */
async function across() {
	const [open, shut] = [await w.newProject(), await w.newProject()];
	// With a second person there, nothing known about one of them reaches these sessions.
	await person(w.server(), { name: `Vic ${++made}`, in: [open, shut], role: "viewer" }, context);
	const [first, second] = [await w.newSession(open, "First"), await w.newSession(shut, "Second")];
	await w.say(first, `OPEN-WORD ${LONG}`);
	await w.say(second, `SHUT-WORD ${LONG}`);
	const chief = await w.coordinatorOf([first, second]);
	return { open, shut, first, second, chief };
}

for (const picked of [true, false])
	it(`sends a coordinator's ${picked ? "picked model" : "default model"} nothing from a project that may not use it`, async () => {
		const { shut, first, second, chief } = await across();
		// Without a pick the session that spoke last lends its model.
		if (!picked) await w.say(first, "OPEN-NEWEST");
		await w.setSettings({ dream: { ...FIRST_SETTINGS.dream, on: true, model: picked ? w.model : null } });
		await w.offer(shut, false);
		const prompts = await w.dreamsOf(chief);
		assert.equal(has(prompts, "OPEN-WORD"), true);
		assert.equal(has(prompts, "SHUT-WORD"), false);
		const run = (await w.kept(chief))!.runs[0]!;
		assert.deepEqual([run.error, run.sessions], ["", [first]]);
		assert.equal((await w.notesOfThing(chief))[0]!.shut, 1, "the run says so");

		await w.offer(shut, true);
		const next = await w.dreamsOf(chief);
		assert.equal(has(next, "SHUT-WORD"), true, "read once it may be");
		assert.deepEqual((await w.kept(chief))!.runs[0]!.sessions, [second]);
	});

it("sends nothing where the project is closed to the model in the last moment", async () => {
	const { shut, chief } = await across();
	await w.setSettings({ dream: { ...FIRST_SETTINGS.dream, on: true, model: w.model } });
	const prompts = await w.dreamsOf(chief, { beforeAsking: () => w.offer(shut, false) });
	assert.deepEqual(prompts, []);
	assert.match((await w.kept(chief))!.runs[0]!.error, /the model was not asked/);
});

it("asks no model where every project is closed to it, and says why", async () => {
	const { open, shut, chief } = await across();
	await w.setSettings({ dream: { ...FIRST_SETTINGS.dream, on: true, model: w.model } });
	await w.offer(open, false);
	await w.offer(shut, false);
	assert.equal(await w.isDueOf(chief, Date.now()), true);
	assert.deepEqual(await w.dreamsOf(chief), []);
	const run = (await w.kept(chief))!.runs[0]!;
	assert.match(run.error, /may not use faux-1/);
	assert.deepEqual([run.tokens, run.sessions], [0, []]);
});

it("begins no run by itself for a few lines beside much that the model may not get", async () => {
	const { shut, first, chief } = await across();
	await w.setSettings({ dream: { ...FIRST_SETTINGS.dream, on: true, model: w.model } });
	await w.offer(shut, false);
	await w.dreamsOf(chief);
	await w.say(first, "A few words.");
	assert.equal(await w.isDueOf(chief, Date.now() + 30 * HOUR), false);
	assert.equal(await w.isDueOf(chief, Date.now() + 73 * HOUR), true, "once they waited three days");
});
