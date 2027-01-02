// A real server with plugins from git repositories on this machine, and coordinators on the test model. It uses nothing that
// came with updates/, so that the cases on it also run on an older version.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	idOf,
	type PiRoamPrincipal,
	type PluginSourceKey,
	Request,
	type RequestId,
	type SessionId,
	SessionRequests,
	sessionOf,
	ThingsList,
	until,
	uuidv7,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { makeThing, makeWorkspace, ServerRuntime, Things } from "@earendil-works/pi-roam/v1/server";
import { AgentConversation, AgentKind, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	callAnswer,
	ids,
	owner as machineOwner,
	type PagePerson,
	TEST_MODEL_PROVIDER,
	type TestServer,
	testModelProvider,
	testServer,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import { CoordinatorKind } from "../../contract.ts";
import { BotsStore } from "../../src/store.ts";

export type Call = Ctx<PiRoamPrincipal>;
const ROOT = fileURLToPath(new URL("../../", import.meta.url));
export const YES = "Merge and update";
export const NO = "Leave it";
export const UPDATE = "pi__control__plugins__update";
export const CALL = "beowulf.bots.call";

export const world = {} as { t: TestServer; owner: PagePerson; pi: WorkspaceId; root: string };
let made = 0;

export async function open(): Promise<void> {
	world.root = await mkdtemp(join(tmpdir(), "bots-updates-"));
	// Pi's own git reaches these repositories instead of GitHub.
	Object.assign(process.env, {
		GIT_CONFIG_COUNT: "1",
		GIT_CONFIG_KEY_0: `url.file://${world.root}/.insteadOf`,
		GIT_CONFIG_VALUE_0: "https://github.com/acme/",
	});
	const bots = join(world.root, "bots-roam");
	await symlink(ROOT, bots);
	world.t = await testServer({ plugins: [bots, TEST_MODEL_PROVIDER] }, context);
	world.owner = await machineOwner(world.t, context);
	world.pi = await asServer(async (ctx) => (await ctx.get(Things, {})).pi({}, ctx));
}
/** Has the next restart load this plugin from `commit`, or as it is here. */
export async function goTo(commit?: string): Promise<void> {
	const code = commit === undefined ? ROOT : join(world.root, commit);
	if (commit !== undefined) {
		await mkdir(code);
		execFileSync("tar", ["-xf", "-"], { cwd: code, input: execFileSync("git", ["archive", commit], GIT_OUT) });
		await symlink(join(ROOT, "node_modules"), join(code, "node_modules"));
	}
	const bots = join(world.root, "bots-roam");
	await rm(bots);
	await symlink(code, bots);
	await restart();
}
const GIT_OUT = { cwd: ROOT, maxBuffer: 1 << 28 };
export async function restart(): Promise<void> {
	world.t = await world.t.restart(context);
}
export async function close(): Promise<void> {
	await world.t?.close(context);
	await rm(world.root, { recursive: true, force: true });
}
export const asServer = <A>(act: (ctx: Call) => Promise<A>): Promise<A> => world.t.host.root(act as never, context);
export const asPerson = async <A>(who: PagePerson, act: (ctx: Call) => Promise<A>): Promise<A> =>
	(await world.t.client(who, context)).root(act, context);

export type Repository = { name: string; dir: string; source: PluginSourceKey; first: string };
const git = (dir: string, ...args: string[]) =>
	execFileSync("git", ["-c", "user.name=A", "-c", "user.email=a@example.com", ...args], {
		cwd: dir,
		encoding: "utf8",
	}).trim();

/** Commits `files` on top of `from`, on a branch of its own; answers the commit. */
export async function commit(
	{ dir }: Pick<Repository, "dir">,
	files: Record<string, string>,
	from = "main",
): Promise<string> {
	git(dir, "checkout", "-q", "-B", `work-${++made}`, from);
	for (const [name, text] of Object.entries(files)) await writeFile(join(dir, name), text);
	git(dir, "add", "-A");
	git(dir, "commit", "-q", "-m", `Change ${made}`);
	return git(dir, "rev-parse", "HEAD");
}
/** As a merge on GitHub: a new commit on main that has the files of `commit`. */
export function merge({ dir }: Pick<Repository, "dir">, work: string): string {
	git(dir, "checkout", "-q", "main");
	git(dir, "merge", "-q", "--no-ff", "-m", "Merge", work);
	return git(dir, "rev-parse", "HEAD");
}

/** A plugin of its own in a repository, installed from there. */
export async function installed(): Promise<Repository> {
	const name = `demo${++made}`;
	const dir = join(world.root, name);
	await mkdir(dir);
	git(dir, "init", "-q", "-b", "main");
	const manifest = { name: `acme.${name}`, version: "1.0.0", title: name, description: "A demo." };
	await writeFile(join(dir, "plugin.json"), JSON.stringify(manifest));
	await writeFile(
		join(dir, "server.ts"),
		'import { defineFacet } from "@earendil-works/pi-roam/v1";\nexport default defineFacet(() => {});\n',
	);
	git(dir, "add", "-A");
	git(dir, "commit", "-q", "-m", "First");
	const first = git(dir, "rev-parse", "HEAD");
	const { sources } = await runtime();
	const read = sources.request(`git:github.com/acme/${name}`, undefined);
	assert.ok(read.kind === "request", JSON.stringify(read));
	const staged = await sources.stage(read.request, undefined, context);
	assert.ok(staged.kind === "staged", JSON.stringify(staged));
	const { changes } = await sources.submit([{ kind: "add", staged, turnOn: [] }], context);
	assert.equal(changes[0]?.outcome.kind, "installed", JSON.stringify(changes));
	return { name, dir, source: read.source, first };
}
export const runtime = async () => (await world.t.host.registry(ServerRuntime, context)).value.plugins;
/** The commit that the server runs of it. */
export async function runs({ source }: Pick<Repository, "source">): Promise<string> {
	const { sources } = await runtime();
	const watch = (await sources.listed({ advance: () => {}, end: () => {} }, context))!;
	watch.detach();
	const listing = watch.value;
	assert.equal(listing.kind, "ready");
	const artifact = listing.kind === "ready" && listing.sources.find((one) => one.source === source)?.running;
	assert.ok(artifact && artifact.kind === "git");
	return artifact.commit;
}
export const fileOf = ({ dir }: Repository, name: string) => readFile(join(dir, name), "utf8");

/** A session on a model that answers `script` in turn, with a coordinator. */
export async function boss(...script: string[]): Promise<SessionId> {
	const { t, pi, owner } = world;
	const provider = await testModelProvider(t, { workspace: pi, by: owner, name: `Model ${++made}`, script }, context);
	const by = { kind: "person", person: owner.person } as const;
	return asServer(async (ctx) => {
		const things = await ctx.get(Things, {});
		const input = { model: { provider, model: ids.model("faux-1"), thinking: "off" } } as const;
		const name = `Boss ${made}`;
		const { workspace } = await makeWorkspace(things, SessionWorkspace, { workspace: pi, name, input, by }, ctx);
		const session = sessionOf(workspace);
		const { thing } = await makeThing(things, CoordinatorKind, { workspace: pi, name, input: {}, by }, ctx);
		const held = withTicks(await ctx.get(CoordinatorKind.contract, { workspace: pi, thing }), "edit")!;
		await held.takeOn({ session }, ctx);
		return session;
	});
}
export const pause = (session: SessionId) =>
	asServer(async (ctx) => {
		const { sessions } = await ctx.get(BotsStore, {});
		const thing = (await sessions.of.page({ session }, 1, ctx)).items[0]!.coordinator;
		const held = withTicks(await ctx.get(CoordinatorKind.contract, { workspace: world.pi, thing }), "edit")!;
		await held.pause({ paused: true }, ctx);
	});
async function mainOf(session: SessionId, ctx: Call) {
	const workspace = session as unknown as WorkspaceId;
	const { list } = await ctx.get(ThingsList, { workspace, kind: AgentKind.name, from: "" });
	const [row] = (await until(list, ({ rows }) => rows.length > 0, within("the agent", ctx))).rows;
	const agent = await ctx.get(AgentKind.contract, { workspace, thing: idOf(AgentKind, row!)! });
	const main = (await until(agent.main, (key) => key !== null, within("the conversation", ctx)))!;
	return ctx.get(AgentConversation, { session, conversation: main });
}
export const go = (session: SessionId) =>
	asPerson(world.owner, async (ctx) => {
		const feed = withTicks(await mainOf(session, ctx), "send")!;
		await feed.submit({ parts: ["Go."], whenBusy: "steer", requestId: uuidv7() } as never, ctx);
	});
export const transcript = (session: SessionId) =>
	asServer(async (ctx) => {
		const held = withTicks(await mainOf(session, ctx), "read")!;
		return JSON.stringify((await held.entries({ order: "ascending", limit: 100 } as never, ctx)).items);
	});

type Seen = { request: RequestId; type: string };
const openIn = (session: SessionId): Promise<Seen[]> =>
	world.t.host.root(
		async (ctx) => (await (await ctx.get(SessionRequests, { session })).page({ closed: false, limit: 50 }, ctx)).rows,
		context,
		{ principal: { kind: "worker", session } },
	) as Promise<Seen[]>;
/** Waits for the coordinator's question, or else for a held call. */
export async function asked(session: SessionId, isIt = (type: string) => type !== CALL): Promise<RequestId> {
	for (let tries = 0; tries < 600; tries++) {
		const one = (await openIn(session)).find(({ type }) => isIt(type));
		if (one !== undefined) return one.request;
		await sleep(50);
	}
	assert.fail(`nothing was asked: ${(await transcript(session)).slice(-3_000)}`);
}
/** What the session's calls ended in: the first held one, declined, or null where it came to its last word without one. */
export async function cardOr(session: SessionId, last = "Done."): Promise<string | null> {
	for (let tries = 0; tries < 1_200; tries++) {
		const card = (await openIn(session)).find(({ type }) => type === CALL);
		if (card !== undefined) {
			const { input } = (await asPerson(world.owner, async (ctx) =>
				(
					await ctx.get(Request, { request: card.request })
				).read!({}, ctx),
			)) as unknown as { input: { tool: string } };
			await respond(card.request, null);
			return input.tool;
		}
		if ((await transcript(session)).includes(last)) return null;
		await sleep(50);
	}
	assert.fail(`it never ended: ${(await transcript(session)).slice(-3_000)}`);
}
/** A request as the owner reads it. */
export const seen = (request: RequestId) =>
	asPerson(world.owner, async (ctx) => (await ctx.get(Request, { request })).read!({}, ctx));
/** Null: dismissed. */
export const respond = (request: RequestId, answer: object | null, who = world.owner) =>
	asPerson(who, async (ctx) => {
		const may = withTicks(await ctx.get(Request, { request }), "respond")!;
		await (answer === null ? may.decline({}, ctx) : may.answer({ answer: answer as never }, ctx));
	});

export const asks = (repository: Repository, to: string) =>
	callAnswer("codemode", {
		code: `return await tools.beowulf__bots__coordinator__ask_person(${JSON.stringify({
			...{ matter: repository.name, what: "Merge and update the plugin in Pi?", why: "It is tested." },
			choices: [YES, NO],
			updates: { yes: YES, plugins: [{ source: repository.source, commit: to }] },
		})})`,
	});
export const calls = (tool: string, args: object) =>
	callAnswer("codemode", { code: `return await tools.${tool}(${JSON.stringify(args)})` });
export const updates = ({ source }: Pick<Repository, "source">) => calls(UPDATE, { source });
