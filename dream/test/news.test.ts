// What Dream Mode reads and when: each word once, also of a session that Bots is about to archive, and no model for a few lines.
import assert from "node:assert/strict";
import { after, before, it } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { AboutStore } from "../../about/store.ts";
import { FIRST_SETTINGS } from "../../contract.ts";
import { inLine } from "../hold.ts";
import { HOUR, newWorld } from "./world.node.ts";

let w: Awaited<ReturnType<typeof newWorld>>;
before(async () => {
	w = await newWorld();
});
after(() => w?.close());

const on = (more: Partial<typeof FIRST_SETTINGS.dream> = {}) =>
	w.setSettings({
		dream: { ...FIRST_SETTINGS.dream, on: true, ...more },
		archive: { on: true, idleHours: 1 },
	});
const off = () => w.setSettings({ dream: FIRST_SETTINGS.dream, archive: FIRST_SETTINGS.archive });
/** More than the least that is worth a run. */
const LONG = "word ".repeat(1_300);
const times = (prompts: readonly string[], word: string) => prompts.join("\n").split(word).length - 1;

it("reads an idle session once before Bots archives it", async () => {
	const app = await w.newProject();
	const idle = await w.newSession(app, "Idle");
	await w.say(idle, `IDLE-WORD ${LONG}`);
	await w.say(await w.newSession(app, "Newest"), "Hi.");
	await on();
	await w.sweep(Date.now() + 2 * HOUR);
	const prompts = await w.dreams(app);
	await w.sweep(Date.now() + 2 * HOUR);
	assert.equal(await w.isArchived(idle), true, "once it was read");
	prompts.push(...(await w.dreams(app)));
	await off();
	assert.equal(times(prompts, "IDLE-WORD"), 1);
});

it("reads the session of a job closed before the dream once, and Bots archives it then", async () => {
	const app = await w.newProject();
	const session = await w.newSession(app, "Job");
	await w.say(session, `JOB-WORD ${LONG}`);
	await on();
	const look = await w.acceptJob(app, session);
	await look();
	const prompts = await w.dreams(app);
	await look();
	assert.equal(await w.isArchived(session), true, "once it was read");
	prompts.push(...(await w.dreams(app)));
	await off();
	assert.equal(times(prompts, "JOB-WORD"), 1);
});

it("keeps the session of an accepted job that a person went on with while Bots waited to archive it", async () => {
	const app = await w.newProject();
	const session = await w.newSession(app, "Job");
	await w.say(session, LONG);
	await on();
	const look = await w.acceptJob(app, session);
	await look();
	await w.write(session, "One more thing.");
	await w.dreams(app);
	await look();
	await w.dreams(app);
	await look();
	await off();
	assert.equal(await w.isArchived(session), false);
});

it("archives a closed job's session at once where no bot is to read it", async () => {
	const app = await w.newProject();
	const session = await w.newSession(app, "Job");
	await w.say(session, LONG);
	await (await w.acceptJob(app, session))();
	assert.equal(await w.isArchived(session), true);
});

it("waits with the archiving no longer than five days at the usual interval, and then says so", async () => {
	const app = await w.newProject();
	const session = await w.newSession(app, "Job");
	await w.say(session, LONG);
	await on();
	const look = await w.acceptJob(app, session);
	await look();
	const now = Date.now;
	try {
		Date.now = () => now() + 119 * HOUR;
		await look();
		assert.equal(await w.isArchived(session), false);
		Date.now = () => now() + 121 * HOUR;
		await look();
	} finally {
		Date.now = now;
	}
	await off();
	assert.equal(await w.isArchived(session), true);
	assert.deepEqual(
		(await w.notesOf(app)).map(({ unread }) => unread),
		[1],
	);
});

it("keeps three runs' worth of a very long session and says what it left out, and reads other sessions beside it", async () => {
	const app = await w.newProject();
	const long = await w.newSession(app, "Long");
	const words = Array.from({ length: 12 }, (_none, n) => `LONG-${n}-WORD`);
	for (const word of words) await w.say(long, `${word} ${"x ".repeat(450)}`);
	await w.say(await w.newSession(app, "Small"), "SMALL-WORD");
	await on({ maxTokens: 1_000 });
	const first = await w.dreams(app);
	assert.equal(times(first, "SMALL-WORD"), 1);
	const [note] = await w.notesOf(app);
	assert.deepEqual([note!.id, note!.later, note!.cut], [(await w.lastRun(app))!.id, 1, 1]);
	for (let run = 0; run < 6; run++) first.push(...(await w.dreams(app)));
	await off();
	const read = words.map((word) => times(first, word));
	assert.equal(read[0], 0, "the oldest is left out");
	assert.equal(read.at(-1), 1, "the newest is read");
	assert.deepEqual(read, read.toSorted(), "and all between once, without a gap");
	assert.ok(first.length <= 4, "the long one is done within a few runs");
});

it("reads on in the next run where the budget ended, each message once and in order", async () => {
	const app = await w.newProject();
	const long = await w.newSession(app, "Long");
	const words = Array.from({ length: 6 }, (_none, n) => `PART-${n}-WORD`);
	for (const word of words) await w.say(long, `${word} ${"x ".repeat(450)}`);
	await on({ maxTokens: 1_000 });
	const prompts: string[] = [];
	for (let run = 0; run < 5; run++) prompts.push(...(await w.dreams(app)));
	await off();
	assert.deepEqual(
		words.map((word) => times(prompts, word)),
		words.map(() => 1),
	);
	const said = prompts.join("\n");
	assert.deepEqual(
		words.toSorted((a, b) => said.indexOf(a) - said.indexOf(b)),
		words,
	);
});

