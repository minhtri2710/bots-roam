// A subagent that works on another machine: its commands run through a real daemon of Pi's (pi-env), and the same gate
// holds them.
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	idOf,
	type PiRoamPrincipal,
	Request,
	type RequestId,
	SessionRequests,
	sessionOf,
	ThingsList,
	until,
	uuidv7,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { makeThing, makeWorkspace, piEnvDaemons, Things } from "@earendil-works/pi-roam/v1/server";
import { AgentKind, SessionControl, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	callAnswer,
	ids,
	owner as machineOwner,
	TEST_MODEL_PROVIDER,
	testModelProvider,
	testServer,
} from "@earendil-works/pi-roam/v1/testing";
import { CoordinatorKind } from "../../contract.ts";
import { CallRequest } from "../contract.ts";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const DAEMON = piEnvDaemons().local;

const CONTRACT = `import { obj, plugin } from "@earendil-works/pi-roam/v1";
import { Machine } from "@earendil-works/pi-roam/v1/environments";
export const far = plugin("acme.far");
export const Far = far.thing("machine", { implements: Machine, version: 1, input: obj({}), ticks: {} });
`;
/** Every command there has WHERE=far, which says where it ran. */
const LINK = `import { spawn } from "node:child_process";
export const link = async (token, events) => {
	const daemon = spawn(${JSON.stringify(DAEMON)}, ["serve", "--token", token], {
		stdio: ["pipe", "pipe", "ignore"],
		env: { ...process.env, WHERE: "far" },
	});
	daemon.stdin.on("error", () => {});
	daemon.stdout.on("data", (chunk) => events.data(chunk));
	daemon.on("exit", () => events.end("it ended"));
	return { write: (data) => void daemon.stdin.write(data), close: () => void daemon.stdin.end() };
};
`;
const SERVER = `import { contribute, defineFacet } from "@earendil-works/pi-roam/v1";
import { Connection, RemoteExecutionEnv, thingServer } from "@earendil-works/pi-roam/v1/server";
import { MachineHosts, machineStatus } from "@earendil-works/pi-roam/v1/server/environments";
import { Far, far } from "./contract.ts";
import { link } from "./link.ts";
export default defineFacet((host) => {
	thingServer(host, Far, { implement: ({ thing, self }) => ({ status: machineStatus(self, thing) }) });
	contribute(host, far.id("connector"), (self) => {
		self.contribute(MachineHosts, {
			kind: Far.name,
			connect: async (machine) => {
				const connection = new Connection({ transport: link });
				const { home } = await connection.info();
				const env = new RemoteExecutionEnv({ connection, id: machine, cwd: "/" });
				return {
					host: { env, home, hidden: [], platform: "posix", uploads: "/tmp/uploads", fetch },
					close: () => void connection.close(),
				};
			},
		});
	});
});
`;
const WORKER = `import { contribute, defineFacet } from "@earendil-works/pi-roam/v1";
import { Connection, RemoteExecutionEnv } from "@earendil-works/pi-roam/v1/worker";
import { MachineEnvs } from "@earendil-works/pi-roam/v1/worker/environments";
import { thingHarness } from "@earendil-works/pi-roam/v1/worker/harness";
import { Far, far } from "./contract.ts";
import { link } from "./link.ts";
export default defineFacet((host, self) => {
	thingHarness(self, Far);
	contribute(host, far.id("envs"), (part) => {
		const own = part.open(async () => new Connection({ transport: link }), (one) => void one.close());
		const none = () => {
			throw new Error("not in this test");
		};
		part.contribute(MachineEnvs, [{
			kind: Far.name,
			env: async (machine, _workspace, { folder }) => new RemoteExecutionEnv({ connection: own.value, id: machine, cwd: folder }),
			process: none,
			fetch: none,
			uploads: async () => "/tmp/uploads",
		}]);
	});
});
`;

