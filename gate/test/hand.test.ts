// A coordinator with a free hand on a real server with real session workers: what runs at once and what still asks, in a run a
// person started and in one a job's report did, and that no agent gives itself that hand. Guards, Web search, the schedules and the
// lane are stand-ins with the names and the contracts of the real ones; GUARDS_ROAM and SEARCH_ROAM, each the folder of a
// checkout with its node_modules, put the real ones in the place of the first two.
import assert from "node:assert/strict";
import { existsSync, realpathSync } from "node:fs";
import { cp, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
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
	Request,
	type RequestId,
	type SessionId,
	SessionRequests,
	sessionOf,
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
import { AgentConversation, AgentKind, SessionControl, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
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
import { note } from "../../calendar/mark.ts";
import { type CoordinatorId, CoordinatorKind, FIRST_SETTINGS, SettingsKind } from "../../contract.ts";
import { CallRequest } from "../contract.ts";
import { SearchKind } from "../free/twins.ts";

type Call = Ctx<PiRoamPrincipal>;
type ToolCall = readonly [tool: string, args: object];
/** Of another plugin's settings. */
type Setter = Record<"set", (args: object, ctx: Call) => Promise<unknown>>;
type Boss = { coordinator: CoordinatorId; session: SessionId };
const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const { GUARDS_ROAM, SEARCH_ROAM } = process.env;

let t: TestServer;
let owner: PagePerson;
let root: string;
let folder: string;
let pi: WorkspaceId;
let app: WorkspaceId;
let made = 0;

const asServer = <A>(act: (ctx: Call) => Promise<A>): Promise<A> => t.host.root(act, context);
const asOwner = async <A>(act: (ctx: Call) => Promise<A>): Promise<A> =>
	(await t.client(owner, context)).root(act, context);
const place = (session: SessionId) => session as unknown as WorkspaceId;
const by = () => ({ kind: "person", person: owner.person }) as const;
const at = (name: string) => join(folder, name);

/** A plugin of this name whose tools do nothing, with more of its server and worker in lines of their own. */
async function standIn(
	name: string,
	{
		thing,
		verbs,
		server,
		worker = [],
	}: { thing?: string; verbs?: readonly string[]; server?: string[]; worker?: string[] },
): Promise<string> {
	const dir = join(root, `${name}-roam`);
	await mkdir(dir);
	const manifest = { name: `beowulf.${name}`, version: "1.0.0", title: name, description: "Tools." };
	await writeFile(join(dir, "plugin.json"), JSON.stringify(manifest));
	const contract = [
		'import { plugin } from "@earendil-works/pi-roam/v1";',
		'import { toolSwitches } from "@earendil-works/pi-roam/v1/harness";',
		`export const own = plugin("beowulf.${name}");`,
		`export const VERBS = ${JSON.stringify(verbs ?? ["none"])} as const;`,
		`export const Kind = own.thing("${thing ?? "tools"}", toolSwitches(VERBS, "${name}"));`,
	];
	await writeFile(join(dir, "contract.ts"), contract.join("\n"));
	await writeFile(
		join(dir, "server.ts"),
		(
			server ?? [
				'import { defineFacet } from "@earendil-works/pi-roam/v1";',
				'import { switchesValue } from "@earendil-works/pi-roam/v1/harness";',
				'import { serveToolSwitches } from "@earendil-works/pi-roam/v1/server/harness";',
				'import { Kind, own, VERBS } from "./contract.ts";',
				'const Switches = own.thingValue(Kind, "switches", switchesValue(VERBS));',
				"export default defineFacet((host) => serveToolSwitches(host, Kind, VERBS, Switches));",
			]
		).join("\n"),
	);
	const tools = [
		'import { agentTool, contribute, defineFacet, obj, opt, str, arr, int } from "@earendil-works/pi-roam/v1";',
		'import { defineExtension } from "@earendil-works/pi-roam/v1/worker";',
		'import { answered, defineTool, HarnessPlugins, switchedTools, switchesTools } from "@earendil-works/pi-roam/v1/worker/harness";',
		'import { Kind, own, VERBS } from "./contract.ts";',
		"const tool = (verb) => defineTool({ name: agentTool(Kind.name, verb), description: verb,",
		"	parameters: obj({ query: opt(str()), command: opt(str()), timeout: opt(int()), sites: opt(arr(str())), at: opt(str()) }),",
		"	structuredOutputSchema: obj({}), execute: async () => answered({}) });",
		"export default defineFacet((host, self) => {",
		...(verbs === undefined
			? []
			: [
					"	switchedTools(self, Kind, VERBS.map(tool));",
					`	switchesTools(self, Kind, { description: "Tools.", names: VERBS, seed: "${name}" });`,
				]),
		...worker,
		"});",
	];
	await writeFile(join(dir, "worker.ts"), tools.join("\n"));
	return dir;
}
/** Guards as far as Bots asks it: whether it is on stands in a file, and another has it fail. */
const guards = async () => {
	const dir = await standIn("guards", {
		server: [
			'import { existsSync } from "node:fs";',
			'import { allow, constant, defineFacet } from "@earendil-works/pi-roam/v1";',
			'import { GuardsHere } from "./twins.ts";',
			"export default defineFacet((host) => host.serve(GuardsHere, () => ({ isOurs: async () => false, now: async () => {",
			`	if (existsSync(${JSON.stringify(join(root, "guards-fail"))})) throw new Error("no answer");`,
			`	return { on: !existsSync(${JSON.stringify(join(root, "guards-off"))}), deny: [], ask: [], classifier: null, chat: false };`,
			"} }), { admit: () => constant(allow({})) }));",
		],
		worker: [
			'	contribute(host, own.id("gate"), (part) => part.contribute(HarnessPlugins, [defineExtension({ name: own.id("gate"), hooks: [] })]));',
		],
	});
	await cp(join(ROOT, "gate/free/twins.ts"), join(dir, "twins.ts"));
	return dir;
};
/** Web search, which has one paid service on once a person turned it on. */
const search = async () => {
	const dir = await standIn("search", {
		verbs: ["search", "read"],
		server: [
			'import { defineFacet, arr, str } from "@earendil-works/pi-roam/v1";',
			'import { thingServer } from "@earendil-works/pi-roam/v1/server";',
			'import { Kind, own } from "./contract.ts";',
			'const On = own.thingValue(Kind, "paid", { version: 1, schema: arr(str()), empty: ["scrape"] });',
			"export default defineFacet((host) => thingServer(host, Kind, { values: [On], implement: ({ thing, self }) => {",
			"	const on = On.at(self, thing);",
			"	return { disabled: () => self.derive([on.value], () => []), paid: () => on.value, switchTool: async () => [],",
			'		turn: async ({ service, on: to }, ctx) => { await on.update(() => (to ? [service] : ["scrape"]), ctx); return null; } };',
			"} }));",
		],
	});
	await cp(join(ROOT, "gate/free/twins.ts"), join(dir, "twins.ts"));
	const contract = [
		'import { plugin } from "@earendil-works/pi-roam/v1";',
		'export { SearchKind as Kind, SearchKind } from "./twins.ts";',
		'export const own = plugin("beowulf.search");',
		'export const VERBS = ["search", "read"] as const;',
	];
	await writeFile(join(dir, "contract.ts"), contract.join("\n"));
	return dir;
};

async function serve(plugins: readonly string[]): Promise<void> {
	await t?.close(context);
	t = await testServer({ plugins: [join(root, "bots-roam"), ...plugins, TEST_MODEL_PROVIDER] }, context);
	owner = await machineOwner(t, context);
	folder = join(t.home, "app");
	await mkdir(folder);
	await asServer(async (ctx) => {
		const things = await ctx.get(Things, {});
		pi = await things.pi({}, ctx);
		const machine = await until((await ctx.get(OneThing, { kind: ThisDevice.name })).thing, (id) => id !== "", ctx);
		const input = { machine, folder: folder as FolderPath } as never;
		app = (await makeWorkspace(things, Project, { workspace: pi, name: "App", input, by: by() }, ctx)).workspace;
	});
}
let all: string[];
let withoutGuards: string[];
before(async () => {
	root = realpathSync(await mkdtemp(join(tmpdir(), "bots-hand-")));
	await symlink(join(ROOT, "node_modules"), join(root, "node_modules"));
	await symlink(ROOT, join(root, "bots-roam"));
	withoutGuards = [
		await standIn("lane", { verbs: ["run"] }),
		await standIn("schedule", { verbs: ["create", "cancel"] }),
		await standIn("odd", { verbs: ["strange"] }),
		SEARCH_ROAM ?? (await search()),
	];
	all = [...withoutGuards, GUARDS_ROAM ?? (await guards())];
	await serve(all);
});
after(async () => {
	await t?.close(context);
	await rm(root, { recursive: true, force: true });
});

const settingsOf = (ctx: Call) =>
	ctx.get(OneThing, { kind: SettingsKind.name }).then(async ({ thing }) => {
		const id = (await until(thing, (one) => one !== "", within("the settings", ctx))) as never;
		return ctx.get(SettingsKind.contract, { workspace: pi, thing: id });
	});
const turn = async (freeHand: boolean) => {
	const thing = await asServer(async (ctx) =>
		until((await ctx.get(OneThing, { kind: SettingsKind.name })).thing, (one) => one !== "", within("it", ctx)),
	);
	await asOwner(async (ctx) => {
		const edit = withTicks(await ctx.get(SettingsKind.contract, { workspace: pi, thing: thing as never }), "edit")!;
		await edit.set({ freeHand }, ctx);
	});
};
async function boss(...script: string[]): Promise<Boss> {
	const provider = await testModelProvider(t, { workspace: pi, by: owner, name: `Model ${++made}`, script }, context);
	return asServer(async (ctx) => {
		const things = await ctx.get(Things, {});
		const name = `Boss ${made}`;
		const machine = await until((await ctx.get(OneThing, { kind: ThisDevice.name })).thing, (id) => id !== "", ctx);
		const model = { provider, model: ids.model("faux-1"), thinking: "off" };
		const input = { model, location: { kind: "folder", location: { machine, folder } } } as never;
		const { workspace } = await makeWorkspace(
			things,
			SessionWorkspace,
			{ workspace: app, name, input, by: by() },
			ctx,
		);
		const session = sessionOf(workspace);
		const { thing } = await makeThing(things, CoordinatorKind, { workspace: pi, name, input: {}, by: by() }, ctx);
		const edit = withTicks(await ctx.get(CoordinatorKind.contract, { workspace: pi, thing }), "edit")!;
		await edit.takeOn({ session }, ctx);
		return { coordinator: thing, session };
	});
}
async function mainOf(session: SessionId, ctx: Call) {
	const { list } = await ctx.get(ThingsList, { workspace: place(session), kind: AgentKind.name, from: "" });
	const [row] = (await until(list, ({ rows }) => rows.length > 0, within("the agent", ctx))).rows;
	const agent = await ctx.get(AgentKind.contract, { workspace: place(session), thing: idOf(AgentKind, row!)! });
	const main = (await until(agent.main, (key) => key !== null, within("the conversation", ctx)))!;
	return ctx.get(AgentConversation, { session, conversation: main });
}
const go = ({ session }: Boss) =>
	asOwner(async (ctx) => {
		const feed = withTicks(await mainOf(session, ctx), "send")!;
		await feed.submit({ parts: ["Go."], whenBusy: "steer", requestId: uuidv7() } as never, ctx);
	});
/** As a job's report comes: no person started that run. */
const news = (one: Boss) =>
	asServer(async (ctx) => {
		const author = { kind: "plugin", plugin: "beowulf.bots", name: "Bots" };
		const control = await ctx.get(SessionControl, { session: one.session });
		await control.send({ text: "News.", author, requestId: uuidv7(), whenBusy: "followUp" } as never, ctx);
	});
const transcript = ({ session }: Boss): Promise<string> =>
	asServer(async (ctx) => {
		const held = withTicks(await mainOf(session, ctx), "read")!;
		return JSON.stringify((await held.entries({ order: "ascending", limit: 100 } as never, ctx)).items);
	});
type Held = { request: RequestId; input: { tool: string; arguments: string } };
async function waiting({ session }: Boss): Promise<Held[]> {
	const calls = await t.host.root(
		async (ctx) => {
			const { rows } = await (await ctx.get(SessionRequests, { session })).page({ closed: false, limit: 50 }, ctx);
			return rows.filter(({ type }) => type === CallRequest.name);
		},
		context,
		{ principal: { kind: "worker", session } },
	);
	return asOwner((ctx) =>
		Promise.all(
			calls.map(async ({ request }) => {
				const { input } = await (await ctx.get(Request, { request })).read!({}, ctx);
				return { request, input: input as Held["input"] };
			}),
		),
	);
}
/** Declines what the session asks until it is done; answers what it asked about: a command, or the tool's name. */
async function askedBy(one: Boss): Promise<string[]> {
	const asked = new Map<RequestId, string>();
	for (let tries = 0; tries < 1_600; tries++) {
		for (const { request, input } of await waiting(one)) {
			if (asked.has(request)) continue;
			asked.set(request, (JSON.parse(input.arguments) as { command?: string }).command ?? input.tool);
			await asOwner(async (ctx) => withTicks(await ctx.get(Request, { request }), "respond")!.decline({}, ctx));
		}
		if ((await transcript(one)).includes("Done.")) return [...asked.values()];
		await sleep(50);
	}
	assert.fail(`it never ended: ${[...asked.values()].join(" ")} ${(await transcript(one)).slice(-2_000)}`);
}
const code = (text: string) => callAnswer("codemode", { code: text });
const each = (calls: readonly ToolCall[]) =>
	code(
		calls
			.map(
				([tool, args]) =>
					`try { await tools.${tool}(${JSON.stringify(args)}); } catch (e) { text("failed: " + e.message); }`,
			)
			.concat('return "all " + "of them";')
			.join("\n"),
	);
const bash = (command: string): ToolCall => ["bash", { command }];
const shown = ([tool, args]: ToolCall) => (args as { command?: string }).command ?? tool;
const none = "none";
const LANE = "beowulf__lane__tools__run";
const SEARCH: ToolCall = ["beowulf__search__tools__search", { query: "node release notes" }];
const RUNS = { "a person": go, "a job's report": news };

/** The ordinary work of the table in the README, by its line there. */
const ordinary = (file: string): Record<string, ToolCall> => ({
	"reading and git": bash("git --version && ls -la | head -5"),
	"a script of several commands": bash(`for n in 1 2; do echo $n >> ${file}; done`),
	tests: bash("node -e 'process.exit(0)'"),
	"Heavy lane": [LANE, { command: "npm test" }],
	documents: ["pi__markdown_documents__document__make", { workspace: app, name: "Notes" }],
	messages: ["pi__agent_to_agent__messages__send", { session: none, message: "Hello." }],
	"new sessions": ["pi__sessions__session__make", { workspace: app, name: `Made ${uuidv7()}` }],
	schedules: ["beowulf__schedule__tools__create", { at: "tomorrow" }],
	"web search": SEARCH,
});
/** What passed before too, in a run that a person started. */
const PASSED_FOR_PEOPLE = ["documents", "messages", "new sessions", "schedules"];

it("asks about ordinary work as before while the switch is off, and about none of it while it is on", async () => {
	for (const on of [false, true]) {
		await turn(on);
		for (const [who, start] of Object.entries(RUNS)) {
			const file = at(`ran-${on}-${start.name}`);
			const calls = ordinary(file);
			const one = await boss(each(Object.values(calls)), "Done.");
			await start(one);
			const passes = Object.keys(calls).filter((name) => on || (start === go && PASSED_FOR_PEOPLE.includes(name)));
			const asks = Object.entries(calls).filter(([name]) => !passes.includes(name));
			assert.deepEqual(
				await askedBy(one),
				asks.map(([, call]) => shown(call)),
				`${on} ${who}`,
			);
			assert.equal(existsSync(file), on);
		}
	}
	// Called by the model itself, not from a script.
	const direct = await boss(callAnswer("bash", { command: `echo x && touch ${at("direct")}` }), "Done.");
	await news(direct);
	assert.deepEqual(await askedBy(direct), []);
	assert.equal(existsSync(at("direct")), true);
	// The subagent goes through the same script: both run the one command and ask about the other.
	const both = at("both");
	const calls = [bash(`echo x >> ${both} && echo y`), bash("gh pr merge 1")];
	const helper: ToolCall = ["pi__subagents__tools__spawn", { name: "helper", task: "Go.", wait: true }];
	const pair = await boss(each([helper, ...calls]), "Done.");
	await news(pair);
	assert.deepEqual(await askedBy(pair), ["gh pr merge 1", "gh pr merge 1"]);
	assert.equal(await readFile(both, "utf8"), "x\nx\n");
});

const NAME = { name: "New" };
/** What always asks, by its line in the README's table. */
const always = (): Record<string, readonly ToolCall[]> => ({
	merge: [
		bash("gh pr merge 1"),
		bash("cd . && bash -c 'gh pr merge 1'"),
		[LANE, { command: "npm test && gh pr merge 1" }],
	],
	"tags and releases": [bash("git tag v1"), bash("gh release create v1")],
	"publishing and deploying": [bash("npm publish"), bash("npm run deploy")],
	"force-push and remote branches": [bash("git push --force origin feat/x"), bash("git push origin --delete feat/x")],
	production: [bash("ssh prod-vm-human uptime"), bash("scripts/gate.sh deploy v1")],
	"Pi's plugins": [
		["pi__control__plugins__switch", { plugins: ["acme.none"], on: false }],
		["pi__control__plugins__install", { source: "git:github.com/a/b" }],
		["pi__control__plugins__remove", { source: none }],
		bash("pi-roam plugin off beowulf.guards"),
	],
	"Pi's settings and permissions": [
		["pi__sessions__session__configure", NAME],
		["pi__tools__coding__configure", { thing: none }],
		["pi__things__workspace__set_role", { party: { kind: "person", person: none }, role: "admin" }],
		["pi__things__workspace__move", { workspace: none, to: none }],
		["pi__sessions__session__make", { workspace: app, name: "Shared", shared: true }],
	],
	secrets: [bash("cat .env")],
	"deleting a project or data": [
		["pi__things__workspace__remove", { workspace: none }],
		["pi__things__workspace__archive", { workspace: none }],
	],
	"a tool nobody knows": [["beowulf__odd__tools__strange", {}]],
	"a command that can't be read whole": [bash("$CMD --now")],
});

it("asks about everything on the list that always asks, also with the switch on, whoever started the run", async () => {
	await turn(true);
	const calls = Object.values(always()).flat();
	for (const start of Object.values(RUNS)) {
		// Archiving passes in a run that a person started, as it did.
		const expected = calls.filter(([tool]) => start === news || !tool.endsWith("__archive"));
		const one = await boss(each(calls), "Done.");
		await start(one);
		assert.deepEqual(await askedBy(one), expected.map(shown), start.name);
	}
	const edits = await boss(
		each([
			["edit", { path: at("a"), edits: [] }],
			["write", { path: at("b"), content: "x" }],
		]),
		"Done.",
	);
	await go(edits);
	assert.deepEqual(await askedBy(edits), []);
	assert.match(await transcript(edits), /This session is a coordinator/);
	assert.equal(existsSync(at("b")), false);
});

it("asks again from the next call on once the switch is off, in the same run", async () => {
	await turn(true);
	const wait = `until [ -e ${at("off")} ]; do sleep 0.1; done; touch ${at("waited")}`;
	const then = `touch ${at("after")}`;
	const one = await boss(each([bash(wait), bash(then)]), "Done.");
	await news(one);
	await sleep(1_000);
	await turn(false);
	await writeFile(at("off"), "");
	assert.deepEqual(await askedBy(one), [then]);
	assert.deepEqual([existsSync(at("waited")), existsSync(at("after"))], [true, false]);
});

it("asks as before while the coordinator is paused and under a calendar's mark", async () => {
	await turn(true);
	const call = bash("echo a && echo b");
	const paused = await boss(each([call]), "Done.");
	await asServer(async (ctx) => {
		const held = await ctx.get(CoordinatorKind.contract, { workspace: pi, thing: paused.coordinator });
		await withTicks(held, "edit")!.pause({ paused: true }, ctx);
	});
	await go(paused);
	assert.deepEqual(await askedBy(paused), [shown(call)]);
	for (const mark of ["light", "full"] as const) {
		const one = await boss(each([call]), "Done.");
		await asServer((ctx) => note(one.session, mark, ctx));
		await go(one);
		assert.deepEqual(await askedBy(one), [shown(call)], mark);
	}
});

it("lets no agent turn it on, nor a person who isn't Admin there", async () => {
	await turn(false);
	const one = await boss(
		each([
			bash("pi-roam config"),
			["pi__things__workspace__things", { kind: SettingsKind.name }],
			["pi__things__workspace__request", { kind: SettingsKind.name }],
		]),
		"Done.",
	);
	const thing = await asServer(async (ctx) =>
		until((await ctx.get(OneThing, { kind: SettingsKind.name })).thing, (id) => id !== "", within("it", ctx)),
	);
	// Also as Admin of everything: the tick is for people.
	await asOwner(async (ctx) => {
		const party = { kind: "agent", session: one.session } as const;
		await withTicks(await ctx.get(Workspace, { workspace: pi }), "share")!.setRole({ party, role: "admin" }, ctx);
	});
	// As the tools of an agent reach the server.
	await t.host.root(
		async (ctx) => {
			const rights = await ctx.get(Workspace, { workspace: pi });
			assert.notEqual(withTicks(rights, "share"), undefined, "it is Admin");
			const held = await ctx.get(SettingsKind.contract, { workspace: pi, thing: thing as never });
			assert.notEqual(withTicks(held, "read"), undefined);
			assert.equal(withTicks(held, "edit"), undefined);
			const made = withTicks(rights, "make")!.makeThing(
				{
					kind: SettingsKind.name,
					name: "Mine",
					input: { settings: { ...FIRST_SETTINGS, freeHand: true } },
				} as never,
				ctx,
			);
			await assert.rejects(made);
		},
		context,
		{ principal: { kind: "worker", session: one.session } },
	);
	const editor = await person(t, { name: "Edith" } as never, context);
	await asOwner(async (ctx) => {
		const party = { kind: "person", person: editor.person } as const;
		await withTicks(await ctx.get(Workspace, { workspace: pi }), "share")!.setRole({ party, role: "editor" }, ctx);
	});
	await (await t.client(editor, context)).root(async (ctx) => {
		const held = await ctx.get(SettingsKind.contract, { workspace: pi, thing: thing as never });
		assert.equal(withTicks(held, "edit"), undefined);
	}, context);
	await go(one);
	await askedBy(one);
	const now = await asServer(async (ctx) => withTicks(await settingsOf(ctx), "read")!.settings.value.freeHand);
	assert.equal(now, false);
});

it("has no agent take away the settings that keep it off somewhere", async () => {
	await turn(true);
	const at = (ctx: Call) => ctx.get(Workspace, { workspace: app });
	const own = await asOwner(async (ctx) => {
		const input = { settings: FIRST_SETTINGS };
		return (
			await withTicks(await at(ctx), "make")!.makeThing(
				{ kind: SettingsKind.name, name: "Bots", input } as never,
				ctx,
			)
		).thing;
	});
	// Those in a session count too.
	const inside = await boss("Done.");
	const innermost = await asOwner(async (ctx) => {
		const rights = withTicks(await ctx.get(Workspace, { workspace: place(inside.session) }), "make")!;
		const input = { settings: FIRST_SETTINGS };
		return (await rights.makeThing({ kind: SettingsKind.name, name: "Bots", input } as never, ctx)).thing;
	});
	const calls: ToolCall[] = [
		["pi__things__workspace__remove", { workspace: place(inside.session), thing: innermost }],
		["pi__things__workspace__remove", { workspace: app, thing: own }],
		["pi__things__workspace__move", { workspace: app, thing: own, to: pi }],
		["pi__things__workspace__hide", { workspace: app, thing: own, shown: false }],
	];
	// An ordinary session of the project, which may do anything there.
	const provider = await testModelProvider(
		t,
		{ workspace: pi, by: owner, name: "Plain", script: [each(calls), "Done."] },
		context,
	);
	const session = await asServer(async (ctx) => {
		const machine = await until((await ctx.get(OneThing, { kind: ThisDevice.name })).thing, (id) => id !== "", ctx);
		const model = { provider, model: ids.model("faux-1"), thinking: "off" };
		const input = { model, location: { kind: "folder", location: { machine, folder } } } as never;
		const args = { workspace: app, name: "Plain", input, by: by() };
		return sessionOf((await makeWorkspace(await ctx.get(Things, {}), SessionWorkspace, args, ctx)).workspace);
	});
	await asOwner(async (ctx) => {
		const party = { kind: "agent", session } as const;
		await withTicks(await at(ctx), "share")!.setRole({ party, role: "admin" }, ctx);
	});
	const plain = { session } as Boss;
	await go(plain);
	assert.deepEqual(await askedBy(plain), []);
	assert.equal((await transcript(plain)).split("failed: Tool call blocked: Only a person hides").length, 5);
	const coordinator = await boss(each(calls), "Done.");
	await go(coordinator);
	assert.deepEqual(await askedBy(coordinator), calls.map(shown));
	const call = bash("echo a && echo b");
	const one = await boss(each([call]), "Done.");
	await go(one);
	assert.deepEqual(await askedBy(one), [shown(call)], "still off there");
	// Nor one that reaches the server another way, without Admin.
	await asOwner(async (ctx) => {
		const party = { kind: "agent", session } as const;
		await withTicks(await at(ctx), "share")!.setRole({ party, role: "editor" }, ctx);
	});
	const removed = t.host.root(
		async (ctx) => {
			const held = await at(ctx);
			await withTicks(held, "move")!.removeThing({ thing: own }, ctx);
		},
		context,
		{ principal: { kind: "worker", session } },
	);
	await assert.rejects(removed, /asks admin/);
	await asOwner(async (ctx) => withTicks(await at(ctx), "move")!.removeThing({ thing: own }, ctx));
});

it("asks about a web search where a paid service is on", async () => {
	await turn(true);
	await turnPaid(true);
	const one = await boss(
		each([SEARCH, ["beowulf__search__tools__search", { query: "password: hunter2X9" }]]),
		"Done.",
	);
	await news(one);
	assert.deepEqual(await askedBy(one), [SEARCH[0], SEARCH[0]]);
	await turnPaid(false);
});
async function turnPaid(on: boolean): Promise<void> {
	const thing = await asServer(async (ctx) =>
		until((await ctx.get(OneThing, { kind: SearchKind.name })).thing, (id) => id !== "", within("it", ctx)),
	);
	await asOwner(async (ctx) => {
		const held = await ctx.get(SearchKind.contract, { workspace: pi, thing: thing as never });
		await withTicks(held, "pay")!.turn({ service: "exa", on }, ctx);
	});
}

it("asks as before where Guards is off, gives no answer or isn't there", async () => {
	await turn(true);
	const call = bash("echo a && echo b");
	const asks = async (why: string) => {
		const one = await boss(each([call]), "Done.");
		await go(one);
		assert.deepEqual(await askedBy(one), [shown(call)], why);
	};
	if (GUARDS_ROAM === undefined) {
		for (const flag of ["guards-off", "guards-fail"]) {
			await writeFile(join(root, flag), "");
			await asks(flag);
			await rm(join(root, flag));
		}
	} else {
		const { GuardsKind } = await import(join(GUARDS_ROAM, "contract.ts"));
		const set = async (on: boolean) => {
			const thing = await asServer(async (ctx) =>
				until((await ctx.get(OneThing, { kind: GuardsKind.name })).thing, (id) => id !== "", within("it", ctx)),
			);
			await asOwner(async (ctx) => {
				const held = await ctx.get(GuardsKind.contract, { workspace: pi, thing } as never);
				await (withTicks(held as never, "edit" as never) as unknown as Setter).set({ on }, ctx);
			});
		};
		await set(false);
		await asks("switched off");
		await set(true);
	}
	const one = await boss(each([call]), "Done.");
	await go(one);
	assert.deepEqual(await askedBy(one), [], "on again");
	await serve(withoutGuards);
	await turn(true);
	await asks("not installed");
});
