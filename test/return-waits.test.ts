// Back to the released 0.7.0 and here again, on one server's data, with waits, a reminder and "Stop all work" on. So nothing
// stored that 0.7.0 has may get a higher version: what is new is stored apart. Needs git and the whole history.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, rm, symlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	type EpochMs,
	type FolderPath,
	idOf,
	type PiRoamPrincipal,
	type RequestId,
	sessionOf,
	ThingsList,
	until,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { makeThing, makeWorkspace, OneThing, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	ids,
	owner as machineOwner,
	TEST_MODEL_PROVIDER,
	testModelProvider,
	testServer,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import * as now from "../contract.ts";
import * as nowJobs from "../jobs/store.ts";
import { RemindMe } from "../remind/contract.ts";
import { RemindStore } from "../remind/store.ts";
import { StopAll } from "../stopall/contract.ts";
import { hasEnded, stopNow } from "../stopall/store.ts";
import { WaitStore } from "../waits/store.ts";

type Call = Ctx<PiRoamPrincipal>;
type Code = { contract: typeof now; jobs: typeof nowJobs };
const HERE: Code = { contract: now, jobs: nowJobs };
const RELEASED = "7a60703";
const ROOT = fileURLToPath(new URL("../", import.meta.url));

it(
	"lets 0.7.0 open the data again, and keeps waits and the reminder for the way back",
	{ timeout: 120_000 },
	async (test) => {
		const folder = await mkdtemp(join(tmpdir(), "bots-return-"));
		test.after(() => rm(folder, { recursive: true, force: true }));
		const before = join(folder, "before");
		const plugin = join(folder, "bots-roam");
		await mkdir(before);
		const tar = join(folder, "before.tar");
		execFileSync("git", ["archive", "-o", tar, RELEASED], { cwd: ROOT });
		execFileSync("tar", ["-xf", tar, "-C", before]);
		await symlink(join(ROOT, "node_modules"), join(before, "node_modules"));
		const old: Code = {
			contract: await import(join(before, "contract.ts")),
			jobs: await import(join(before, "jobs", "store.ts")),
		};
		await symlink(before, plugin);
		let t = await testServer({ plugins: [plugin, TEST_MODEL_PROVIDER] }, context);
		test.after(() => t.close(context));
		const run = async (code: string) => {
			await rm(plugin);
			await symlink(code, plugin);
			t = await t.restart(context);
		};
		const owner = await machineOwner(t, context);
		const by = { kind: "person", person: owner.person } as const;
		const asServer = <A>(act: (ctx: Call) => Promise<A>): Promise<A> => t.host.root(act, context);
		const asOwner = async <A>(act: (ctx: Call) => Promise<A>) => (await t.client(owner, context)).root(act, context);
		const path = join(t.home, "app");
		await mkdir(path);
		const pi = await asServer(async (ctx) => (await ctx.get(Things, {})).pi({}, ctx));
		const script = Array(12).fill("Noted.");
		const provider = await testModelProvider(t, { workspace: pi, by: owner, script }, context);
		const { project, bot, coordinator, asker } = await asServer(async (ctx) => {
			const things = await ctx.get(Things, {});
			const machine = await until(
				(await ctx.get(OneThing, { kind: ThisDevice.name })).thing,
				(id) => id !== "",
				ctx,
			);
			const input = { machine, folder: path as FolderPath } as never;
			const project = (await makeWorkspace(things, Project, { workspace: pi, name: "App", input, by }, ctx))
				.workspace;
			const { list } = await ctx.get(ThingsList, { workspace: project, kind: now.BotKind.name, from: "" });
			const { rows } = await until(list, (all) => all.rows.length > 0, within("the bot", ctx));
			const goat = { workspace: pi, name: "Goat", input: {}, by };
			const coordinator = (await makeThing(things, old.contract.CoordinatorKind, goat, ctx)).thing;
			const model = { model: { provider, model: ids.model("faux-1"), thinking: "off" } } as const;
			const boss = { workspace: pi, name: "Boss", input: model, by };
			const asker = sessionOf((await makeWorkspace(things, SessionWorkspace, boss, ctx)).workspace);
			return { project, bot: idOf(now.BotKind, rows[0]!)!, coordinator, asker };
		});
		await asOwner(async (ctx) => {
			const held = await ctx.get(old.contract.CoordinatorKind.contract, { workspace: pi, thing: coordinator });
			await withTicks(held, "edit")!.takeOn({ session: asker }, ctx);
		});
		const [broken, cut] = await asServer(async (ctx) => {
			const store = await ctx.get(old.jobs.JobStore, {});
			const add = async (title: string) => {
				const of = { bot, project, projectName: "App", coordinator, coordinatorName: "Goat", asker, title };
				const job = { ...of, goal: "Make it right.", doneWhen: "The tests pass." };
				const { id } = await store.ask({ job, state: "opening", max: 9 } as never, ctx);
				const to = { state: "failed", why: "run-failed", detail: "No model." } as const;
				await store.step({ id, from: ["opening"], to }, ctx);
				return id;
			};
			return [await add("broken"), await add("cut")] as const;
		});
		const all = (code: Code) =>
			asServer(async (ctx) => {
				const { jobs } = await ctx.get(code.jobs.JobStore, {});
				const rows = [];
				for (const id of [broken, cut]) rows.push((await jobs.one.page({ id }, 1, ctx)).items[0]!);
				return JSON.parse(JSON.stringify(rows)) as typeof rows;
			});
		const pausedIn = (code: Code) =>
			asServer(async (ctx) => {
				const goat = await ctx.get(code.contract.CoordinatorKind.contract, { workspace: pi, thing: coordinator });
				const its = await ctx.get(code.contract.BotKind.contract, { workspace: project, thing: bot });
				return [withTicks(goat, "read")!.paused.value, withTicks(its, "read")!.paused.value];
			});
		const first = await all(old);

		await run(ROOT);
		assert.deepEqual(await all(HERE), first);
		await asOwner(async (ctx) => (await ctx.get(StopAll, {})).stop(ctx));
		for (let tries = 0; ; tries++) {
			const stop = await asServer(stopNow);
			if (stop !== undefined && hasEnded(stop)) break;
			assert.ok(tries < 400, "it never ended");
			await sleep(50);
		}
		// Held, neither is checked: one for a job that is closed under 0.7.0, one whose deadline passes there.
		await asServer(async (ctx) => {
			const settings = await until(
				(await ctx.get(OneThing, { kind: now.SettingsKind.name })).thing,
				(id) => id !== "",
				ctx,
			);
			const at = { workspace: pi, thing: settings as never };
			const its = withTicks(await ctx.get(now.SettingsKind.contract, at), "edit")!;
			await its.set({ looks: { quietFrom: 0, quietTo: 0 } }, ctx);
			const store = await ctx.get(WaitStore, {});
			const madeAt = Date.now() as EpochMs;
			const of = {
				coordinator,
				asker,
				project,
				projectName: "App",
				what: "job",
				url: "",
				madeAt,
				due: madeAt,
			} as const;
			await store.add({ ...of, ref: broken, title: "broken", until: (madeAt + 3_600_000) as EpochMs }, ctx);
			await store.add({ ...of, ref: cut, title: "cut", until: madeAt }, ctx);
		});
		const kept = () =>
			asServer(async (ctx) => (await (await ctx.get(WaitStore, {})).waits.of.page({ coordinator }, 9, ctx)).items);
		const waits = await kept();
		assert.equal(waits.length, 2);
		await asOwner(async (ctx) => (await ctx.get(RemindMe, {})).set({ hours: 24 }, ctx));
		/** Has the person reminded of one request; the reminders that show then. */
		const reminded = () =>
			asServer(async (ctx) => {
				const store = await ctx.get(RemindStore, {});
				const at = Date.now() as EpochMs;
				const requests = [{ request: "r1" as RequestId, expiresAt: (at + 86_400_000) as EpochMs }];
				await store.remind({ person: owner.person, at, quiet: false, most: 9, requests }, ctx);
				const { items } = await store.told.open.page({ person: owner.person }, 9, ctx);
				return items.map(({ reminder }) => reminder);
			});
		const [reminder] = await reminded();
		assert.ok(reminder);
		const second = await asServer(async (ctx) => {
			const made = { workspace: pi, name: "Second", input: {}, by };
			return (await makeThing(await ctx.get(Things, {}), now.CoordinatorKind, made, ctx)).thing;
		});
		const rows = await all(HERE);
		assert.deepEqual(t.errors, []);

		await run(before);
		assert.deepEqual(await all(old), rows);
		assert.deepEqual(await pausedIn(old), [true, true], "the hold counts there too");
		await asOwner(async (ctx) => {
			const held = await ctx.get(old.contract.CoordinatorKind.contract, { workspace: pi, thing: second });
			assert.equal(withTicks(held, "read")!.paused.value, false, "one made here is read there");
			const its = await ctx.get(old.contract.BotKind.contract, { workspace: project, thing: bot });
			await withTicks(its, "edit")!.closeJob({ job: broken, outcome: "dropped" }, ctx);
		});
		for (let tries = 0; (await all(old))[0]!.state !== "closed"; tries++) {
			assert.ok(tries < 400, "it was never closed");
			await sleep(50);
		}
		const third = await all(old);
		assert.deepEqual(t.errors, []);

		await run(ROOT);
		assert.deepEqual(await all(HERE), third);
		assert.deepEqual(await kept(), waits, "held, the waits are as they were");
		assert.equal(await asOwner(async (ctx) => (await ctx.get(RemindMe, {})).hours.value), 24);
		assert.deepEqual(await reminded(), [reminder], "never twice of one request");
		assert.deepEqual(await pausedIn(HERE), [true, true]);
		await asOwner(async (ctx) => (await ctx.get(StopAll, {})).goOn(ctx));
		assert.deepEqual(await pausedIn(HERE), [false, false]);
		for (let tries = 0; !(await kept()).every(({ told }) => told); tries++) {
			// They are looked at every 30 seconds.
			assert.ok(tries < 1_200, "the coordinator was never woken");
			await sleep(50);
		}
		const ended = Object.fromEntries((await kept()).map(({ title, state, how }) => [title, [state, how]]));
		assert.deepEqual(ended, { broken: ["met", "dropped"], cut: ["passed", ""] });
		assert.equal(new Set((await kept()).map(({ wake }) => wake)).size, 1, "one message tells of both");
		assert.deepEqual(t.errors, []);
	},
);
