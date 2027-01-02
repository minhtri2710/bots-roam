// Dream Mode and the archiving on a real server with real session workers and the test model, through stops and restarts.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdir, readdir, readFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { after, before, it } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	type FolderPath,
	idOf,
	type PiRoamPrincipal,
	type SessionId,
	sessionOf,
	type ThingId,
	ThingsList,
	until,
	uuidv7,
	Workspace,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { makeThing, makeWorkspace, OneThing, Things } from "@earendil-works/pi-roam/v1/server";
import { AgentConversation, AgentKind, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { SshHost } from "@earendil-works/pi-roam/v1/ssh";
import {
	callAnswer,
	ids,
	owner as machineOwner,
	type PagePerson,
	person,
	TEST_MODEL_PROVIDER,
	type TestServer,
	testModelProvider,
	testServer,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import type { ConversationView } from "@earendil-works/pi-roam/v1/web";
import { AboutStore } from "../../about/store.ts";
import { note } from "../../calendar/mark.ts";
import { CalendarStore } from "../../calendar/store.ts";
import {
	type BotId,
	BotKind,
	CoordinatorKind,
	DREAMS_KEPT,
	type DreamRun,
	FIRST_SETTINGS,
	PERSONAL,
	type Settings,
	SettingsKind,
} from "../../contract.ts";
import { openTo } from "../../src/place.ts";
import { StopAll } from "../../stopall/contract.ts";
import { takenNames } from "../../test/taken.ts";
import { archiveIdle } from "../archive.ts";
import { DreamWork } from "../contract.ts";
import { dream, startDue } from "../dream.ts";
import { AllSessions, agentOf, botsNow, rowNow, rowsOf } from "../places.ts";
import { dreamSessionOn } from "../session.ts";
import { DreamStore } from "../store.ts";

type Call = Ctx<PiRoamPrincipal>;
const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const HOUR = 3_600_000;
const FACT = { section: "facts", text: "The tests need a database.", confidence: "high" } as const;
/** Enough news for a run of the schedule. */
const LONG = `Remember the database. ${"Again. ".repeat(900)}`;
const ANSWER = JSON.stringify({ add: [FACT], note: "Learned about the tests." });
const ROLE = { name: "Reviewer", icon: "shield", color: "#6366f1", instruction: "Ask it.", prompt: "" } as const;

let t: TestServer;
let owner: PagePerson;
let pi: WorkspaceId;
let provider: Awaited<ReturnType<typeof testModelProvider>>;
let made = 0;
/** Holds a plugin that takes the name the dreams' extension once had: every test here runs beside it. */
let taken: string;

const asServer = <A>(act: (ctx: Call) => Promise<A>): Promise<A> => t.host.root(act, context);
const asOwner = async <A>(act: (ctx: Call) => Promise<A>): Promise<A> =>
	(await t.client(owner, context)).root(act, context);
const by = () => ({ kind: "person", person: owner.person }) as const;

before(async () => {
	taken = await takenNames("beowulf.bots.dreams");
	t = await testServer({ plugins: [taken, ROOT, TEST_MODEL_PROVIDER] }, context);
	owner = await machineOwner(t, context);
	pi = await asServer(async (ctx) => (await ctx.get(Things, {})).pi({}, ctx));
	provider = await testModelProvider(t, { workspace: pi, by: owner, script: [ANSWER] }, context);
});
after(async () => {
	await t?.close(context);
	await rm(taken, { recursive: true, force: true });
});

async function newProject(): Promise<WorkspaceId> {
	const name = `App ${++made}`;
	const folder = join(t.home, `app-${made}`);
	await mkdir(folder);
	return asServer(async (ctx) => {
		const machine = await until((await ctx.get(OneThing, { kind: ThisDevice.name })).thing, (id) => id !== "", ctx);
		const input = { machine, folder: folder as FolderPath } as never;
		return (await makeWorkspace(await ctx.get(Things, {}), Project, { workspace: pi, name, input, by: by() }, ctx))
			.workspace;
	});
}

const newSession = (workspace: WorkspaceId, name: string, from = provider): Promise<SessionId> =>
	asServer(async (ctx) => {
		const input = { model: { provider: from, model: ids.model("faux-1"), thinking: "off" } } as const;
		const args = { workspace, name, input, by: by() };
		return sessionOf((await makeWorkspace(await ctx.get(Things, {}), SessionWorkspace, args, ctx)).workspace);
	});

/** Sends `text` to a session's main agent and waits until its conversation holds `answer` and rests. */
async function say(session: SessionId, text: string, answer = "Learned about the tests.", rests = true): Promise<void> {
	await asOwner(async (ctx) => {
		const things = await ctx.get(ThingsList, { workspace: session, kind: AgentKind.name, from: "" });
		const [row] = (await until(things.list, ({ rows }) => rows.length > 0, within("the agent", ctx))).rows;
		const { main } = await ctx.get(AgentKind.contract, { workspace: session, thing: idOf(AgentKind, row!)! });
		const conversation = (await until(main, (key) => key !== null, within("the conversation", ctx)))!;
		const held = await ctx.get(AgentConversation, { session, conversation });
		const parts = { parts: [text], whenBusy: "steer" as const, requestId: uuidv7() };
		await withTicks(held, "send")!.submit(parts, ctx);
		const holds = (now: unknown) => {
			const said = JSON.stringify((now as ConversationView | null)?.entries ?? []);
			return said.includes(text) && said.slice(said.lastIndexOf(text)).includes(answer);
		};
		await until(withTicks(held, "read")!.view, holds, within(`the answer to ${text}`, ctx));
	});
	if (rests) await rested(session);
}

async function rested(session: SessionId): Promise<void> {
	for (let tries = 0; tries < 200; tries++) {
		const row = await asServer((ctx) => rowNow(session, ctx));
		if (row?.summary?.run === "idle" && row.summary.busy === 0 && row.summary.answeredAt > 0) return;
		await sleep(50);
	}
	assert.fail("the session never rested");
}

async function botIn(workspace: WorkspaceId, ctx: Call) {
	const things = await ctx.get(ThingsList, { workspace, kind: BotKind.name, from: "" });
	const [row] = (await until(things.list, ({ rows }) => rows.length > 0, within("the bot", ctx))).rows;
	const thing: BotId = idOf(BotKind, row!)!;
	return {
		thing: thing as unknown as ThingId,
		bot: withTicks(await ctx.get(BotKind.contract, { workspace, thing }), "edit")!,
	};
}

const setSettings = (settings: Partial<Settings>) =>
	asServer(async (ctx) => {
		const { thing } = await ctx.get(OneThing, { kind: SettingsKind.name });
		const id = (await until(thing, (one) => one !== "", within("the settings", ctx))) as never;
		await withTicks(await ctx.get(SettingsKind.contract, { workspace: pi, thing: id }), "edit")!.set(settings, ctx);
	});

/** The bot's runs and memory once `count` runs ended and none is open. */
const settled = (workspace: WorkspaceId, count: number) =>
	asOwner(async (ctx) => {
		const { bot } = await botIn(workspace, ctx);
		const { runs } = await until(
			bot.dreams,
			(now) => now.open === null && now.runs.length >= count,
			within(`${count} runs`, ctx),
		);
		assert.equal(runs.length, count);
		const changes = await bot.memoryChanges({}, ctx);
		const { entries } = await until(bot.memory, () => true, ctx);
		return { runs: runs as readonly DreamRun[], entries, changes };
	});

const dreamNow = (workspace: WorkspaceId) => asOwner(async (ctx) => (await botIn(workspace, ctx)).bot.dreamNow(ctx));
const archived = async (session: SessionId) => (await asServer((ctx) => rowNow(session, ctx))) === undefined;
const sweep = (now: number) => asServer((ctx) => archiveIdle(now, new Map(), ctx));

it("dreams on demand: the memory changes under the run's id, and a person undoes it", async () => {
	const app = await newProject();
	const session = await newSession(app, "One");
	await say(session, "Remember the database.");
	await dreamNow(app);
	const { runs, entries, changes } = await settled(app, 1);
	assert.equal(runs[0]!.error, "");
	assert.deepEqual(runs[0]!.sessions, [session]);
	assert.deepEqual(runs[0]!.by, { kind: "person", person: owner.person });
	assert.ok(runs[0]!.tokens > 0);
	assert.deepEqual(
		entries.map(({ text, by: who }) => [text, who]),
		[[FACT.text, { kind: "plugin" }]],
	);
	assert.deepEqual([changes[0]!.id, changes[0]!.note], [runs[0]!.id, "Learned about the tests."]);
	await asOwner(async (ctx) => {
		const { bot } = await botIn(app, ctx);
		await bot.undoMemory({ change: runs[0]!.id }, ctx);
		await until(bot.memory, ({ entries: left }) => left.length === 0, within("the undo", ctx));
	});

	await dreamNow(app);
	const second = await settled(app, 2);
	assert.deepEqual([second.runs[0]!.sessions, second.runs[0]!.tokens], [[], 0], "nothing is read twice");
});

it("dreams on schedule only where it is on, due, and not paused", async () => {
	const app = await newProject();
	const session = await newSession(app, "One");
	await say(session, LONG);
	const startAt = (now: number) => asServer((ctx) => startDue(now, ctx));
	const isOpen = () =>
		asServer(async (ctx) => {
			const { thing } = await botIn(app, ctx);
			const row = (await (await ctx.get(DreamStore, {})).rows.of.page({ thing }, 1, ctx)).items[0];
			return row !== undefined;
		});
	await startAt(Date.now());
	assert.equal(await isOpen(), false, "off by default");

	const pause = (paused: boolean) => asOwner(async (ctx) => (await botIn(app, ctx)).bot.pause({ paused }, ctx));
	await pause(true);
	await setSettings({ dream: { ...FIRST_SETTINGS.dream, on: true } });
	await startAt(Date.now());
	assert.equal(await isOpen(), false, "never a paused bot");
	await assert.rejects(dreamNow(app), /paused/);
	await pause(false);
	await asOwner(async (ctx) => (await ctx.get(StopAll, {})).stop(ctx));
	await startAt(Date.now());
	assert.equal(await isOpen(), false, "never one that Stop all work holds");
	await assert.rejects(dreamNow(app), /paused/);
	await asOwner(async (ctx) => (await ctx.get(StopAll, {})).goOn(ctx));
	await setSettings({ paused: true });
	await startAt(Date.now());
	assert.equal(await isOpen(), false, "never where all are paused");
	await assert.rejects(dreamNow(app), /paused/);
	await asOwner(async (ctx) => {
		const things = await ctx.get(ThingsList, { workspace: session, kind: BotKind.name, from: "" });
		const [row] = (await until(things.list, ({ rows }) => rows.length > 0, within("the bot below", ctx))).rows;
		const below = await ctx.get(BotKind.contract, { workspace: session, thing: idOf(BotKind, row!)! });
		await assert.rejects(async () => withTicks(below, "edit")!.dreamNow(ctx), /paused/);
	});

	await setSettings({ paused: false });
	await startAt(Date.now());
	// The loop looks once a minute: a restart makes it look now.
	t = await t.restart(context);
	const { runs, entries } = await settled(app, 1);
	assert.deepEqual([runs[0]!.by, runs[0]!.error, entries.length], [{ kind: "plugin" }, "", 1]);
	await startAt(Date.now() + 25 * HOUR);
	await settled(app, 1);
	await setSettings({ dream: FIRST_SETTINGS.dream });
});

it("ends a run without a change when the bot was paused meanwhile", async () => {
	const app = await newProject();
	await say(await newSession(app, "One"), "Remember the database.");
	await asOwner(async (ctx) => (await botIn(app, ctx)).bot.pause({ paused: true }, ctx));
	await asServer(async (ctx) => {
		const { thing } = await botIn(app, ctx);
		await (await ctx.get(DreamStore, {})).start({ thing, by: { kind: "plugin" } }, ctx);
	});
	t = await t.restart(context);
	const { runs, entries } = await settled(app, 1);
	assert.match(runs[0]!.error, /paused/);
	assert.equal(entries.length, 0);
});

it("lets the server answer while it reads a message made to be slow", async () => {
	const app = await newProject();
	const session = await newSession(app, "One");
	for (const opening of ["recovery phrase", "password is"]) await say(session, `${opening}${" ".repeat(64_000)}x`);
	let last = performance.now();
	let longest = 0;
	const tick = setInterval(() => {
		const now = performance.now();
		longest = Math.max(longest, now - last);
		last = now;
	}, 5);
	try {
		await dreamNow(app);
		assert.deepEqual((await settled(app, 1)).runs[0]!.sessions, [session]);
	} finally {
		clearInterval(tick);
	}
	assert.ok(longest < 1_000, `it stood still for ${Math.round(longest)} ms`);
});

it("reads no private session, and no more than the budget", async () => {
	const app = await newProject();
	const secret = await newSession(app, "Secret");
	await say(secret, "Nobody may know.");
	await asOwner(async (ctx) => {
		const held = await ctx.get(Workspace, { workspace: secret as unknown as WorkspaceId });
		await withTicks(held, "share")!.setPrivate({ private: true }, ctx);
	});
	await dreamNow(app);
	assert.deepEqual((await settled(app, 1)).runs[0]!.sessions, []);

	await setSettings({ dream: { ...FIRST_SETTINGS.dream, maxTokens: 1_000 } });
	const long = await newSession(app, "Long");
	for (const text of ["First.", "Second.", "Third."]) await say(long, `${text} ${"word ".repeat(500)}`);
	await dreamNow(app);
	const { runs } = await settled(app, 2);
	assert.deepEqual(runs[0]!.sessions, [long]);
	assert.ok(runs[0]!.tokens > 0 && runs[0]!.tokens < 3_000, `${runs[0]!.tokens} tokens`);
	await setSettings({ dream: FIRST_SETTINGS.dream });
});

/** The rows exactly as a server leaves them that stops after the answer, or after the memory changed too; the run's id. */
const answeredRun = (app: WorkspaceId, session: SessionId, applied = false) =>
	asServer(async (ctx) => {
		const { thing, bot } = await botIn(app, ctx);
		const store = await ctx.get(DreamStore, {});
		await store.start({ thing, by: { kind: "plugin" } }, ctx);
		const run = (await store.rows.of.page({ thing }, 1, ctx)).items[0]!.open!;
		const edit = { add: [FACT], note: "Stored." };
		const { touchedAt } = (await rowNow(session, ctx))!;
		const read = [{ session, entry: 1_000, at: touchedAt as never }];
		await store.reading({ thing, id: run.id, sessions: [session] }, ctx);
		await store.answered({ thing, id: run.id, answer: { edit, tokens: 7, read } }, ctx);
		if (applied) await bot.changeMemory({ ...edit, id: run.id }, ctx);
		return run.id;
	});

const placing = async (workspace: WorkspaceId, ctx: Call) =>
	withTicks(await ctx.get(Workspace, { workspace }), "move")!;
const archiving = (session: SessionId) => ({ workspace: session as unknown as WorkspaceId, archived: true });
const setPrivate = (workspace: SessionId | WorkspaceId, on: boolean) =>
	asOwner(async (ctx) => {
		const held = await ctx.get(Workspace, { workspace: workspace as WorkspaceId });
		await withTicks(held, "share")!.setPrivate({ private: on }, ctx);
	});

for (const [how, away] of [
	["made private", (session: SessionId) => setPrivate(session, true)],
	[
		"moved out",
		async (session: SessionId, app: WorkspaceId) => {
			const to = await newProject();
			const args = { workspace: session as unknown as WorkspaceId, to };
			await asOwner(async (ctx) => (await placing(app, ctx)).moveWorkspace(args, ctx));
		},
	],
	[
		"archived",
		(session: SessionId, app: WorkspaceId) => {
			const args = { workspace: session as unknown as WorkspaceId, archived: true };
			return asOwner(async (ctx) => (await placing(app, ctx)).archiveWorkspace(args, ctx));
		},
	],
] as const)
	it(`drops the answer when a session it read was ${how} before the memory changes`, async () => {
		const app = await newProject();
		const session = await newSession(app, "One");
		await say(session, "Remember the database.");
		await answeredRun(app, session);
		await away(session, app);
		t = await t.restart(context);
		const { runs, entries, changes } = await settled(app, 1);
		assert.match(runs[0]!.error, /answer was dropped/);
		assert.deepEqual([runs[0]!.tokens, entries.length, changes.length], [7, 0, 0]);
	});

it("starts no run for a private session's news", async () => {
	const app = await newProject();
	const session = await newSession(app, "One");
	await say(session, LONG);
	await setPrivate(session, true);
	await setSettings({ dream: { ...FIRST_SETTINGS.dream, on: true } });
	const started = () =>
		asServer(async (ctx) => {
			await startDue(Date.now(), ctx);
			const { thing } = await botIn(app, ctx);
			return (await (await ctx.get(DreamStore, {})).rows.of.page({ thing }, 1, ctx)).items[0]?.open != null;
		});
	assert.equal(await started(), false);
	await setPrivate(session, false);
	assert.equal(await started(), true);
	await setSettings({ dream: FIRST_SETTINGS.dream });
	t = await t.restart(context);
	await settled(app, 1);
});

for (const [stop, applied] of [
	["between the answer and the memory", false],
	["between the memory and the run's end", true],
] as const)
	it(`neither loses nor doubles a run when the server stops ${stop}`, async () => {
		const app = await newProject();
		const session = await newSession(app, "One");
		await say(session, "Remember the database.");
		const id = await answeredRun(app, session, applied);
		t = await t.restart(context);
		const { runs, entries, changes } = await settled(app, 1);
		assert.deepEqual([runs[0]!.id, runs[0]!.error, runs[0]!.tokens], [id, "", 7]);
		assert.equal(entries.length, 1);
		assert.deepEqual(
			changes.map((change) => [change.id, change.note]),
			[[id, "Stored."]],
		);
		t = await t.restart(context);
		assert.equal((await settled(app, 1)).entries.length, 1);
	});

it("drops an answer asked for before a text was forgotten for good, also a stored one after a restart", async () => {
	const app = await newProject();
	const session = await newSession(app, "One");
	await say(session, "Remember the database.");
	const id = await answeredRun(app, session);
	await asOwner(async (ctx) => {
		const { bot } = await botIn(app, ctx);
		const { memory } = await bot.changeMemory({ add: [FACT] }, ctx);
		const { id: entry, rev } = memory.entries[0]!;
		const { change } = await bot.changeMemory({ remove: [{ id: entry, rev }] }, ctx);
		await bot.forgetText({ change: change!, entry, side: "removed" }, ctx);
		// Whoever writes under the run's id by now is refused by the memory itself.
		await assert.rejects(
			asServer(async (root) => (await botIn(app, root)).bot.changeMemory({ add: [FACT], id }, root)),
			/forgotten for good since/,
		);
	});
	t = await t.restart(context);
	const { runs, entries, changes } = await settled(app, 1);
	assert.match(runs[0]!.error, /forgotten for good meanwhile/);
	assert.deepEqual([runs[0]!.id, entries.length], [id, 0]);
	const stored = await asServer(async (ctx) => {
		const { thing } = await botIn(app, ctx);
		return JSON.stringify((await (await ctx.get(DreamStore, {})).rows.of.page({ thing }, 1, ctx)).items);
	});
	assert.ok(!(JSON.stringify(changes) + stored).includes(FACT.text), "it stands nowhere");

	// The same chat isn't read again, but one not read before can bring it back.
	await dreamNow(app);
	assert.deepEqual((await settled(app, 2)).runs[0]!.sessions, []);
	await say(await newSession(app, "Two"), "And now?");
	await dreamNow(app);
	const third = await settled(app, 3);
	assert.deepEqual([third.runs[0]!.error, third.entries.length], ["", 1], "a later dream may learn it again");
});

it("neither writes nor stores an answer that comes after a text was forgotten for good", async () => {
	const app = await newProject();
	const session = await newSession(app, "One");
	await say(session, "Remember the database.");
	await asServer(async (ctx) => {
		const { thing, bot } = await botIn(app, ctx);
		const store = await ctx.get(DreamStore, {});
		await store.start({ thing, by: { kind: "plugin" } }, ctx);
		const run = (await store.rows.of.page({ thing }, 1, ctx)).items[0]!.open!;
		const place = (await botsNow(ctx)).find((one) => one.thing === thing)!;
		const stored: unknown[] = [];
		const get = ctx.get.bind(ctx) as (contract: unknown, params: unknown) => Promise<unknown>;
		// The text is forgotten while the model is at work.
		const slow = async (contract: unknown, params: unknown) => {
			const held = await get(contract, params);
			if (contract !== DreamWork) return held;
			const work = held as Record<"ask" | "ready", (...all: unknown[]) => Promise<unknown>>;
			return {
				ready: (...args: unknown[]) => work.ready(...args),
				ask: async (...args: unknown[]) => {
					const said = await work.ask(...args);
					const { memory } = await bot.changeMemory({ add: [FACT] }, ctx);
					const { id: entry, rev } = memory.entries[0]!;
					const { change } = await bot.changeMemory({ remove: [{ id: entry, rev }] }, ctx);
					await bot.forgetText({ change: change!, entry, side: "removed" }, ctx);
					stored.push(said);
					return said;
				},
			};
		};
		Object.defineProperty(ctx, "get", { value: slow, configurable: true });
		await dream(place, run, [], ctx);
		assert.ok(JSON.stringify(stored).includes(FACT.text), "the model did answer it");
		assert.ok(!JSON.stringify((await store.rows.of.page({ thing }, 1, ctx)).items).includes(FACT.text));
	});
	const { runs, entries } = await settled(app, 1);
	assert.match(runs[0]!.error, /forgotten for good meanwhile/);
	assert.equal(entries.length, 0);
});

it("ends each run once, whenever the server stops", async () => {
	const app = await newProject();
	const session = await newSession(app, "One");
	for (const [at, delay] of [0, 30, 120, 300, 700].entries()) {
		await say(session, `Remember this too: ${at}.`);
		await dreamNow(app);
		await sleep(delay);
		t = await t.restart(context);
		const { runs, entries, changes } = await settled(app, at + 1);
		assert.deepEqual([runs[0]!.error, entries.length, changes.length], ["", at + 1, at + 1], `after ${delay} ms`);
	}
});

it("tells why a run failed, changes nothing, and reads the same again", async () => {
	const app = await newProject();
	const chatty = await testModelProvider(
		t,
		{ workspace: pi, by: owner, name: "Chatty", script: ["Hello there."] },
		context,
	);
	const session = await newSession(app, "One", chatty);
	await say(session, LONG, "Hello there.");
	await dreamNow(app);
	const failed = await settled(app, 1);
	assert.match(failed.runs[0]!.error, /not the JSON/);
	assert.equal(failed.entries.length, 0);
	// By itself it comes again only after twice the interval.
	await setSettings({ dream: { ...FIRST_SETTINGS.dream, on: true, everyHours: 1, model: choice(provider) } });
	const startsAfter = (hours: number) =>
		asServer(async (ctx) => {
			await startDue(Date.now() + hours * HOUR, ctx);
			const { thing } = await botIn(app, ctx);
			return (await (await ctx.get(DreamStore, {})).rows.of.page({ thing }, 1, ctx)).items[0]!.open !== null;
		});
	assert.deepEqual([await startsAfter(1.5), await startsAfter(2)], [false, true]);
	// The loop looks once a minute: a restart makes it look now.
	t = await t.restart(context);
	const again = await settled(app, 2);
	await setSettings({ dream: FIRST_SETTINGS.dream });
	assert.deepEqual([again.runs[0]!.error, again.runs[0]!.sessions, again.entries.length], ["", [session], 1]);
});

const choice = (from: typeof provider) => ({ provider: from, model: ids.model("faux-1"), thinking: "off" }) as const;
/** Sets the model of Dream Mode, for every bot. */
const dreamsOn = (from: typeof provider) => setSettings({ dream: { ...FIRST_SETTINGS.dream, model: choice(from) } });
/** A model that has every dream remember `text`. */
const remembers = (text: string) => scripted(text, JSON.stringify({ add: [{ ...FACT, text }] }));
/** Sessions right in Pi, which holds no other in these tests, but for a name a test gives. */
const inPi = () =>
	asServer(async (ctx) =>
		(await rowsOf(AllSessions.name, pi, ctx)).filter(({ parent, name }) => parent === pi && name.startsWith("Dream")),
	);
const textsOf = async (app: WorkspaceId, count: number) =>
	(await settled(app, count)).entries.map(({ text }) => text).toSorted();

it("dreams on a model none of the bots' sessions runs on, in one session for all of them, which keeps no word", async () => {
	const other = await remembers("Learned elsewhere.");
	const apps = [await newProject(), await newProject()];
	for (const app of apps) await say(await newSession(app, "One"), "Remember the database.");
	await dreamsOn(other);
	await Promise.all(apps.map(dreamNow));
	for (const app of apps) {
		assert.deepEqual(await textsOf(app, 1), ["Learned elsewhere."]);
		assert.equal((await settled(app, 1)).runs[0]!.error, "");
	}
	const rows = await inPi();
	assert.deepEqual(
		rows.map(({ name }) => name),
		["Dream"],
	);
	const session = rows[0]!.row as WorkspaceId;
	const { isPrivate, folder } = await asServer(async (ctx) => ({
		isPrivate: await openTo(pi, session, ctx).then((isOpen) => !isOpen),
		folder: (await agentOf(sessionOf(session), ctx))!.location.value!.folder,
	}));
	assert.equal(isPrivate, true);
	assert.deepEqual([folder.includes("app-"), await readdir(folder)], [false, []]);
	t = await t.restart(context);
	const files = (await readdir(t.dataDir, { recursive: true, withFileTypes: true })).filter(
		(one) => one.isFile() && join(one.parentPath, one.name).includes(session),
	);
	assert.ok(files.length > 0, "its worker's data");
	for (const { parentPath, name } of files) {
		const held = await readFile(join(parentPath, name), "latin1");
		for (const word of ["Remember the database", "Learned elsewhere"]) assert.ok(!held.includes(word), name);
	}
	await setSettings({ dream: FIRST_SETTINGS.dream });
});

it("ends a run on the model it began with when another is picked meanwhile, and begins the next on that one", async () => {
	const [first, second] = [await remembers("From the first."), await remembers("From the second.")];
	const app = await newProject();
	await say(await newSession(app, "One"), "Remember the database.");
	await dreamsOn(first);
	await asServer(async (ctx) => {
		const { thing } = await botIn(app, ctx);
		const store = await ctx.get(DreamStore, {});
		await store.start({ thing, by: { kind: "plugin" } }, ctx);
		const run = (await store.rows.of.page({ thing }, 1, ctx)).items[0]!.open!;
		const bot = (await botsNow(ctx)).find((one) => one.thing === thing)!;
		const get = ctx.get.bind(ctx) as (contract: unknown, params: unknown) => Promise<unknown>;
		const changing = async (contract: unknown, params: unknown) => {
			if (contract === DreamWork) await dreamsOn(second);
			return get(contract, params);
		};
		Object.defineProperty(ctx, "get", { value: changing, configurable: true });
		await dream(bot, run, [], ctx);
	});
	assert.deepEqual(await textsOf(app, 1), ["From the first."]);
	await say(await newSession(app, "Two"), "And this.");
	await dreamNow(app);
	assert.deepEqual(await textsOf(app, 2), ["From the first.", "From the second."]);
	assert.equal((await inPi()).length, 1);
	await setSettings({ dream: FIRST_SETTINGS.dream });
});

it("has one Dream session again after it was archived or deleted, and after a stop while one was made", async () => {
	const app = await newProject();
	await dreamsOn(provider);
	let count = 0;
	const dreamt = async () => {
		await say(await newSession(app, `S${count}`), `Remember this: ${count}.`);
		await dreamNow(app);
		assert.equal((await settled(app, ++count)).runs[0]!.error, "");
		const rows = await inPi();
		assert.deepEqual(
			rows.map(({ name }) => name),
			["Dream"],
		);
		return rows[0]!.row as unknown as SessionId;
	};
	const first = await dreamt();
	await asOwner(async (ctx) => (await placing(pi, ctx)).archiveWorkspace(archiving(first), ctx));
	assert.equal((await inPi()).length, 0);
	assert.equal(await dreamt(), first, "the same one is restored");
	const to = async (from: WorkspaceId, at: WorkspaceId, session = first) =>
		asOwner(async (ctx) =>
			(await placing(from, ctx)).moveWorkspace({ workspace: session as unknown as WorkspaceId, to: at }, ctx),
		);
	await to(pi, app);
	assert.equal(await dreamt(), first, "brought back from a project");
	await to(pi, app);
	await asOwner(async (ctx) => (await placing(app, ctx)).archiveWorkspace(archiving(first), ctx));
	assert.equal(await dreamt(), first, "and from the archive of one");
	const remove = (session: SessionId) =>
		asOwner(async (ctx) =>
			(await placing(pi, ctx)).removeWorkspace({ workspace: session as unknown as WorkspaceId }, ctx),
		);
	await remove(first);
	const second = await dreamt();
	assert.notEqual(second, first);

	const shelved = await newProject();
	await to(pi, shelved, second);
	await asOwner(async (ctx) => (await placing(pi, ctx)).archiveWorkspace({ workspace: shelved, archived: true }, ctx));
	const third = await dreamt();
	assert.notEqual(third, second);
	const [still] = await asServer(async (ctx) =>
		(await ctx.get(Things, {})).archivedOf({ workspaces: [shelved] }, ctx),
	);
	assert.equal(still!.archived, true, "a project in the archive stays there");

	// As a server leaves it that stops once the session is made and before its id is stored.
	await remove(third);
	const { mark } = await asServer(async (ctx) => (await ctx.get(DreamStore, {})).markSession({}, ctx));
	const made = await newSession(pi, `Dream [${mark}]`);
	t = await t.restart(context);
	assert.equal(await dreamt(), made);

	await remove(made);
	for (const delay of [0, 40, 120, 300]) {
		await say(await newSession(app, `S${count}`), `Remember this: ${count}.`);
		await dreamNow(app);
		await sleep(delay);
		t = await t.restart(context);
		assert.equal((await settled(app, ++count)).runs[0]!.error, "");
		assert.equal((await inPi()).length, 1, `after ${delay} ms`);
	}
	await setSettings({ dream: FIRST_SETTINGS.dream });
});

it("sends nothing to a model that is gone, or that the bot's project may not use, and says which", async () => {
	const shut = await remembers("Never.");
	const app = await newProject();
	await say(await newSession(app, "One"), "Remember the database.");
	await dreamsOn(shut);
	const show = (shown: boolean) =>
		asOwner(async (ctx) =>
			withTicks(await ctx.get(Workspace, { workspace: app }), "hide")!.hideThing(
				{ thing: shut as unknown as ThingId, shown },
				ctx,
			),
		);
	const failed = async (count: number) => {
		await dreamNow(app);
		const { runs, entries } = await settled(app, count);
		assert.deepEqual([runs[0]!.tokens, entries], [0, []]);
		return runs[0]!.error;
	};
	await show(false);
	assert.match(await failed(1), /the sessions here may not use faux-1/);
	await show(true);
	await asServer(async (ctx) => (await ctx.get(Things, {})).remove({ thing: shut as unknown as ThingId }, ctx));
	assert.match(await failed(2), /can't be used: it is gone/);
	const own = await testModelProvider(t, { workspace: app, by: owner, name: "Own", script: ["Never."] }, context);
	await dreamsOn(own);
	assert.match(await failed(3), /only a project has it/, "not called there instead");
	await setSettings({ dream: FIRST_SETTINGS.dream });
});

it("neither reads nor archives the Dream session, also where a person wrote in it and moved it to a project", async () => {
	const app = await newProject();
	const session = await newSession(app, "One");
	await say(session, "Remember the database.");
	await dreamsOn(provider);
	await dreamNow(app);
	await settled(app, 1);
	const dreams = (await inPi())[0]!.row as unknown as SessionId;
	await setPrivate(dreams, false);
	await asOwner(async (ctx) =>
		(await placing(pi, ctx)).moveWorkspace({ workspace: dreams as unknown as WorkspaceId, to: app }, ctx),
	);
	await say(dreams, "Read this too.");
	await dreamNow(app);
	assert.deepEqual((await settled(app, 2)).runs[0]!.sessions, []);
	await say(session, "The newest.");
	await setSettings({ archive: { on: true, idleHours: 72 } });
	await sweep(Date.now() + 73 * HOUR);
	assert.equal(await archived(dreams), false);
	await setSettings({ archive: FIRST_SETTINGS.archive, dream: FIRST_SETTINGS.dream });
	await asOwner(async (ctx) =>
		(await placing(app, ctx)).removeWorkspace({ workspace: dreams as unknown as WorkspaceId }, ctx),
	);
});

it("follows Pi's settings for every bot; a project's own only switch it off there", async () => {
	const [plain, off, on] = [await newProject(), await newProject(), await newProject()];
	for (const app of [plain, off, on]) await say(await newSession(app, "One"), LONG);
	const stale = { everyHours: 1, model: choice(await remembers("Stale.")), maxTokens: 1_000 };
	await asServer(async (ctx) => {
		for (const [workspace, isOn] of [
			[off, false],
			[on, true],
		] as const) {
			const settings = { ...FIRST_SETTINGS, dream: { ...stale, on: isOn } };
			await makeThing(
				await ctx.get(Things, {}),
				SettingsKind,
				{ workspace, name: "Bots", input: { settings }, by: by() },
				ctx,
			);
		}
	});
	const started = () =>
		asServer(async (ctx) => {
			await startDue(Date.now(), ctx);
			const store = await ctx.get(DreamStore, {});
			const open: boolean[] = [];
			for (const app of [plain, off, on]) {
				const { thing } = await botIn(app, ctx);
				open.push((await store.rows.of.page({ thing }, 1, ctx)).items[0]?.open != null);
			}
			return open;
		});
	assert.deepEqual(await started(), [false, false, false], "off in Pi: nowhere");
	await setSettings({ dream: { ...FIRST_SETTINGS.dream, on: true, model: choice(await remembers("From Pi.")) } });
	assert.deepEqual(await started(), [true, false, true]);
	t = await t.restart(context);
	assert.deepEqual(await textsOf(on, 1), ["From Pi."]);
	await settled(plain, 1);
	await dreamNow(off);
	assert.deepEqual(await textsOf(off, 1), ["From Pi."], "Dream now needs no switch");
	await setSettings({ dream: FIRST_SETTINGS.dream });
});

const restore = (session: SessionId, app: WorkspaceId) =>
	asOwner(async (ctx) =>
		(await placing(app, ctx)).archiveWorkspace(
			{ workspace: session as unknown as WorkspaceId, archived: false },
			ctx,
		),
	);

it("archives an idle session, but not the newest, one with a role, or before its time", async () => {
	const app = await newProject();
	const role = await newSession(app, "Role");
	const idle = await newSession(app, "Idle");
	const newest = await newSession(app, "Newest");
	for (const session of [role, idle, newest]) await say(session, "Hi.");
	await asOwner(async (ctx) => (await botIn(app, ctx)).bot.setRole({ session: role, ...ROLE }, ctx));
	const later = Date.now() + 73 * HOUR;
	await sweep(later);
	assert.equal(await archived(idle), false, "off by default");
	await setSettings({ archive: { on: true, idleHours: 72 } });
	await sweep(Date.now() + 71 * HOUR);
	assert.equal(await archived(idle), false, "not before its time");
	await asOwner(async (ctx) => (await botIn(app, ctx)).bot.pause({ paused: true }, ctx));
	await sweep(later);
	assert.equal(await archived(idle), false, "not of a paused bot");
	await asOwner(async (ctx) => (await botIn(app, ctx)).bot.pause({ paused: false }, ctx));
	await sweep(later);
	assert.deepEqual([await archived(idle), await archived(role), await archived(newest)], [true, false, false]);

	await setSettings({ archive: FIRST_SETTINGS.archive });
});

for (const who of ["the plugin", "a person"] as const)
	it(`counts a session ${who} archived as used from its restore on, also after a restart`, async () => {
		const app = await newProject();
		const session = await newSession(app, "Back");
		await say(session, "Hi.");
		await say(await newSession(app, "Newest"), "Hi.");
		await setSettings({ archive: { on: true, idleHours: 72 } });
		const { touchedAt } = (await asServer((ctx) => rowNow(session, ctx)))!;
		if (who === "the plugin") await sweep(touchedAt + 72 * HOUR);
		else await asOwner(async (ctx) => (await placing(app, ctx)).archiveWorkspace(archiving(session), ctx));
		assert.equal(await archived(session), true);
		await sleep(3_000);
		t = await t.restart(context);
		await restore(session, app);
		const restoredAt = Date.now();
		await sleep(500);
		await sweep(touchedAt + 72 * HOUR);
		assert.equal(await archived(session), false, "it was just restored");
		t = await t.restart(context);
		await sweep(restoredAt + 72 * HOUR - 1_000);
		assert.equal(await archived(session), false, "not before the full time went by again");
		await sweep(restoredAt + 72 * HOUR + 1_000);
		assert.equal(await archived(session), true, "then it is archived again");
		await setSettings({ archive: FIRST_SETTINGS.archive });
	});

it("archives no session whose last run was stopped", async () => {
	const app = await newProject();
	const working = await scripted("Stopped", code('return await tools.bash({ command: "sleep 60" })'), "Done.");
	const session = await newSession(app, "Stopped", working);
	await say(session, "Work.", "sleep 60", false);
	await asOwner(async (ctx) => {
		const { summary } = (await asServer((server) => rowNow(session, server)))!;
		const held = await ctx.get(AgentConversation, { session, conversation: summary!.main });
		await withTicks(held, "stop")!.abort(ctx);
	});
	const run = async () => (await asServer((ctx) => rowNow(session, ctx)))?.summary?.run;
	for (let tries = 0; (await run()) !== "stopped" && tries < 100; tries++) await sleep(50);
	assert.equal(await run(), "stopped");
	await say(await newSession(app, "Newest"), "Hi.");
	await setSettings({ archive: { on: true, idleHours: 72 } });
	await sweep(Date.now() + 73 * HOUR);
	assert.equal(await archived(session), false);
	await setSettings({ archive: FIRST_SETTINGS.archive });
});

async function scripted(name: string, ...script: string[]) {
	return testModelProvider(t, { workspace: pi, by: owner, name, script }, context);
}
const code = (text: string) => callAnswer("codemode", { code: text });

it("counts a coordinator's session for both: its bot's dreams, its newest, its pause", async () => {
	const app = await newProject();
	// With a second person there, nothing known about one of them reaches these sessions.
	await person(t, { name: "Vic", in: [app], role: "viewer" }, context);
	const shared = await newSession(app, "Shared");
	await say(shared, "Remember the database.");
	const newest = await newSession(app, "Newest");
	await say(newest, "Hi.");
	const chief = await asServer(async (ctx) => {
		const made = { workspace: pi, name: "Chief", input: {}, by: by() };
		return (await makeThing(await ctx.get(Things, {}), CoordinatorKind, made, ctx)).thing;
	});
	const asChief = <A>(act: (held: Awaited<ReturnType<typeof hold>>, ctx: Call) => Promise<A>) =>
		asOwner(async (ctx) => act(await hold(ctx), ctx));
	const hold = async (ctx: Call) =>
		withTicks(await ctx.get(CoordinatorKind.contract, { workspace: pi, thing: chief }), "edit")!;
	await asChief((held, ctx) => held.takeOn({ session: shared }, ctx));

	await dreamNow(app);
	assert.deepEqual((await settled(app, 1)).runs[0]!.sessions.toSorted(), [shared, newest].toSorted());
	await asChief(async (held, ctx) => {
		await held.dreamNow(ctx);
		const { runs } = await until(held.dreams, (now) => now.runs.length === 1, within("the coordinator's run", ctx));
		assert.deepEqual([runs[0]!.sessions, runs[0]!.error], [[shared], ""], "each has read on its own");
	});

	await setSettings({ archive: { on: true, idleHours: 72 } });
	const later = Date.now() + 73 * HOUR;
	await sweep(later);
	assert.equal(await archived(shared), false, "the coordinator's newest");
	await asChief(async (held, ctx) => {
		await held.takeOn({ session: newest }, ctx);
		await held.pause({ paused: true }, ctx);
	});
	await sweep(later);
	assert.equal(await archived(shared), false, "not of a paused coordinator");
	await asChief((held, ctx) => held.pause({ paused: false }, ctx));
	await sweep(later);
	assert.deepEqual([await archived(shared), await archived(newest)], [true, false]);
	await setSettings({ archive: FIRST_SETTINGS.archive });
});

it("reads no session that was told what is known about a person, or may be, in anyone's dream", async () => {
	const app = await newProject();
	const told = await newSession(app, "Told");
	const chief = await asServer(async (ctx) => {
		const input = { workspace: pi, name: "Mine", input: {}, by: by() };
		return (await makeThing(await ctx.get(Things, {}), CoordinatorKind, input, ctx)).thing;
	});
	const hold = async (ctx: Call) =>
		withTicks(await ctx.get(CoordinatorKind.contract, { workspace: pi, thing: chief }), "edit")!;
	const coordinatorDreams = (count: number) =>
		asOwner(async (ctx) => {
			const held = await hold(ctx);
			await held.dreamNow(ctx);
			const ended = (now: typeof held.dreams.value) => now.open === null && now.runs.length === count;
			return (await until(held.dreams, ended, within("the run", ctx))).runs[0]!;
		});
	const nothing = ({ sessions, tokens, error }: DreamRun) =>
		assert.deepEqual([sessions, tokens, error], [[], 0, PERSONAL]);
	const wasTold = () => asServer(async (ctx) => (await ctx.get(AboutStore, {})).wasTold({ session: told }, ctx));
	await say(told, "Before.");
	await asOwner(async (ctx) => (await hold(ctx)).takeOn({ session: told }, ctx));

	// Not told yet, but its next run would be.
	assert.equal(await wasTold(), false);
	nothing(await coordinatorDreams(1));
	await dreamNow(app);
	nothing((await settled(app, 1)).runs[0]!);

	await say(told, "What do you know about me?");
	assert.equal(await wasTold(), true);
	// Neither a second person nor letting the coordinator go makes it something to learn from.
	await person(t, { name: "Kim", in: [app], role: "viewer" }, context);
	nothing(await coordinatorDreams(2));
	await asOwner(async (ctx) => (await hold(ctx)).letGo({ session: told }, ctx));
	await dreamNow(app);
	const { runs: ended, entries } = await settled(app, 2);
	nothing(ended[0]!);
	assert.deepEqual(entries, []);

	// Another session of the same bot is read; the one that was told is not.
	const other = await newSession(app, "Other");
	await say(other, "Remember the database.");
	await dreamNow(app);
	assert.deepEqual((await settled(app, 3)).runs[0]!.sessions, [other]);
});

it("keeps the last real runs, however many since read nothing for a person's sake", async () => {
	const app = await newProject();
	const last = await asServer(async (ctx) => {
		const { thing } = await botIn(app, ctx);
		const store = await ctx.get(DreamStore, {});
		const now = async () => (await store.rows.of.page({ thing }, 1, ctx)).items[0]!;
		const runs = async (count: number, error: string) => {
			for (let at = 0; at < count; at++) {
				await store.start({ thing, by: { kind: "plugin" } }, ctx);
				const { id } = (await now()).open!;
				const sessions = error === "" ? ["s1" as SessionId] : [];
				await store.finish({ thing, id, sessions, tokens: 0, error, read: [] }, ctx);
			}
			return (await now()).runs;
		};
		const real = (all: readonly DreamRun[]) => all.filter(({ error }) => error !== PERSONAL).map(({ id }) => id);
		const before = real(await runs(DREAMS_KEPT + 1, ""));
		assert.equal(before.length, DREAMS_KEPT);
		const after = await runs(DREAMS_KEPT + 5, PERSONAL);
		assert.deepEqual(real(after), before);
		assert.equal(after[0]!.error, PERSONAL, "the page says why from the last one");
		assert.equal(after.length, 2 * DREAMS_KEPT, "these are not kept for ever either");
		return { before, now: real(await runs(1, "")) };
	});
	assert.deepEqual(last.now.slice(1), last.before.slice(0, -1), "a real one does push the oldest out");
});

it("drops an answer from a session that was told about a person before the memory changed", async () => {
	const app = await newProject();
	const session = await newSession(app, "Later");
	await say(session, "Remember the database.");
	await asServer(async (ctx) => {
		const { thing } = await botIn(app, ctx);
		const store = await ctx.get(DreamStore, {});
		await store.start({ thing, by: by() }, ctx);
		const run = (await store.rows.of.page({ thing }, 1, ctx)).items[0]!.open!;
		const answer = { edit: { add: [FACT] }, tokens: 5, read: [] };
		await (await ctx.get(AboutStore, {})).tell({ session }, ctx);
		const bot = { thing, coordinator: false, workspace: app, name: "Bot" };
		await dream(bot, { ...run, sessions: [session], answer }, [], ctx);
	});
	const { runs: ended, entries } = await settled(app, 1);
	assert.match(ended[0]!.error, /personal meanwhile/);
	assert.deepEqual(entries, []);
});

for (const [when, meanwhile, asks] of [
	["got a calendar's mark just before it was read", "marked", 0],
	["has a mark that can't be read by then", "unreadable", 0],
	["stayed as it was", "nothing", 1],
] as const)
	it(`asks the model ${asks === 0 ? "nothing" : "once"} when a session ${when}`, async () => {
		const app = await newProject();
		const session = await newSession(app, "Later");
		await say(session, "Remember the database.");
		const prompts: string[] = [];
		await asServer(async (ctx) => {
			const { thing } = await botIn(app, ctx);
			const store = await ctx.get(DreamStore, {});
			const stored = async () => (await store.rows.of.page({ thing }, 1, ctx)).items[0]!;
			await store.start({ thing, by: by() }, ctx);
			let wasRead = false;
			const between = new Proxy(ctx, {
				get: (target, name) => {
					const own = Reflect.get(target, name, target);
					if (name !== "get") return typeof own === "function" ? own.bind(target) : own;
					return async (contract: unknown, params: never, ...more: never[]) => {
						if (contract === DreamWork)
							return {
								ready: async () => null,
								ask: async ({ prompt }: { prompt: string }) => {
									prompts.push(prompt);
									return { text: ANSWER, tokens: 5, error: "" };
								},
							};
						if (contract === CalendarStore && wasRead && meanwhile === "unreadable")
							throw new Error("the mark can't be read");
						if (contract === AgentConversation && !wasRead) {
							wasRead = true;
							if (meanwhile === "marked") {
								await note(session, "full", ctx);
								await say(session, "Dentist at nine.");
							}
						}
						return (target.get as (...args: unknown[]) => unknown).call(target, contract, params, ...more);
					};
				},
			});
			const bot = { thing, coordinator: false, workspace: app, name: "Bot" };
			const failed = await dream(bot, (await stored()).open!, [], between).then(() => "", String);
			assert.equal(prompts.length, asks, prompts.join());
			if (meanwhile === "unreadable") {
				assert.match(failed, /the mark can't be read/);
				assert.notEqual((await stored()).open, null, "it is tried again");
				return;
			}
			assert.equal(failed, "");
			const [last] = (await stored()).runs;
			if (meanwhile === "marked") {
				assert.match(last!.error, /personal meanwhile, so the model was not asked/);
				assert.equal(last!.tokens, 0);
				assert.deepEqual((await stored()).read, [], "what the others said is read next time");
			} else assert.equal(last!.error, "");
		});
	});

const runs = (command: string) => {
	const { stdout } = spawnSync("pgrep", ["-f", command], { encoding: "utf8" });
	return stdout.trim() !== "";
};

it("archives no session while a program runs in its terminal, nor while a machine can't tell", async (test) => {
	const app = await newProject();
	const program = `sleep ${40_000 + (process.pid % 10_000)}`;
	// A kept terminal outlives the server.
	test.after(() => spawnSync("pkill", ["-f", program]));
	const opens = await scripted(
		"Opens",
		code(`return await tools.pi__terminals__tools__open({ name: "dev", command: "${program}" })`),
		"Opened.",
		code('return await tools.pi__terminals__tools__close({ window: "dev" })'),
		"Closed.",
	);
	const holds = await newSession(app, "Holds", opens);
	await say(holds, "Open it.", "Opened.");
	const plain = await newSession(app, "Plain");
	await say(plain, "Hi.");
	await say(await newSession(app, "Newest"), "Hi.");
	for (let tries = 0; !runs(program) && tries < 100; tries++) await sleep(50);
	assert.equal(runs(program), true);
	await setSettings({ archive: { on: true, idleHours: 72 } });
	const later = () => Date.now() + 73 * HOUR;

	const host = await asServer(async (ctx) => {
		const input = { address: { host: "127.0.0.1", port: 1 }, hostKeys: [], signIn: { kind: "system" as const } };
		return makeThing(await ctx.get(Things, {}), SshHost, { workspace: pi, name: "Away", input, by: by() }, ctx);
	});
	await sweep(later());
	assert.deepEqual([await archived(holds), await archived(plain)], [false, false], "a machine is away");
	await asServer(async (ctx) => (await ctx.get(Things, {})).remove({ thing: host.thing }, ctx));

	await sweep(later());
	await sleep(1_000);
	assert.deepEqual([await archived(holds), await archived(plain)], [false, true]);
	assert.equal(runs(program), true, "its program goes on");
	await say(holds, "Close it.", "Closed.");
	await say(await newSession(app, "Newer"), "Hi.");
	await sweep(later());
	assert.equal(await archived(holds), true, "once nothing runs there");
	await setSettings({ archive: FIRST_SETTINGS.archive });
});

it("archives no session whose subagent is at work", async () => {
	const app = await newProject();
	// A subagent has no spawn: the same script makes it sleep.
	const delegating = await scripted(
		"Delegating",
		code(`try { return await tools.pi__subagents__tools__spawn({ name: "sub", task: "Work." }) }
catch { return await tools.bash({ command: "sleep 60" }) }`),
		"Delegated.",
	);
	const session = await newSession(app, "Delegates", delegating);
	await say(session, "Go.", "Delegated.", false);
	await sleep(1_000);
	await say(await newSession(app, "Newest"), "Hi.");
	await setSettings({ archive: { on: true, idleHours: 72 } });
	await sweep(Date.now() + 73 * HOUR);
	const row = await asServer((ctx) => rowNow(session, ctx));
	assert.ok(row !== undefined, "archived");
	await setSettings({ archive: FIRST_SETTINGS.archive });
});

it("opens the Dream session to an owner of Pi, not to an Editor there", async () => {
	const app = await newProject();
	await say(await newSession(app, "One"), "Remember the database.");
	await dreamsOn(provider);
	await dreamNow(app);
	await settled(app, 1);
	await setSettings({ dream: FIRST_SETTINGS.dream });
	const workspace = (await inPi())[0]!.row as WorkspaceId;
	const open = async (who: PagePerson) =>
		(await t.client(who, context)).root(
			async (ctx) => (await ctx.get(Workspace, { workspace })).info.value.name,
			context,
		);
	assert.equal(await open(owner), "Dream");
	const dee = await person(t, { name: "Dee", in: [pi], role: "editor" }, context);
	await assert.rejects(open(dee), /forbidden|nothing given/);
});

it("lets no coordinator take the Dream session on", async () => {
	await dreamsOn(provider);
	const session = await asServer(async (ctx) => (await dreamSessionOn(choice(provider), ctx))!.session);
	await setSettings({ dream: FIRST_SETTINGS.dream });
	const args = { workspace: pi, name: "Goat", input: {}, by: by() };
	await assert.rejects(
		asOwner(async (ctx) => {
			const { thing } = await asServer(async (root) =>
				makeThing(await root.get(Things, {}), CoordinatorKind, args, root),
			);
			await withTicks(await ctx.get(CoordinatorKind.contract, { workspace: pi, thing }), "edit")!.takeOn(
				{ session },
				ctx,
			);
		}),
		/for Dream Mode alone/,
	);
});

it("archives no session that is at work or waits for a person", async () => {
	const app = await newProject();
	const asking = await testModelProvider(
		t,
		{
			workspace: pi,
			by: owner,
			name: "Asking",
			script: [
				callAnswer("codemode", {
					code: 'return await tools.pi__things__workspace__ask({ question: "Which one?" })',
				}),
				"Asked.",
			],
		},
		context,
	);
	const working = await testModelProvider(
		t,
		{
			workspace: pi,
			by: owner,
			name: "Working",
			script: [callAnswer("codemode", { code: 'return await tools.bash({ command: "sleep 60" })' }), "Done."],
		},
		context,
	);
	const waits = await newSession(app, "Waits", asking);
	await say(waits, "Ask me.", "Asked.");
	const works = await newSession(app, "Works", working);
	await say(works, "Work.", "sleep 60", false);
	const newest = await newSession(app, "Newest");
	await say(newest, "Hi.");
	const rows = await asServer((ctx) => Promise.all([waits, works].map((one) => rowNow(one, ctx))));
	assert.deepEqual(
		rows.map((row) => row?.summary?.run),
		["idle", "busy"],
	);
	await sweep(Date.now() + 73 * HOUR);
	assert.deepEqual([await archived(waits), await archived(works)], [false, false]);
	await setSettings({ archive: FIRST_SETTINGS.archive });
	assert.deepEqual(t.errors, []);
});
