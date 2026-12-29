// Last days beside the version before them: what a page or a worker of it, still open during a load, gets and writes, and the way
// back to it on the same data and here again. Needs git and the whole history.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, rm, symlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	type FolderPath,
	idOf,
	type PiRoamPrincipal,
	ThingsList,
	until,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { makeThing, makeWorkspace, OneThing, Things } from "@earendil-works/pi-roam/v1/server";
import { owner as machineOwner, testServer, within } from "@earendil-works/pi-roam/v1/testing";
import * as nowAbout from "../about/contract.ts";
import * as now from "../contract.ts";
import * as nowPrompt from "../src/prompt.ts";

type Call = Ctx<PiRoamPrincipal>;
type Code = { contract: typeof now; about: typeof nowAbout; prompt: typeof nowPrompt };
const HERE: Code = { contract: now, about: nowAbout, prompt: nowPrompt };
/** What ran before an entry could have a last day. */
const BEFORE = "473bb154f10fb5d6131065d1598258235a098ba5";
const ROOT = fileURLToPath(new URL("../", import.meta.url));
const [OVER, TILL] = ["2020-01-01", "2099-12-31"];
const fact = (text: string, day?: string) =>
	({ section: "facts", text, confidence: "high", ...(day !== undefined && { until: day }) }) as const;