it("keeps the answer it paid for when Bots would archive a session it read while the model is at work", async () => {
	const app = await w.newProject();
	const idle = await w.newSession(app, "Idle");
	await w.say(idle, `IDLE-WORD ${LONG}`);
	await w.say(await w.newSession(app, "Newest"), "Hi.");
	await on();
	const prompts = await w.dreams(app, () => w.sweep(Date.now() + 2 * HOUR));
	const run = await w.lastRun(app);
	assert.deepEqual([prompts.length, run!.error], [1, ""]);
	assert.equal(await w.isArchived(idle), false);
	await w.sweep(Date.now() + 2 * HOUR);
	assert.equal(await w.isArchived(idle), true);
	await off();
});

it("archives no session that a person writes in while Bots is about to archive it", async () => {
	const app = await w.newProject();
	const idle = await w.newSession(app, "Idle");
	await w.say(idle, "Hi.");
	await w.say(await w.newSession(app, "Newest"), "Hi.");
	await on();
	await w.dreams(app);
	let goOn = () => {};
	const held = inLine(
		() =>
			new Promise<void>((done) => {
				goOn = done;
			}),
	);
	const sweep = w.sweep(Date.now() + 2 * HOUR);
	// Long enough for the sweep to reach the line.
	await sleep(1_500);
	await w.write(idle, "LATE-WORD");
	goOn();
	await Promise.all([held, sweep]);
	assert.equal(await w.isArchived(idle), false);
	const prompts = await w.dreams(app);
	await off();
	assert.equal(times(prompts, "LATE-WORD"), 1);
});

it("reads a long message whole, or leaves it to the next run, where the sessions' shares are smaller", async () => {
	const app = await w.newProject();
	const ends: string[] = [];
	for (let n = 0; n < 4; n++) {
		ends.push(`END-${n}-WORD`);
		await w.say(await w.newSession(app, `Long ${n}`), `${"ằ".repeat(3_000)} ${ends[n]}`);
	}
	// 15,000 bytes: room for one message of 9,000, where a share is 3,750.
	await on({ maxTokens: 5_000 });
	const prompts: string[] = [];
	for (let run = 0; run < 5; run++) prompts.push(...(await w.dreams(app)));
	const notes = await w.notesOf(app);
	await off();
	assert.deepEqual(
		ends.map((end) => times(prompts, end)),
		[1, 1, 1, 1],
	);
	// The first one's answer waits too.
	assert.deepEqual([notes.at(-1)!.later, notes.some(({ cut }) => cut > 0)], [4, false]);
});

it("gives the session that is idle longest its room first", async () => {
	const app = await w.newProject();
	const oldest = await w.newSession(app, "Oldest");
	await w.say(oldest, `OLDEST-WORD ${"ằ".repeat(3_000)}`);
	for (let n = 0; n < 3; n++) await w.say(await w.newSession(app, `Newer ${n}`), "ằ".repeat(3_000));
	await on({ maxTokens: 5_000 });
	const prompts = await w.dreams(app);
	await off();
	assert.equal(times(prompts, "OLDEST-WORD"), 1);
});

it("begins no run by itself for a few lines, until they have waited three days", async () => {
	const app = await w.newProject();
	const session = await w.newSession(app, "Short");
	await w.say(session, "A few words.");
	await on();
	assert.equal(await w.isDueAt(app, Date.now() + HOUR), false, "too little to ask a model");
	assert.equal(await w.isDueAt(app, Date.now() + 73 * HOUR), true, "but not for ever");
	assert.equal((await w.dreams(app)).length, 1);
	await w.say(session, LONG);
	assert.equal(await w.isDueAt(app, Date.now() + HOUR), false, "the interval still counts");
	assert.equal(await w.isDueAt(app, Date.now() + 25 * HOUR), true, "enough to read");
	assert.equal((await w.dreams(app)).length, 1);
	await off();
});

for (const [what, away] of [
	["made Private", (_app, session) => w.setPrivate(session)],
	["archived by a person", (app, session) => w.archive(app, session)],
	["moved away", async (app, session) => w.move(app, session, await w.newProject())],
	[
		"told what is known about a person",
		(_app, session) => w.asServer(async (ctx) => (await ctx.get(AboutStore, {})).tell({ session }, ctx)),
	],
] as [
	string,
	(
		app: Awaited<ReturnType<typeof w.newProject>>,
		session: Awaited<ReturnType<typeof w.newSession>>,
	) => Promise<unknown>,
][]) {
	it(`never reads a session ${what}, also where Bots was waiting to archive it`, async () => {
		const app = await w.newProject();
		const session = await w.newSession(app, "Away");
		await w.say(session, `AWAY-WORD ${LONG}`);
		await w.say(await w.newSession(app, "Newest"), "Hi.");
		await on();
		await w.sweep(Date.now() + 2 * HOUR);
		await away(app, session);
		await w.sweep(Date.now() + 2 * HOUR);
		const prompts = await w.dreams(app);
		await off();
		assert.equal(times(prompts, "AWAY-WORD"), 0);
	});
	it(`drops the answer when a session it read was ${what} while the model was at work`, async () => {
		const app = await w.newProject();
		const session = await w.newSession(app, "Away");
		await w.say(session, `AWAY-WORD ${LONG}`);
		await w.say(session, LONG);
		await on({ maxTokens: 3_000 });
		const answer = JSON.stringify({ add: [{ section: "facts", text: "Never.", confidence: "high" }] });
		const prompts = await w.dreams(app, () => away(app, session), answer);
		await off();
		assert.equal(prompts.length, 1);
		assert.match((await w.lastRun(app))!.error, /its answer was dropped/);
		assert.deepEqual(
			(await w.notesOf(app)).filter(({ later, cut }) => later + cut > 0),
			[],
			"and it says of nothing that it was left out",
		);
	});
}
