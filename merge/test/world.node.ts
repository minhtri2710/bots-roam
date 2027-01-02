// A job with a worktree, a branch and a pull request on the made-up GitHub, on a real server with real session workers.
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	type FolderPath,
	idOf,
	type PiRoamPrincipal,
	type SessionId,
	sessionOf,
	ThingsList,
	until,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { makeThing, makeWorkspace, OneThing, Things } from "@earendil-works/pi-roam/v1/server";
import { AgentKind, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	callAnswer,
	ids,
	type PagePerson,
	type TestServer,
	testModelProvider,
} from "@earendil-works/pi-roam/v1/testing";
import { type BotId, BotKind, CoordinatorKind } from "../../contract.ts";
import { JobStore } from "../../jobs/store.ts";
import { isGoing, JobMerge, type Landing, type MergeRun, Merging } from "../contract.ts";
import { MergeStore } from "../store.ts";
import { git, type Hub, put } from "./shop.node.ts";

export type Call = Ctx<PiRoamPrincipal>;
export const PASS = callAnswer("verdict", {
	outcome: "no_blocker",
	findings: "Read cart.js and its test: the total is right.",
});
/** A suite as people set it: it runs what the commit holds. */
export const SUITE = "node --test";
export const FILES = {
	"cart.js": "exports.total = (a, b) => a - b;\n",
	"cart.test.js":
		'const { test } = require("node:test");\nconst assert = require("node:assert");\ntest("total", () => assert.equal(require("./cart.js").total(2, 2), 0));\n',
};
export const FIXED = {
	"cart.js": "exports.total = (a, b) => a + b;\n",
	"cart.test.js":
		'const { test } = require("node:test");\nconst assert = require("node:assert");\ntest("total", () => assert.equal(require("./cart.js").total(2, 2), 4));\n',
};

export type Shop = Awaited<ReturnType<ReturnType<typeof world>["shop"]>>;
export type Job = Awaited<ReturnType<ReturnType<typeof world>["job"]>>;