it(
	"holds the calls of a subagent on another machine too, in a run nobody started",
	{ skip: DAEMON ? false : "no daemon here", timeout: 110_000 },
	async (test) => {
		const dir = await realpath(await mkdtemp(join(tmpdir(), "bots-far-")));
		test.after(() => rm(dir, { recursive: true, force: true }));
		const [plugin, bots, there] = [join(dir, "far"), join(dir, "bots-roam"), join(dir, "there")];
		await mkdir(plugin);
		await mkdir(there);
		await symlink(ROOT, bots);
		await symlink(join(ROOT, "node_modules"), join(plugin, "node_modules"));
		const manifest = {
			name: "acme.far",
			version: "1.0.0",
			title: "Far",
			description: "A machine.",
			icon: "computer",
		};
		for (const [name, text] of [
			["plugin.json", JSON.stringify(manifest)],
			["contract.ts", CONTRACT],
			["link.ts", LINK],
			["server.ts", SERVER],
			["worker.ts", WORKER],
		] as const)
			await writeFile(join(plugin, name), text);
		const t = await testServer({ plugins: [bots, plugin, TEST_MODEL_PROVIDER] }, context);
		test.after(() => t.close(context));
		const owner = await machineOwner(t, context);
		const by = { kind: "person", person: owner.person } as const;
		const asServer = <A>(act: (ctx: Ctx<PiRoamPrincipal>) => Promise<A>) => t.host.root(act, context);
		const pi = await asServer(async (ctx) => (await ctx.get(Things, {})).pi({}, ctx));
		const { Far } = await import(join(plugin, "contract.ts"));
		const machine = await asServer(async (ctx) => {
			const args = { workspace: pi, name: "Far", input: {}, by };
			return (await makeThing(await ctx.get(Things, {}), Far, args as never, ctx)).thing as string;
		});

		const spawn = { name: "helper", task: "Go.", wait: true, location: { machine, folder: there } };
		// The main agent and its subagent go through the same script. A spawn by the subagent is refused.
		const script = [
			callAnswer("codemode", {
				code: `try { await tools.pi__subagents__tools__spawn(${JSON.stringify(spawn)}); } catch {}
				try { return "listed " + JSON.stringify(await tools.bash({ command: "ls" })); } catch (error) { return String(error); }`,
			}),
			callAnswer("bash", { command: 'echo "$WHERE" > ran' }),
			"Done.",
		];
		const provider = await testModelProvider(t, { workspace: pi, by: owner, script }, context);
		const here = join(dir, "here");
		await mkdir(here);
		const session = await asServer(async (ctx) => {
			const things = await ctx.get(Things, {});
			const own = await until(
				(await ctx.get(ThingsList, { workspace: pi, kind: "pi.environments.this-device" as never, from: "" })).list,
				({ rows }) => rows.length > 0,
				ctx,
			);
			const input = {
				model: { provider, model: ids.model("faux-1"), thinking: "off" },
				location: { kind: "folder", location: { machine: own.rows[0]!.thing, folder: here } },
			};
			const { workspace } = await makeWorkspace(
				things,
				SessionWorkspace,
				{ workspace: pi, name: "Boss", input, by } as never,
				ctx,
			);
			const { thing } = await makeThing(
				things,
				CoordinatorKind,
				{ workspace: pi, name: "Boss", input: {}, by },
				ctx,
			);
			const coordinator = await ctx.get(CoordinatorKind.contract, { workspace: pi, thing });
			await withTicks(coordinator, "edit")!.takeOn({ session: sessionOf(workspace) }, ctx);
			return sessionOf(workspace);
		});
		const place = session as unknown as WorkspaceId;
		await writeFile(join(there, "only-there"), "");
		await asServer(async (ctx) => {
			const { list } = await ctx.get(ThingsList, { workspace: place, kind: AgentKind.name, from: "" });
			const [row] = (await until(list, ({ rows }) => rows.length > 0, ctx)).rows;
			const agent = await ctx.get(AgentKind.contract, { workspace: place, thing: idOf(AgentKind, row!)! });
			await until(agent.main, (key) => key !== null, ctx);
			const author = { kind: "plugin", plugin: "beowulf.bots", name: "Bots" };
			const message = { text: "News.", author, requestId: uuidv7(), whenBusy: "followUp" } as never;
			await (await ctx.get(SessionControl, { session })).send(message, ctx);
		});
		const waiting = () =>
			t.host.root(
				async (ctx) => {
					const { rows } = await (await ctx.get(SessionRequests, { session })).page(
						{ closed: false, limit: 50 },
						ctx,
					);
					return rows.filter(({ type }) => type === CallRequest.name).map(({ request }) => request);
				},
				context,
				{ principal: { kind: "worker", session } },
			);
		const held = async (): Promise<RequestId> => {
			for (let tries = 0; tries < 600; tries++) {
				const [request] = await waiting();
				if (request !== undefined) return request;
				await sleep(50);
			}
			assert.fail("nothing was held");
		};
		// Its listing passed by itself; what writes waits, the main agent still waiting for it.
		const request = await held();
		assert.equal((await waiting()).length, 1);
		await sleep(500);
		assert.equal(existsSync(join(there, "ran")), false);
		await (await t.client(owner, context)).root(async (ctx) => {
			const asked = await ctx.get(Request, { request });
			const { input } = await asked.read!({}, ctx);
			assert.deepEqual(JSON.parse((input as { arguments: string }).arguments), { command: 'echo "$WHERE" > ran' });
			await withTicks(asked, "respond")!.answer({ answer: {} } as never, ctx);
		}, context);
		for (let tries = 0; !existsSync(join(there, "ran")) && tries < 400; tries++) await sleep(50);
		assert.equal(await readFile(join(there, "ran"), "utf8"), "far\n", "it ran on the other machine");
		assert.equal(existsSync(join(here, "ran")), false);
	},
);
