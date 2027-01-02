// What was said where a model may not be used never goes to that model, whichever session it runs in.
import assert from "node:assert/strict";
import { after, afterEach, before, it } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { person, testModelProvider } from "@earendil-works/pi-roam/v1/testing";
import { FIRST_SETTINGS } from "../../contract.ts";
import { HOUR, newWorld } from "./world.node.ts";

const NOTHING = JSON.stringify({ add: [], note: "Nothing." });
let w: Awaited<ReturnType<typeof newWorld>>;
before(async () => {
	w = await newWorld(undefined, NOTHING);
});
after(() => w?.close());
afterEach(() => w.setSettings({ dream: FIRST_SETTINGS.dream, archive: FIRST_SETTINGS.archive }));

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
		// The one in the closed project is idle longest then, and would lend its model if it could still use it.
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

it("sends nothing where the project is closed to the model while the session that calls it starts", async () => {
	const { shut, chief } = await across();
	await w.setSettings({ dream: { ...FIRST_SETTINGS.dream, on: true, model: w.model } });
	const prompts = await w.dreamsOf(chief, { starting: () => w.offer(shut, false) });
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

it("says once what is closed to the model, so that it pushes no other dream out", async () => {
	const { shut, second, chief } = await across();
	await w.setSettings({ dream: { ...FIRST_SETTINGS.dream, on: true, model: w.model } });
	await w.offer(shut, false);
	await w.dreamsOf(chief);
	assert.equal(await w.isDueOf(chief, Date.now() + 100 * HOUR), false, "the last dream said so");
	await w.offer(shut, true);
	assert.equal(await w.isDueOf(chief, Date.now() + 100 * HOUR), true, "it may be read again");
	await w.dreamsOf(chief);
	assert.deepEqual((await w.kept(chief))!.runs[0]!.sessions, [second]);
});

it("asks the model it looked at, also where the session that lends it is set to another right then", async () => {
	const { shut, first, chief } = await across();
	const args = { workspace: w.pi, by: w.owner, name: "Other", script: ["From the other model."] };
	const other = await testModelProvider(w.server(), args, context);
	await w.setSettings({ dream: { ...FIRST_SETTINGS.dream, on: true, model: null } });
	await w.offer(shut, false, other);
	const sending = async () => {
		await w.setModel(first, other);
		await sleep(1_000);
	};
	const prompts = await w.dreamsOf(chief, { sending });
	assert.equal(has(prompts, "SHUT-WORD"), true);
	// The other one's answer is no JSON.
	assert.equal((await w.kept(chief))!.runs[0]!.error, "");
});

it("gives each session its turn where no model may be used in all their projects", async () => {
	const { open, shut, first, second, chief } = await across();
	const args = { workspace: w.pi, by: w.owner, name: "Other", script: ["Unused."] };
	const other = await testModelProvider(w.server(), args, context);
	await w.setModel(second, other);
	await w.offer(open, false, other);
	await w.offer(shut, false);
	await w.setSettings({ dream: { ...FIRST_SETTINGS.dream, on: true, model: null } });
	const read: string[] = [];
	for (let round = 0; round < 4; round++) {
		// The first one always speaks first, and would be idle longest in every round.
		await w.say(first, "OPEN-AGAIN");
		await w.say(second, "SHUT-AGAIN");
		const prompts = await w.dreamsOf(chief);
		read.push(`${has(prompts, "OPEN-")} ${has(prompts, "SHUT-")}`);
	}
	assert.deepEqual(read, ["true false", "false true", "true false", "false true"]);
	await w.say(second, `SHUT-MORE ${LONG}`);
	assert.equal(await w.isDueOf(chief, Date.now() + 30 * HOUR), true, "also for news that another model is to get");
	assert.equal(has(await w.dreamsOf(chief), "SHUT-"), false, "it is the other one's turn");

	const late = await w.newSession(open, "Late");
	await w.say(late, LONG);
	await w.takeOn(chief, late);
	assert.equal(
		has(await w.dreamsOf(chief), "SHUT-MORE"),
		true,
		"a new session waits behind the one that waited before",
	);
});

it("counts it as the lender's turn where it can't be read", async () => {
	const app = await w.newProject();
	const first = await w.newSession(app, "First");
	await w.say(first, LONG);
	await w.setSettings({ dream: { ...FIRST_SETTINGS.dream, on: true, model: null } });
	const thing = await w.thingOf(app);
	// What was measured once is kept, so only the run finds that it can't be read.
	await w.isDueOf(thing, Date.now());
	await assert.rejects(w.dreamsOf(thing, { unreadable: first }), /can't be read/);
	assert.deepEqual((await w.kept(thing))!.open!.sessions, [first]);
	await w.dreamsOf(thing);
});

it("goes on with another project's model after a dream that failed, and then with another session's", async () => {
	const { open, shut, first, second: third, chief } = await across();
	const args = { workspace: w.pi, by: w.owner, name: "Other", script: ["Unused."] };
	const other = await testModelProvider(w.server(), args, context);
	await w.setModel(third, other);
	await w.offer(open, false, other);
	await w.offer(shut, false);
	const second = await w.newSession(open, "Beside the first");
	await w.say(second, LONG);
	await w.takeOn(chief, second);
	await w.setSettings({ dream: { ...FIRST_SETTINGS.dream, on: true, model: null } });
	const lent: unknown[] = [];
	for (let run = 0; run < 4; run++) {
		await w.dreamsOf(chief, { text: "No JSON.", starting: async (session) => lent.push(session) });
		assert.match((await w.kept(chief))!.runs[0]!.error, /not the JSON/);
	}
	assert.deepEqual(lent, [first, third, second, third]);
});

it("leaves out a session of which nobody can tell what it may use, and reads the others", async () => {
	const { first, second, chief } = await across();
	await w.setSettings({ dream: { ...FIRST_SETTINGS.dream, on: true, model: w.model } });
	assert.equal(await w.isDueOf(chief, Date.now(), second), true);
	const prompts = await w.dreamsOf(chief, { untold: second });
	assert.deepEqual([has(prompts, "OPEN-WORD"), has(prompts, "SHUT-WORD")], [true, false]);
	assert.deepEqual((await w.kept(chief))!.runs[0]!.sessions, [first]);
});

it("keeps Bots from archiving what the model may not get for five days and no longer, and then says so", async () => {
	const { shut, first, second, chief } = await across();
	// Bots never archives the newest of a bot.
	await w.say(await w.newSession(shut, "Newest"), "Hi.");
	await w.say(first, "OPEN-NEWEST");
	const archive = { on: true, idleHours: 1 };
	await w.setSettings({ dream: { ...FIRST_SETTINGS.dream, on: true, model: w.model }, archive });
	await w.offer(shut, false);
	await w.sweep(Date.now() + 2 * HOUR);
	await w.dreamsOf(chief);
	const now = Date.now;
	try {
		Date.now = () => now() + 119 * HOUR;
		await w.sweep(Date.now());
		assert.equal(await w.isArchived(second), false);
		Date.now = () => now() + 121 * HOUR;
		await w.sweep(Date.now());
	} finally {
		Date.now = now;
	}
	assert.equal(await w.isArchived(second), true);
	assert.deepEqual(
		(await w.notesOfThing(chief)).map(({ unread, shut: closed }) => [unread, closed]),
		[
			[1, 0],
			[0, 1],
		],
	);
});