it("keeps every last day beside the version before it, and over a return to it", { timeout: 170_000 }, async (test) => {
	const folder = await mkdtemp(join(tmpdir(), "bots-until-"));
	test.after(() => rm(folder, { recursive: true, force: true }));
	const [before, plugin, tar] = [join(folder, "before"), join(folder, "bots-roam"), join(folder, "before.tar")];
	await mkdir(before);
	execFileSync("git", ["archive", "-o", tar, BEFORE], { cwd: ROOT });
	execFileSync("tar", ["-xf", tar, "-C", before]);
	await symlink(join(ROOT, "node_modules"), join(before, "node_modules"));
	const old: Code = {
		contract: await import(join(before, "contract.ts")),
		about: await import(join(before, "about", "contract.ts")),
		prompt: await import(join(before, "src", "prompt.ts")),
	};
	const use = async (code: string) => {
		await rm(plugin, { force: true });
		await symlink(code, plugin);
	};
	await use(ROOT);
	let t = await testServer({ plugins: [plugin] }, context);
	test.after(() => t.close(context));
	const owner = await machineOwner(t, context);
	const by = { kind: "person", person: owner.person } as const;
	const asOwner = async <A>(act: (ctx: Call) => Promise<A>) => (await t.client(owner, context)).root(act, context);
	const path = join(t.home, "app");
	await mkdir(path);
	const { pi, project, bot, coordinator } = await t.host.root(async (ctx) => {
		const things = await ctx.get(Things, {});
		const pi = await things.pi({}, ctx);
		const machine = await until((await ctx.get(OneThing, { kind: ThisDevice.name })).thing, (id) => id !== "", ctx);
		const input = { machine, folder: path as FolderPath } as never;
		const project = (await makeWorkspace(things, Project, { workspace: pi, name: "App", input, by }, ctx)).workspace;
		const { list } = await ctx.get(ThingsList, { workspace: project, kind: now.BotKind.name, from: "" });
		const { rows } = await until(list, (all) => all.rows.length > 0, within("the bot", ctx));
		const goat = { workspace: pi, name: "Goat", input: {}, by };
		const coordinator = (await makeThing(things, now.CoordinatorKind, goat, ctx)).thing;
		return { pi, project, bot: idOf(now.BotKind, rows[0]!)!, coordinator };
	}, context);
	/** Each memory there is, as a page of `code` holds it. */
	const memories = {
		bot: async (code: Code, ctx: Call) =>
			withTicks(await ctx.get(code.contract.BotKind.contract, { workspace: project, thing: bot }), "edit")!,
		coordinator: async (code: Code, ctx: Call) =>
			withTicks(
				await ctx.get(code.contract.CoordinatorKind.contract, { workspace: pi, thing: coordinator }),
				"edit",
			)!,
		"about a person": async (code: Code, ctx: Call) => ctx.get(code.about.AboutMe, {}),
	};
	const all = Object.entries(memories);
	type Held = (typeof memories)["bot"];
	const change = (of: Held, code: Code, edit: now.MemoryEdit) =>
		asOwner(async (ctx) => (await of(code, ctx)).changeMemory(edit, ctx));
	const read = (of: Held, code: Code) => asOwner(async (ctx) => (await of(code, ctx)).memory.value);
	const seen = ({ entries }: { entries: readonly now.Entry[] }) => entries.map(({ text, until: day }) => [text, day]);
	const find = ({ entries }: { entries: readonly now.Entry[] }, text: string) => {
		const { id, rev } = entries.find((one) => one.text === text) ?? assert.fail(`no "${text}"`);
		return { id, rev };
	};

	const setDay = new Map<string, string>();
	for (const [name, each] of all) {
		const of = each as Held;
		const add = [fact("Prices are in cents."), fact("Closed.", OVER), fact("Ann is away.", TILL), fact("Sale.")];
		const { memory } = await change(of, HERE, { add });
		const dated = await change(of, HERE, { update: [{ ...find(memory, "Sale."), until: TILL }] });
		setDay.set(name, dated.change!);
		await change(of, HERE, { update: [{ ...find(dated.memory, "Sale."), text: "Big sale." }] });

		// A page of the version before, still open.
		const open = await read(of, old);
		assert.deepEqual(
			seen(open),
			[["Prices are in cents."], ["Ann is away."], ["Big sale."]].map(([text]) => [text, undefined]),
			`${name}: it gets what is in force`,
		);
		const there = await change(of, old, { update: [{ ...find(open, "Ann is away."), text: "Ann is off." }] });
		assert.deepEqual(seen(there.memory).length, 3);
		assert.deepEqual(
			seen(await read(of, HERE)),
			[
				["Prices are in cents.", undefined],
				["Closed.", OVER],
				["Ann is off.", TILL],
				["Big sale.", TILL],
			],
			`${name}: what it writes leaves the day`,
		);
		await asOwner(async (ctx) => (await of(old, ctx)).undoMemory({ change: there.change! }, ctx));
		const undone = await read(of, HERE);
		assert.deepEqual(seen(undone)[2], ["Ann is away.", TILL]);
	}
	assert.deepEqual(t.errors, []);

	await use(before);
	t = await t.restart(context);
	for (const [name, each] of all) {
		const of = each as Held;
		const memory = await read(of, old);
		assert.deepEqual(
			memory.entries.map(({ text }) => text),
			["Prices are in cents.", "Closed.", "Ann is away.", "Big sale."],
			`${name}: it opens all`,
		);
		assert.match(old.prompt.memoryText(memory, Date.now()), /Closed\./, "what has ended goes to its model again");
		await change(of, old, { update: [{ ...find(memory, "Ann is away."), text: "Ann is ill." }] });
		// An undo there takes the entry without its day for another one.
		await asOwner(async (ctx) => (await of(old, ctx)).undoMemory({ change: setDay.get(name)! }, ctx));
		const texts = (await read(of, old)).entries.map(({ text }) => text);
		assert.deepEqual(texts, ["Prices are in cents.", "Closed.", "Ann is ill.", "Big sale.", "Sale."]);
	}
	assert.deepEqual(t.errors, []);

	await use(ROOT);
	t = await t.restart(context);
	for (const [name, each] of all) {
		const of = each as Held;
		const back = [
			["Prices are in cents.", undefined],
			["Closed.", OVER],
			["Ann is ill.", TILL],
			["Big sale.", TILL],
		];
		const memory = await read(of, HERE);
		assert.deepEqual(seen(memory), back, `${name}: every day is there, and no entry twice`);
		assert.doesNotMatch(nowPrompt.memoryText(memory, Date.now()), /Closed\./);
		const changes = await asOwner(async (ctx) => (await of(HERE, ctx)).memoryChanges({}, ctx));
		assert.ok(
			changes.some(({ removed }) => removed.some(({ text }) => text === "Sale.")),
			"the text that isn't kept is still under Changes",
		);
		const { memory: next } = await change(of, HERE, { remove: [find(memory, "Prices are in cents.")] });
		assert.deepEqual(seen(next), back.slice(1), "nor after it is written again");
	}
	assert.deepEqual(t.errors, []);
});
