// A job at work with nothing new, on a real server with real session workers whose agent runs a long command. The clock of
// this process, the server's too, is moved on by the test, which looks each minute as the server's loop does.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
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
	Question,
	Request,
	RequestInbox,
	type SessionId,
	sessionOf,
	ThingsList,
	until,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { makeThing, makeWorkspace, OneThing, RequestOutcomeOf, Things } from "@earendil-works/pi-roam/v1/server";
import { AgentConversation, SessionDefaultsKind, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	agentAsks,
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
import {
	type BotId,
	BotKind,
	type CoordinatorId,
	CoordinatorKind,
	FIRST_SETTINGS,
	QuietRequest,
	SettingsKind,
} from "../../contract.ts";
import { rowNow } from "../../dream/places.ts";
import { waitingFor } from "../../notices/matters.ts";
import { JobQuiet } from "../contract.ts";
import { lookAtQuiet } from "../quiet.ts";
import { QuietStore } from "../quiet-store.ts";
import type * as jobStore from "../store.ts";
import { type JobRow, JobStore } from "../store.ts";

type Call = Ctx<PiRoamPrincipal>;
const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const MINUTE = 60_000;
/** What people ran before they were told of quiet jobs. */
const BEFORE = "f09f80b";
/** What people ran before the requests of jobs at work left the Inbox by themselves. */
const BEFORE_CLOSING = "f6f5d11";

const { now: realNow } = Date;
let moved = 0;
Date.now = () => realNow() + moved;

let t: TestServer;
let owner: PagePerson;
let pi: WorkspaceId;
let coordinator: CoordinatorId;
let boss: SessionId;
let made = 0;
let versions: string;
/** The server loads the plugin from here. */
let plugin: string;
const use = async (code: string) => {
	await rm(plugin, { force: true });
	await symlink(code, plugin);
};

const asServer = <A>(act: (ctx: Call) => Promise<A>): Promise<A> => t.host.root(act, context);
const asPerson = async <A>(who: PagePerson, act: (ctx: Call) => Promise<A>): Promise<A> =>
	(await t.client(who, context)).root(act, context);
const asAgent = <A>(session: SessionId, act: (ctx: Call) => Promise<A>): Promise<A> =>
	t.host.root(act, context, { principal: { kind: "worker", session } });
const by = () => ({ kind: "person", person: owner.person }) as const;
const place = (session: SessionId) => session as unknown as WorkspaceId;

before(async () => {
	versions = await mkdtemp(join(tmpdir(), "bots-quiet-"));
	plugin = join(versions, "bots-roam");
	await use(ROOT);
	t = await testServer({ plugins: [plugin, TEST_MODEL_PROVIDER] }, context);
	owner = await machineOwner(t, context);
	pi = await asServer(async (ctx) => (await ctx.get(Things, {})).pi({}, ctx));
	const provider = await testModelProvider(t, { workspace: pi, by: owner, name: "Boss", script: ["Noted."] }, context);
	await asServer(async (ctx) => {
		const things = await ctx.get(Things, {});
		const args = { workspace: pi, name: "Goat", input: {}, by: by() };
		coordinator = (await makeThing(things, CoordinatorKind, args, ctx)).thing;
		const input = { model: { provider, model: ids.model("faux-1"), thinking: "off" } } as const;
		boss = sessionOf((await makeWorkspace(things, SessionWorkspace, { ...args, input }, ctx)).workspace);
		const held = await ctx.get(CoordinatorKind.contract, { workspace: pi, thing: coordinator });
		await withTicks(held, "edit")!.takeOn({ session: boss }, ctx);
	});
});
after(async () => {
	await t?.close(context);
	await rm(versions, { recursive: true, force: true });
});

type At = { app: WorkspaceId; bot: BotId; job: string; session: SessionId; go: () => Promise<void> };
/** A job whose agent runs a command that says a line after `go`, and then goes on for long. */
async function atWork(): Promise<At> {
	const name = `App ${++made}`;
	const folder = join(t.home, `app-${made}`);
	await mkdir(folder);
	const flag = join(folder, "go");
	const command = `while [ ! -f '${flag}' ]; do sleep 0.1; done; echo more; sleep 900`;
	const script = [callAnswer("bash", { command }), "Did it."];
	const provider = await testModelProvider(t, { workspace: pi, by: owner, name, script }, context);
	const { app, bot } = await asServer(async (ctx) => {
		const machine = await until((await ctx.get(OneThing, { kind: ThisDevice.name })).thing, (id) => id !== "", ctx);
		const input = { machine, folder: folder as FolderPath } as never;
		const things = await ctx.get(Things, {});
		const app = (await makeWorkspace(things, Project, { workspace: pi, name, input, by: by() }, ctx)).workspace;
		const defaults = await ctx.get(ThingsList, { workspace: app, kind: SessionDefaultsKind.name, from: "" });
		const own = (await until(defaults.list, (now) => now.rows.some(({ from }) => from === null), ctx)).rows;
		const thing = idOf(SessionDefaultsKind, own.find(({ from }) => from === null)!)!;
		const model = { provider, model: ids.model("faux-1"), thinking: "off" } as const;
		await withTicks(await ctx.get(SessionDefaultsKind.contract, { workspace: app, thing }), "edit")!.setFields(
			{ model },
			ctx,
		);
		const bots = await ctx.get(ThingsList, { workspace: app, kind: BotKind.name, from: "" });
		const [row] = (await until(bots.list, (now) => now.rows.length > 0, within("the bot", ctx))).rows;
		return { app, bot: idOf(BotKind, row!)! };
	});
	await editBot({ app, bot }, (held, ctx) => held.setJobs({ mode: "on", max: 1 }, ctx));
	const { job } = await asAgent(boss, async (ctx) => {
		const held = await ctx.get(CoordinatorKind.contract, { workspace: place(boss), thing: coordinator });
		const said = { title: "Fix the cart", goal: "Make the total right.", doneWhen: "The cart tests pass." };
		return withTicks(held, "work")!.openJob({ project: app, ...said, byPerson: true }, ctx);
	});
	const { session } = await becomes(job, ({ state }) => state === "running");
	const at = { app, bot, job, session: session!, go: () => writeFile(flag, "") };
	await runsCommand(at);
	return at;
}
/** Once its command runs and the look finds it as the one before did. */
async function runsCommand({ job }: Pick<At, "job">): Promise<void> {
	for (let tries = 0, same = 0, mark = ""; same < 3; tries++) {
		assert.ok(tries < 200, "its command never ran");
		await sleep(100);
		await look();
		const row = await kept(job);
		same = row?.doing.kind === "tool" && row.mark === mark ? same + 1 : 0;
		mark = row?.mark ?? "";
	}
}
const editBot = <A>(
	{ app, bot }: Pick<At, "app" | "bot">,
	act: (held: NonNullable<Awaited<ReturnType<typeof editOf>>>, ctx: Call) => Promise<A>,
) => asPerson(owner, async (ctx) => act((await editOf(app, bot, ctx))!, ctx));
const editOf = async (workspace: WorkspaceId, thing: BotId, ctx: Call) =>
	withTicks(await ctx.get(BotKind.contract, { workspace, thing }), "edit");

const rowOf = (id: string) =>
	asServer(async (ctx) => (await (await ctx.get(JobStore, {})).jobs.one.page({ id }, 1, ctx)).items[0]!);
async function becomes(id: string, fits: (row: JobRow) => boolean): Promise<JobRow> {
	let row = await rowOf(id);
	for (let tries = 0; !fits(row); tries++) {
		assert.ok(tries < 400, `the job stays ${JSON.stringify(row)}`);
		await sleep(50);
		row = await rowOf(id);
	}
	return row;
}
const kept = (id: string) =>
	asServer(async (ctx) => (await (await ctx.get(QuietStore, {})).quiet.of.page({ id }, 1, ctx)).items[0]);
const look = () => asServer((ctx) => lookAtQuiet(Date.now(), t.host, ctx));
/** So many minutes pass, with a look in each. */
async function pass(minutes: number): Promise<void> {
	for (let i = 0; i < minutes; i++) {
		moved += MINUTE;
		await look();
	}
}
/** What is in the person's Inbox of the job. */
const told = (job: string, who = owner) =>
	asPerson(who, async (ctx) => {
		const { rows } = await (await ctx.get(RequestInbox, {})).actionablePage({ limit: 100 }, ctx);
		return rows.filter(({ type, input }) => type === QuietRequest.name && (input as { job: string }).job === job);
	});
const one = async (job: string) => {
	const all = await told(job);
	assert.equal(all.length, 1, "people are told once");
	return all[0]!;
};
const answer = (request: At["job"], stop: boolean, who = owner) =>
	asPerson(who, async (ctx) => {
		const held = withTicks(await ctx.get(Request, { request: request as never }), "respond")!;
		return stop ? held.answer({ answer: { choice: "stop" } }, ctx) : held.decline({}, ctx);
	});
const shown = (job: string, who = owner) =>
	asPerson(who, async (ctx) => (await ctx.get(JobQuiet, { job })).quiet.value);
const outcome = (request: string) =>
	asServer(async (ctx) => (await ctx.get(RequestOutcomeOf, { request: request as never })).outcome.value);
const stop = (at: At) => editBot(at, (held, ctx) => held.stopJob({ job: at.job }, ctx));
const runs = async ({ session }: At) => (await asServer((ctx) => rowNow(session, ctx)))!.summary!;
const transcript = ({ session }: At) =>
	asServer(async (ctx) => {
		const { main: conversation } = (await rowNow(session, ctx))!.summary!;
		const held = withTicks(await ctx.get(AgentConversation, { session, conversation }), "read")!;
		return JSON.stringify((await held.entries({ order: "ascending", limit: 100 } as never, ctx)).items);
	});

it("tells who is Editor once after 20 minutes, with what is known, and nobody before", async () => {
	const at = await atWork();
	const editor = await person(t, { name: "Ed", in: [at.app], role: "editor" }, context);
	const viewer = await person(t, { name: "Vic", in: [at.app], role: "viewer" }, context);
	const outsider = await person(t, { name: "Olaf" }, context);
	await asServer(async (ctx) => (await ctx.get(JobStore, {})).setProgress({ id: at.job, text: "tests run" }, ctx));
	await pass(19);
	assert.deepEqual(await told(at.job), []);
	assert.equal(await shown(at.job), null);
	await pass(2);
	const { request, input, description } = await one(at.job);
	const { minutes, ...rest } = input as { minutes: number };
	assert.ok(minutes === 20 || minutes === 21, String(minutes));
	const project = (await rowOf(at.job)).projectName;
	assert.deepEqual(rest, {
		...{ job: at.job, project, title: "Fix the cart" },
		...{ doing: { kind: "tool", name: "bash" }, said: "tests run" },
	});
	assert.match(description, /has had nothing new for 2\d minutes: Fix the cart/);
	await pass(30);
	assert.equal((await one(at.job)).request, request);
	assert.equal((await told(at.job, editor)).length, 1);
	assert.deepEqual(await told(at.job, viewer), []);
	// The mark on the page: to who may open the session.
	assert.equal((await shown(at.job))?.request, request);
	assert.equal((await shown(at.job, viewer))?.doing.kind, "tool");
	assert.equal(await shown(at.job, outsider), null);
	// A notice on a device says it too, as of every other matter of Bots.
	const matters = await asServer((ctx) => waitingFor(owner.person, [], t.host, ctx));
	assert.ok(matters.some(({ body, isOther }) => body.includes("has had nothing new") && isOther !== true));
	// It keeps the job no "waiting" one, and stops nothing.
	assert.equal((await rowOf(at.job)).state, "running");
	await stop(at);
	await look();
	assert.deepEqual(await told(at.job), []);
});

it("counts anew once the command says something, and takes the notice back", async () => {
	const early = await atWork();
	await pass(15);
	await early.go();
	await sleep(1_500);
	await pass(15);
	assert.deepEqual(await told(early.job), []);
	await pass(6);
	await one(early.job);
	await stop(early);

	const late = await atWork();
	await pass(21);
	const { request } = await one(late.job);
	await late.go();
	await sleep(1_500);
	await look();
	assert.deepEqual(await told(late.job), []);
	assert.equal((await outcome(request)).kind, "closed");
	assert.equal(await shown(late.job), null);
	await pass(21);
	assert.notEqual((await one(late.job)).request, request);
	await stop(late);
});

it("waits for another hour after Keep waiting, and wakes no agent with it", async () => {
	const at = await atWork();
	await pass(21);
	const { request } = await one(at.job);
	await answer(request, false);
	await pass(58);
	assert.deepEqual(await told(at.job), []);
	assert.equal((await shown(at.job))?.request, null, "the page still says it");
	assert.equal((await rowOf(at.job)).state, "running");
	const { run, answeredAt } = await runs(at);
	assert.deepEqual([run, answeredAt], ["busy", 0], "its one run goes on");
	await pass(4);
	const again = await one(at.job);
	assert.notEqual(again.request, request);
	assert.ok((again.input as { minutes: number }).minutes >= 80);
	await stop(at);
	assert.doesNotMatch(await transcript(at), /nothing new|Request status update/);
});

it("stops the job for Stop, as the Stop on its row does", async () => {
	const at = await atWork();
	await pass(21);
	await answer((await one(at.job)).request, true);
	await look();
	const row = await becomes(at.job, ({ state }) => state === "stopped");
	assert.deepEqual([row.why, row.stoppedBy], ["run-stopped", owner.person]);
	assert.equal((await runs(at)).run, "stopped");
	await pass(25);
	assert.deepEqual(await told(at.job), []);
	assert.equal(await kept(at.job), undefined);
});

it("lets no agent and nobody without Editor answer", async () => {
	const at = await atWork();
	const viewer = await person(t, { name: "Vera", in: [at.app], role: "viewer" }, context);
	await pass(21);
	const { request } = await one(at.job);
	for (const session of [boss, at.session])
		for (const isStop of [true, false])
			await assert.rejects(
				asAgent(session, async (ctx) => {
					const held = withTicks(await ctx.get(Request, { request }), "respond")!;
					return isStop ? held.answer({ answer: { choice: "stop" } }, ctx) : held.decline({}, ctx);
				}),
			);
	await assert.rejects(asAgent(boss, async (ctx) => (await ctx.get(JobQuiet, { job: at.job })).quiet.value));
	await assert.rejects(answer(request, true, viewer));
	await look();
	assert.equal((await one(at.job)).request, request);
	assert.equal((await rowOf(at.job)).state, "running");
	await stop(at);
});

it("takes the notice back from the Inbox when the job is gone with its bot", async () => {
	const at = await atWork();
	await pass(21);
	const { request } = await one(at.job);
	await asServer(async (ctx) => (await ctx.get(Things, {})).remove({ thing: at.bot as never }, ctx));
	while ((await rowOf(at.job)) !== undefined) await sleep(50);
	await look();
	assert.deepEqual(await told(at.job), []);
	assert.equal((await outcome(request)).kind, "closed");
	assert.equal(await kept(at.job), undefined);
});

it("goes on asking the project's Editors when one of the session alone answers", async () => {
	const at = await atWork();
	const guest = await person(t, { name: "Gus", in: [place(at.session)], role: "editor" }, context);
	await pass(21);
	for (const isStop of [true, false]) {
		const { request } = await one(at.job);
		await answer(request, isStop, guest);
		await look();
		assert.notEqual((await one(at.job)).request, request);
		assert.equal((await rowOf(at.job)).state, "running");
	}
	await stop(at);
	await look();
	assert.deepEqual(await told(at.job), []);
});

it("finds what it asked just before the server stopped, also where Pi would take it for another request", async () => {
	const at = await atWork();
	await pass(21);
	const { request } = await one(at.job);
	const row = (await kept(at.job))!;
	await asServer(async (ctx) =>
		(await ctx.get(QuietStore, {})).put(
			{ row: { ...row, telling: "another", request: null, rev: row.rev + 1 } },
			ctx,
		),
	);
	await look();
	assert.equal((await one(at.job)).request, request);
	assert.equal((await kept(at.job))!.request, request);
	await stop(at);
	await look();
	assert.equal((await outcome(request)).kind, "closed");
});

it("tells nobody of a job that is paused, waits, reported, ended or is switched off, and takes back what it told", async () => {
	type Change = [string, (at: At) => Promise<unknown>];
	const step = (to: object) => (at: At) =>
		asServer(async (ctx) =>
			(await ctx.get(JobStore, {})).step({ id: at.job, from: ["running"], to: to as never }, ctx),
		);
	const report = { outcome: "done", summary: "Fixed.", evidence: "12 passed" };
	const changes: Change[] = [
		["the bot is paused", (at) => editBot(at, (held, ctx) => held.pause({ paused: true }, ctx))],
		[
			"it waits for a person",
			async (at) => {
				await agentAsks(t.host, at.session, Question, { input: { question: "Which one?" }, why: "" }, context);
				await step({ state: "waiting" })(at);
			},
		],
		["it reported", step({ state: "reported", report })],
		["it was stopped", stop],
		[
			"it asks its coordinator, and a person once that one is late",
			(at) =>
				asServer(async (ctx) => {
					const said = { question: "Cents or euros?", choices: ["Cents", "Euros"], advice: "Cents." };
					await (await ctx.get(JobStore, {})).question({ id: at.job, ...said }, ctx);
				}),
		],
		["it was dropped", (at) => editBot(at, (held, ctx) => held.closeJob({ job: at.job, outcome: "dropped" }, ctx))],
		[
			"it is switched off",
			(at) =>
				asServer(async (ctx) => {
					const input = { settings: { ...FIRST_SETTINGS, quietJobs: false } };
					const args = { workspace: at.app, name: "Bots", input, by: by() };
					await makeThing(await ctx.get(Things, {}), SettingsKind, args, ctx);
				}),
		],
		[
			"it asks its coordinator after people were told",
			(at) =>
				asServer(async (ctx) => {
					const said = { question: "Which table?", choices: ["One", "Two"], advice: "One." };
					await (await ctx.get(JobStore, {})).question({ id: at.job, ...said }, ctx);
				}),
		],
		[
			"it asks people to allow it more",
			(at) => asServer(async (ctx) => (await ctx.get(JobStore, {})).need({ id: at.job, kinds: ["push"] }, ctx)),
		],
	];
	const all: At[] = [];
	for (const _ of changes) all.push(await atWork());
	// Every other one changes before people are told, the rest after.
	await pass(19);
	for (const [i, [, change]] of changes.entries()) if (i % 2 === 0) await change(all[i]!);
	await pass(3);
	for (const [i, [what, change]] of changes.entries()) {
		const at = all[i]!;
		if (i % 2 === 0) assert.deepEqual(await told(at.job), [], what);
		else {
			const { request } = await one(at.job);
			await change(at);
			await look();
			assert.deepEqual(await told(at.job), [], what);
			assert.equal((await outcome(request)).kind, "closed", what);
		}
	}
	await pass(25);
	for (const [i, [what]] of changes.entries()) {
		assert.deepEqual(await told(all[i]!.job), [], what);
		assert.equal(await kept(all[i]!.job), undefined, what);
	}
});

it("doesn't count the time the machine slept, and tells nobody as it wakes", async () => {
	const at = await atWork();
	await pass(10);
	moved += 9 * 60 * MINUTE;
	await look();
	await pass(8);
	assert.deepEqual(await told(at.job), []);
	// A clock set back counts nothing either.
	moved -= 30 * MINUTE;
	await look();
	assert.deepEqual(await told(at.job), []);
	await pass(4);
	await one(at.job);
	await stop(at);
});

it("tells nobody anew after a restart, however often, and not of the time the server was down", async () => {
	const [asked, counting] = [await atWork(), await atWork()];
	await pass(15);
	await counting.go();
	await sleep(1_500);
	await pass(6);
	const { request } = await one(asked.job);
	for (let i = 0; i < 2; i++) {
		t = await t.restart(context);
		moved += 3 * 60 * MINUTE;
		await look();
		const now = await told(asked.job);
		assert.ok(now.length <= 1 && now.every((one) => one.request === request), "no second notice");
		assert.deepEqual(await told(counting.job), []);
	}
});

it("tells of it anew an hour after nobody answered for 12", async () => {
	const at = await atWork();
	await pass(21);
	const { request, raisedAt, expiresAt } = await one(at.job);
	assert.equal(expiresAt - raisedAt, 12 * 60 * MINUTE);
	moved += 12 * 60 * MINUTE + MINUTE;
	// Pi looks for what is over as another request comes.
	await agentAsks(t.host, boss, Question, { input: { question: "Which one?" }, why: "" }, context);
	while ((await outcome(request)).kind === "open") await sleep(50);
	assert.equal((await outcome(request)).kind, "expired");
	await look();
	assert.deepEqual(await told(at.job), []);
	assert.doesNotMatch(await transcript(at), /nothing new|Request status update/);
	await pass(62);
	assert.notEqual((await one(at.job)).request, request);
	await stop(at);
});

it("leaves the version before nothing to answer that outlives 12 hours, and has its own again after a way back", async () => {
	const before = join(versions, "before");
	await mkdir(before);
	const tar = join(versions, "before.tar");
	execFileSync("git", ["archive", "-o", tar, BEFORE], { cwd: ROOT });
	execFileSync("tar", ["-xf", tar, "-C", before]);
	await symlink(join(ROOT, "node_modules"), join(before, "node_modules"));
	const at = await atWork();
	await pass(21);
	const { request } = await one(at.job);

	await use(before);
	t = await t.restart(context);
	assert.deepEqual(await told(at.job), [], "nobody is asked what they can't answer");
	const old: typeof jobStore = await import(join(before, "jobs", "store.ts"));
	const stateThere = () =>
		asServer(
			async (ctx) => (await (await ctx.get(old.JobStore, {})).jobs.one.page({ id: at.job }, 1, ctx)).items[0]!.state,
		);
	while ((await stateThere()) === "running") await sleep(50);
	assert.equal(await stateThere(), "waiting");

	await use(ROOT);
	t = await t.restart(context);
	await look();
	await becomes(at.job, (row) => row.state === "running");
	assert.ok(
		(await told(at.job)).every((now) => now.request === request),
		"no second notice",
	);
	await stop(at);
	await look();
	assert.deepEqual(await told(at.job), []);
	assert.equal((await outcome(request)).kind, "closed");
	assert.deepEqual(t.errors, []);
});

it("lets the version before take the answer to what jobs ask, and closes what it left open after the way back", async () => {
	const older = join(versions, "older");
	await mkdir(older);
	const tar = join(versions, "older.tar");
	execFileSync("git", ["archive", "-o", tar, BEFORE_CLOSING], { cwd: ROOT });
	execFileSync("tar", ["-xf", tar, "-C", older]);
	await symlink(join(ROOT, "node_modules"), join(older, "node_modules"));
	const old: typeof jobStore = await import(join(older, "jobs", "store.ts"));
	const needs = (code: typeof jobStore, { job }: At) =>
		asServer(async (ctx) => (await ctx.get(code.JobStore, {})).need({ id: job, kinds: ["push"] }, ctx));
	const leave = (code: typeof jobStore, { job }: At) =>
		asServer(async (ctx) => (await (await ctx.get(code.JobStore, {})).leave.of.page({ id: job }, 1, ctx)).items[0]);
	const asked = async (code: typeof jobStore, at: At) => {
		await needs(code, at);
		for (let tries = 0; tries < 400; tries++) {
			const request = (await leave(code, at))?.open?.request;
			if (request != null) return request;
			await sleep(50);
		}
		assert.fail("nobody was asked");
	};
	const isOpen = async (request: string) => (await outcome(request)).kind === "open";
	const allowRow = (code: typeof jobStore, { job }: At) =>
		asServer(async (ctx) => {
			const by = { person: owner.person, name: "Owner", at: Date.now() as never };
			await (await ctx.get(code.JobStore, {})).allow({ id: job, kinds: ["push"], by }, ctx);
		});
	const [answered, onRow, stuck] = [await atWork(), await atWork(), await atWork()];
	const [first, second] = [
		await asked({ ...old, JobStore } as never, answered),
		await asked({ ...old, JobStore } as never, onRow),
	];

	await use(older);
	t = await t.restart(context);
	assert.deepEqual([await isOpen(first), await isOpen(second)], [true, true]);
	await asPerson(owner, async (ctx) =>
		withTicks(await ctx.get(Request, { request: first }), "respond")!.answer({ answer: {} }, ctx),
	);
	while ((await leave(old, answered))?.open != null) await sleep(50);
	assert.equal((await leave(old, answered))?.allowed.push?.person, owner.person);
	await allowRow(old, onRow);
	const third = await asked(old, stuck);
	await allowRow(old, stuck);

	await use(ROOT);
	t = await t.restart(context);
	for (let tries = 0; await isOpen(second); tries++) {
		assert.ok(tries < 200, "left open by the version before");
		await sleep(50);
	}
	assert.equal((await outcome(first)).kind, "resolved");
	// The server of the version before raised it: nobody can take it back, but a person can decline it.
	assert.equal(await isOpen(third), true);
	await asPerson(owner, async (ctx) =>
		withTicks(await ctx.get(Request, { request: third }), "respond")!.decline({}, ctx),
	);
	assert.equal(
		(await leave({ ...old, JobStore } as never, stuck))?.allowed.push?.person,
		owner.person,
		"still allowed",
	);
	for (const at of [answered, onRow, stuck]) await stop(at);
	assert.deepEqual(t.errors, []);
});
