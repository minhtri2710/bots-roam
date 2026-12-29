// A pause and "Stop all work" skip what the Schedule plugin sends, in a coordinator's session and a project's. With that plugin's
// own code, copied, where SCHEDULE_ROAM names its folder; else with a stand-in of its name, and each case says so. Time passes
// by moving `Date.now` while the worker is stopped.
import assert from "node:assert/strict";
import { cp, mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { after, before, it, type TestContext } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	type FolderPath,
	idOf,
	type PiRoamPrincipal,
	type PluginName,
	type SessionId,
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
import {
	owner as machineOwner,
	type PagePerson,
	TEST_MODEL_PROVIDER,
	type TestHarness,
	type TestServer,
	testHarness,
	testServer,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import {
	fauxAssistantMessage,
	fauxToolCall,
	type Message,
	ROOT_CONVERSATION_ID,
} from "@earendil-works/pi-roam/v1/worker";
import { BotKind, type CoordinatorId, CoordinatorKind } from "../../contract.ts";
import { SkippedEntry, StopAll } from "../contract.ts";

type Call = Ctx<PiRoamPrincipal>;
const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const FROM = process.env.SCHEDULE_ROAM;
const MINUTE = 60_000;
const realNow = Date.now;

let folder: string;
let t: TestServer;
let h: TestHarness;
let owner: PagePerson;
let pi: WorkspaceId;
let coordinator: CoordinatorId;
/** What the model was asked, one text for each request. */
let got: string[] = [];

const asOwner = async <A>(act: (ctx: Call) => Promise<A>): Promise<A> =>
	(await t.client(owner, context)).root(act, context);
const boss = (ctx: Call) => ctx.get(CoordinatorKind.contract, { workspace: pi, thing: coordinator });
const plans = () => join(folder, "plans.json");

/** Sends as Schedule does, at a worker's start and only what is due: every ten minutes, twice. */
const standIn = () => `
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { BACKGROUND_CONTEXT as context, contribute, defineFacet, plugin, until } from "@earendil-works/pi-roam/v1";
import { SessionHarness } from "@earendil-works/pi-roam/v1/worker/harness";
const PLANS = ${JSON.stringify(plans())};
const author = { kind: "plugin", plugin: "beowulf.schedule", name: "Schedule" };
export default defineFacet((host) =>
	contribute(host, plugin("beowulf.schedule").id("stand-in"), (part) => {
		const harness = part.registry(SessionHarness);
		void (async () => {
			const open = await until(harness, (one) => one !== undefined, context);
			const all = existsSync(PLANS) ? JSON.parse(readFileSync(PLANS, "utf8")) : [];
			for (const one of all) {
				if (one.fires === 2 || one.nextAt > Date.now()) continue;
				one.fires++;
				while (one.nextAt <= Date.now()) one.nextAt += 600000;
				writeFileSync(PLANS, JSON.stringify(all));
				const text = \`[scheduled \${one.id} \${one.fires}/2] \${one.prompt}\`;
				await open.submit(undefined, { text, author, requestId: \`\${one.id}:\${one.fires}\`, whenBusy: "followUp" }, context);
			}
		})();
	}),
);
`;

before(async () => {
	folder = await mkdtemp(join(tmpdir(), "bots-schedule-"));
	const schedule = join(folder, "schedule-roam");
	if (FROM === undefined) {
		await mkdir(schedule);
		const manifest = { name: "beowulf.schedule", version: "1.0.0", title: "Schedule", description: "A stand-in." };
		await writeFile(join(schedule, "plugin.json"), JSON.stringify(manifest));
		await writeFile(join(schedule, "package.json"), JSON.stringify({ name: "schedule", type: "module" }));
		await writeFile(join(schedule, "worker.ts"), standIn());
	} else {
		const isCode = (path: string) => !["node_modules", ".git"].includes(basename(path));
		await cp(FROM, schedule, { recursive: true, filter: isCode });
	}
	await symlink(join(ROOT, "node_modules"), join(schedule, "node_modules"));
	t = await testServer({ plugins: [ROOT, schedule, TEST_MODEL_PROVIDER] }, context);
	owner = await machineOwner(t, context);
	h = await testHarness(t, { plugins: [ROOT, schedule] }, context);
	await t.host.root(async (ctx) => {
		const things = await ctx.get(Things, {});
		pi = await things.pi({}, ctx);
		const args = { workspace: pi, name: "Goat", input: {}, by: { kind: "person", person: owner.person } } as const;
		coordinator = (await makeThing(things, CoordinatorKind, args, ctx)).thing;
		await withTicks(await boss(ctx), "edit")!.takeOn({ session: h.workspace as unknown as SessionId }, ctx);
	}, context);
	await h.held(coordinator as never, () => true, context);
});
after(async () => {
	Date.now = realNow;
	await h?.close(context);
	await t?.close(context);
	await rm(folder, { recursive: true, force: true });
});

/** Sends it as typed in the chat: the gate goes by the id, and `h.ask` gives it another. */
async function types(text: string) {
	const author = { kind: "person", person: owner.person, name: owner.name } as const;
	const { durable, submit } = await h.harness(context);
	const id = await submit(undefined, { text, requestId: `sessions:${uuidv7()}`, author }, context);
	return (await durable.submission(id, context))!.wait(context);
}

/** A person asks for a reminder every ten minutes, twice; its id. */
async function schedule(prompt: string): Promise<string> {
	if (FROM === undefined) {
		const id = uuidv7();
		await writeFile(plans(), JSON.stringify([{ id, prompt, fires: 0, nextAt: Date.now() + 10 * MINUTE }]));
		return id;
	}
	const args = JSON.stringify({ every: "10m", maxIterations: 2, prompt });
	const code = `return await tools.beowulf__schedule__tools__create(${args})`;
	h.respond([
		fauxAssistantMessage([fauxToolCall("codemode", { code })], { stopReason: "toolUse" }),
		fauxAssistantMessage("ok"),
	]);
	await types("Remind me.");
	const { text, isError } = h.results().at(-1)!;
	assert.equal(isError, false, text);
	return /"id":\s*"(\w+)"/.exec(text)![1]!;
}

function listen(): void {
	got = [];
	const answer = ({ messages }: { messages: readonly Message[] }) => {
		got.push(JSON.stringify(messages));
		return fauxAssistantMessage("done");
	};
	h.respond([answer, answer, answer, answer] as never);
}

/** Stops the worker, lets ten minutes pass, starts it again, and gives a run the time to start. */
async function due(): Promise<void> {
	listen();
	const now = Date.now;
	Date.now = () => now() + 10.5 * MINUTE;
	await h.restart(context);
	await h.harness(context);
	await sleep(1_500);
}

/** Of the chat's entries: whether the prompt is there, and right below it the line that it was skipped. */
async function showsSkipped(prompt: string): Promise<boolean> {
	const { durable } = await h.harness(context);
	const main = (await durable.conversation(ROOT_CONVERSATION_ID, context))!;
	const { items } = await main.entries({ order: "descending" }, 100, undefined, context);
	const at = items.findIndex((one) => JSON.stringify(one.model ?? "").includes(prompt));
	const line = items
		.slice(0, Math.max(at, 0))
		.find((one) => SkippedEntry.is(one) && one.edits?.[0]?.target === items[at]!.id);
	// Pi's page gets an entry with edits only where it has a `model` too.
	return line?.model?.length === 0;
}

/** `pause` skips the first time and lets a person's message through; after `resume` nothing comes late, and the next time runs. */
async function skips(test: TestContext, pause: () => Promise<unknown>, resume: () => Promise<unknown>): Promise<void> {
	if (FROM === undefined) test.diagnostic("with a stand-in for the Schedule plugin: SCHEDULE_ROAM isn't set");
	const id = await schedule("look at the deploy");
	const [first, second] = [`[scheduled ${id} 1/2]`, `[scheduled ${id} 2/2]`];
	await pause();
	await due();
	assert.equal(got.length, 0, "the model isn't asked");
	assert.ok(await showsSkipped(first), "people see that it was skipped");
	assert.equal((await types("Are you there?")).status, "done");
	assert.equal(got.length, 1);
	assert.ok(got[0]!.includes("Are you there?"));
	assert.ok(!got[0]!.includes(first), "nor does it read the prompt later");
	listen();
	await resume();
	await sleep(500);
	assert.equal(got.length, 0, "nothing comes late");
	await due();
	assert.equal(got.length, 1);
	assert.ok(got[0]!.includes(second) && !got[0]!.includes(first), "also after a restart");
}

const pauseBoss = (paused: boolean) =>
	asOwner(async (ctx) => {
		const goat = await boss(ctx);
		await withTicks(goat, "edit")!.pause({ paused }, ctx);
	});

it("skips a schedule after Stop all work, until Go on", async (test) => {
	const stop = (what: "stop" | "goOn") =>
		asOwner(async (ctx) => {
			await (await ctx.get(StopAll, {}))[what](ctx);
			const { paused } = withTicks(await boss(ctx), "read")!;
			await until(paused, (now) => now === (what === "stop"), within(what, ctx));
		});
	await skips(
		test,
		() => stop("stop"),
		() => stop("goOn"),
	);
});

it("skips a schedule while its coordinator is paused", async (test) => {
	await skips(
		test,
		() => pauseBoss(true),
		() => pauseBoss(false),
	);
});

it("answers a person's message that waits behind a skipped schedule", async () => {
	await pauseBoss(true);
	listen();
	const { durable, submit } = await h.harness(context);
	const author = { kind: "plugin", plugin: "beowulf.schedule" as PluginName, name: "Schedule" } as const;
	const sent = submit(undefined, { text: "[scheduled x] tick", requestId: "tick", author }, context);
	const typed = types("And me?");
	assert.equal((await typed).status, "done");
	assert.equal((await (await durable.submission(await sent, context))!.status(context)).status, "unanswered");
	assert.equal(got.length, 1);
	assert.ok(got[0]!.includes("And me?") && !got[0]!.includes("[scheduled x]"));
	await pauseBoss(false);
});

it("skips a schedule in a project's session while the project's bot is paused", async (test) => {
	const by = { kind: "person", person: owner.person } as const;
	const at = join(t.home, "App");
	await mkdir(at);
	const { app, bot } = await t.host.root(async (ctx) => {
		const things = await ctx.get(Things, {});
		const machine = await until((await ctx.get(OneThing, { kind: ThisDevice.name })).thing, (id) => id !== "", ctx);
		const input = { machine, folder: at as FolderPath } as never;
		const app = (await makeWorkspace(things, Project, { workspace: pi, name: "App", input, by }, ctx)).workspace;
		const { list } = await ctx.get(ThingsList, { workspace: app, kind: BotKind.name, from: "" });
		const [row] = (await until(list, ({ rows }) => rows.length > 0, within("the bot", ctx))).rows;
		return { app, bot: idOf(BotKind, row!)! };
	}, context);
	await asOwner(async (ctx) => {
		await withTicks(await boss(ctx), "edit")!.letGo({ session: h.workspace as unknown as SessionId }, ctx);
		const here = withTicks(await ctx.get(Workspace, { workspace: pi }), "move")!;
		await here.moveWorkspace({ workspace: h.workspace, to: app }, ctx);
	});
	await h.held(bot as never, () => true, context);
	const pause = (paused: boolean) =>
		asOwner(async (ctx) =>
			withTicks(await ctx.get(BotKind.contract, { workspace: app, thing: bot }), "edit")!.pause({ paused }, ctx),
		);
	await skips(
		test,
		() => pause(true),
		() => pause(false),
	);
});