export function world(server: () => TestServer, owner: () => PagePerson, hub: () => Hub) {
	let made = 0;
	const asServer = <A>(act: (ctx: Call) => Promise<A>): Promise<A> => server().host.root(act, context);
	const asPerson = async <A>(who: PagePerson, act: (ctx: Call) => Promise<A>): Promise<A> =>
		(await server().client(who, context)).root(act, context);
	const asOwner = <A>(act: (ctx: Call) => Promise<A>) => asPerson(owner(), act);
	const asAgent = <A>(session: SessionId, act: (ctx: Call) => Promise<A>): Promise<A> =>
		server().host.root(act, context, { principal: { kind: "worker", session } });
	const by = () => ({ kind: "person", person: owner().person }) as const;

	/** A project with its bot, and a repository on GitHub with `files`. */
	async function shop(files: Record<string, string> = FILES, name = `acme/shop-${++made}`) {
		const folder = join(server().home, `shop-${++made}`);
		await mkdir(folder);
		await hub().repo(name, folder, files);
		const at = await asServer(async (ctx) => {
			const things = await ctx.get(Things, {});
			const pi = await things.pi({}, ctx);
			const machine = await until(
				(await ctx.get(OneThing, { kind: ThisDevice.name })).thing,
				(id) => id !== "",
				ctx,
			);
			const input = { machine, folder: folder as FolderPath } as never;
			const args = { workspace: pi, name: `Shop ${made}`, input, by: by() };
			const { workspace: project } = await makeWorkspace(things, Project, args, ctx);
			const { list } = await ctx.get(ThingsList, { workspace: project, kind: BotKind.name, from: "" });
			const own = ({ from }: { from: unknown }) => from === null;
			const { rows } = await until(list, (now) => now.rows.some(own), ctx);
			const bot = idOf(BotKind, rows.find(own)!)! as BotId;
			const goat = { workspace: pi, name: "Goat", input: {}, by: by() };
			const { thing: coordinator } = await makeThing(things, CoordinatorKind, goat, ctx);
			return { pi, project, bot, coordinator, machine };
		});
		return { ...at, folder, repo: name };
	}
	type Made = Awaited<ReturnType<typeof shop>>;
	/** What a person does on the bot's page. */
	const set = (
		at: Pick<Made, "bot" | "project">,
		rule: { repo: string; on?: boolean; command?: string; rev?: number },
		who = owner(),
	) =>
		asPerson(who, async (ctx) =>
			(await ctx.get(Merging, { bot: at.bot, project: at.project })).set(
				{ on: true, command: SUITE, rev: 0, ...rule },
				ctx,
			),
		);
	const seen = (at: Pick<Made, "bot" | "project">, who = owner()) =>
		asPerson(who, async (ctx) => (await ctx.get(Merging, { bot: at.bot, project: at.project })).seen.value);

	/**
	 * A job at work in a worktree of its own, whose branch is pushed and is the repository's pull request. `script`: what the
	 * session's model answers, so also the reviewer.
	 */
	async function job(
		at: Made,
		files: Record<string, string> = FIXED,
		script: string[] = [PASS],
		own = `fix-${++made}`,
		pull = 7,
	) {
		const provider = await testModelProvider(
			server(),
			{ workspace: at.pi, by: owner(), name: `Model ${++made}`, script },
			context,
		);
		const model = { provider, model: ids.model("faux-1"), thinking: "off" } as const;
		const { session, id } = await asServer(async (ctx) => {
			const things = await ctx.get(Things, {});
			const args = { workspace: at.project, name: "Fix the cart", input: { model }, by: by() };
			const session = sessionOf((await makeWorkspace(things, SessionWorkspace, args, ctx)).workspace);
			const store = await ctx.get(JobStore, {});
			const { id } = await store.ask(
				{
					job: {
						...{ bot: at.bot, coordinator: at.coordinator, coordinatorName: "Goat", project: at.project },
						...{ projectName: "Shop", asker: session, title: "Fix the cart" },
						...{ goal: "Make the total right.", doneWhen: "The cart tests pass." },
					},
					state: "asked",
				},
				ctx,
			);
			await store.step({ id, from: ["asked"], to: { state: "running", session } }, ctx);
			return { session, id };
		});
		const folder = `${at.folder}-${own}`;
		git(at.folder, "worktree", "add", "-q", "-b", own, folder, "main");
		const sha = await put(folder, files);
		git(folder, "push", "-q", "origin", own);
		hub().sayPull(at.repo, { branch: own, createdAt: new Date(Date.now() + 1_000).toISOString() }, pull);
		await moveTo(session, folder);
		return { ...at, session, id, folder, branch: own, sha, pull };
	}
	/** Moves the session, as its agent does. */
	const moveTo = (session: SessionId, folder: string) =>
		asServer(async (ctx) => {
			const workspace = session as unknown as WorkspaceId;
			const { list } = await ctx.get(ThingsList, { workspace, kind: AgentKind.name, from: "" });
			const { rows } = await until(list, (now) => now.rows.length > 0, ctx);
			const agent = await ctx.get(AgentKind.contract, { workspace, thing: idOf(AgentKind, rows[0]!)! });
			const { machine } = (await until(agent.location, (now) => now !== null, ctx))!;
			await withTicks(agent, "configure")!.moveLocation(
				{ location: { machine, folder: folder as FolderPath } },
				ctx,
			);
		});
	const ask = (one: { session: SessionId; repo: string; pull: number }): Promise<Landing> =>
		asAgent(one.session, async (ctx) => (await ctx.get(JobMerge, {})).ask({ repo: one.repo, pull: one.pull }, ctx));
	/** Asks as the agent's tool does, until it is over. */
	async function over(one: { session: SessionId; repo: string; pull: number }): Promise<Landing> {
		for (let tries = 0; tries < 400; tries++) {
			const now = await ask(one);
			if (!isGoing(now)) return now;
			await sleep(150);
		}
		throw new Error("it isn't over after a minute");
	}
	const runs = (repo: string): Promise<MergeRun[]> =>
		asServer(
			async (ctx) => (await (await ctx.get(MergeStore, {})).runs.ofRepo.page({ repo }, 50, ctx)).items as MergeRun[],
		);
	async function when(repo: string, is: (run: MergeRun) => boolean): Promise<MergeRun> {
		for (let tries = 0; tries < 400; tries++) {
			const found = (await runs(repo)).find(is);
			if (found !== undefined) return found;
			await sleep(50);
		}
		throw new Error(`no such run: ${JSON.stringify(await runs(repo))}`);
	}
	const main = (repo: string) => git(hub().says(repo).git, "rev-parse", "refs/heads/main");
	const merges = (repo: string) =>
		hub()
			.calls()
			.filter((one) => one[1] === "merge" && one.includes(`github.com/${repo}`)).length;
	return { asServer, asOwner, asPerson, asAgent, shop, set, seen, job, moveTo, ask, over, runs, when, main, merges };
}
