// What versions 0.4.2, 0.5.0 and 0.6.0 stored, read by this one as it was: a server runs their code from this repository's history,
// is filled, and starts again on the same data with the code of now. Needs git and the whole history.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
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
	SelectionList,
	sessionOf,
	ThingsList,
	until,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { makeThing, makeWorkspace, OneThing, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { owner as machineOwner, testServer, within } from "@earendil-works/pi-roam/v1/testing";
import { storedOf } from "../brief/store.ts";
import * as now from "../contract.ts";
import * as nowJobs from "../jobs/store.ts";
import { goalText, retryText } from "../jobs/text.ts";
import { NoticeStore } from "../notices/store.ts";
import { RemindMe } from "../remind/contract.ts";
import { stopNow } from "../stopall/store.ts";
import { HearingStore } from "../voice/store.ts";

type Call = Ctx<PiRoamPrincipal>;
type Code = { contract: typeof now; jobs: typeof nowJobs };
const ROOT = fileURLToPath(new URL("../", import.meta.url));
const REVIEWER = {
	name: "Reviewer",
	icon: "shield",
	color: "#2f6dcc",
	instruction: "Ask it first.",
	prompt: "Review.",
} as const;
const LOOK = { color: "#e44f67", shape: "cloud", expression: "happy", motion: "calm" } as const;

/** Dream's own session, what a project allows in advance and the rail's faces came together after it. */
const MERGED = "0.6.0 before its branches were merged";
/** The last commit of each. */
for (const [version, commit] of [
	["0.4.2", "2b6c90b"],
	["0.5.0", "6df7790"],
	["0.6.0 before its release", "a3a7ef8"],
	["0.6.0", "01995fe"],
	[MERGED, "f09f80b"],
] as const)
	it(`keeps the bots, looks, sessions, jobs and settings ${version} stored`, { timeout: 120_000 }, async (test) => {
		const folder = await mkdtemp(join(tmpdir(), "bots-before-"));
		test.after(() => rm(folder, { recursive: true, force: true }));
		const before = join(folder, "before");
		const plugin = join(folder, "bots-roam");
		await mkdir(before);
		// By a file: tar may stop before the end of its input, which fails a pipe now and then.
		const tar = join(folder, "before.tar");
		execFileSync("git", ["archive", "-o", tar, commit], { cwd: ROOT });
		execFileSync("tar", ["-xf", tar, "-C", before]);
		await symlink(join(ROOT, "node_modules"), join(before, "node_modules"));
		await symlink(before, plugin);
		const old: Code = {
			contract: await import(join(before, "contract.ts")),
			jobs: await import(join(before, "jobs", "store.ts")),
		};
		assert.equal("RailBots" in old.contract, version.startsWith("0.6.0"));
		assert.equal(existsSync(join(before, "notices")), version === MERGED);

		let t = await testServer({ plugins: [plugin] }, context);
		test.after(() => t.close(context));
		const owner = await machineOwner(t, context);
		const by = { kind: "person", person: owner.person } as const;
		const asServer = <A>(act: (ctx: Call) => Promise<A>) => t.host.root(act, context);
		const asOwner = async <A>(act: (ctx: Call) => Promise<A>) => (await t.client(owner, context)).root(act, context);
		const path = join(t.home, "app");
		await mkdir(path);
		const { pi, settings, project, bot, coordinator, asker, session } = await asServer(async (ctx) => {
			const things = await ctx.get(Things, {});
			const pi = await things.pi({}, ctx);
			const one = async (kind: typeof ThisDevice.name) =>
				until((await ctx.get(OneThing, { kind })).thing, (id) => id !== "", ctx);
			const input = { machine: await one(ThisDevice.name), folder: path as FolderPath } as never;
			const project = (await makeWorkspace(things, Project, { workspace: pi, name: "App", input, by }, ctx))
				.workspace;
			const { list } = await ctx.get(ThingsList, { workspace: project, kind: now.BotKind.name, from: "" });
			const { rows } = await until(list, (now) => now.rows.length > 0, within("the bot", ctx));
			const sessionIn = async (workspace: typeof pi, name: string) =>
				sessionOf(
					(await makeWorkspace(things, SessionWorkspace, { workspace, name, input: {}, by }, ctx)).workspace,
				);
			const goat = { workspace: pi, name: "Goat", input: {}, by };
			return {
				...{ pi, project, settings: await one(now.SettingsKind.name), bot: idOf(now.BotKind, rows[0]!)! },
				coordinator: (await makeThing(things, old.contract.CoordinatorKind, goat, ctx)).thing,
				...{ asker: await sessionIn(pi, "Boss"), session: await sessionIn(project, "Fix the cart") },
			};
		});
		const atBot = { workspace: project, thing: bot };
		const atGoat = { workspace: pi, thing: coordinator };
		await asOwner(async (ctx) => {
			const held = withTicks(await ctx.get(old.contract.BotKind.contract, atBot), "edit")!;
			await held.editProfile({ rev: 0, name: "Mara", role: "Keeper of the shop", look: LOOK }, ctx);
			await held.pause({ paused: true }, ctx);
			await held.setRole({ session, ...REVIEWER }, ctx);
			await held.setJobs({ mode: "on", max: 3 }, ctx);
			const goat = withTicks(await ctx.get(old.contract.CoordinatorKind.contract, atGoat), "edit")!;
			await goat.editProfile({ rev: 0, role: "Looks after all", look: { ...LOOK, shape: "round" } }, ctx);
			await goat.takeOn({ session: asker }, ctx);
			const ofAll = { workspace: pi, thing: settings as never };
			const edit = withTicks(await ctx.get(old.contract.SettingsKind.contract, ofAll), "edit")!;
			await edit.set({ dream: { everyHours: 48 } }, ctx);
		});
		const ids = await asServer(async (ctx) => {
			const store = await ctx.get(old.jobs.JobStore, {});
			const add = async (title: string, to: nowJobs.Step) => {
				const of = { bot, project, projectName: "App", coordinator, coordinatorName: "Goat", asker, title };
				const job = { ...of, goal: "Make it right.", doneWhen: "The tests pass." };
				const { id } = await store.ask(
					{ job, state: "opening", ...(version === MERGED ? {} : { max: 9 }) } as never,
					ctx,
				);
				await store.step({ id, from: ["opening"], to }, ctx);
				return id;
			};
			return [
				await add("Failed", { state: "failed", why: "run-failed", detail: "No model.", retries: 1 } as never),
				await add("Done", { state: "closed", closed: { outcome: "accepted", by, note: "Good." } }),
			];
		});

		/** All of it that is stored, as `code` reads it. */
		const all = async (code: Code) => {
			const read = await asServer(async (ctx) => {
				const its = withTicks(await ctx.get(code.contract.BotKind.contract, atBot), "read")!;
				const goat = withTicks(await ctx.get(code.contract.CoordinatorKind.contract, atGoat), "read")!;
				const ofAll = { workspace: pi, thing: settings as never };
				const set = withTicks(await ctx.get(code.contract.SettingsKind.contract, ofAll), "read")!;
				await until(goat.sessions, (sessions) => sessions.length === 1, within("the session", ctx));
				await until(its.roles, (roles) => roles.length === 1, within("the role", ctx));
				const store = await ctx.get(code.jobs.JobStore, {});
				const jobs = [];
				for (const id of ids) jobs.push((await store.jobs.one.page({ id }, 1, ctx)).items[0]!);
				return {
					bot: [its.name.value, its.profile.value, its.paused.value, its.roles.value],
					goat: [goat.name.value, goat.profile.value, goat.paused.value, goat.sessions.value],
					...{ settings: set.settings.value, jobs },
				};
			});
			return JSON.parse(JSON.stringify(read)) as typeof read;
		};
		const stored = await all(old);
		assert.deepEqual([stored.bot[0], stored.bot[2], stored.goat[3]], ["Mara", true, [asker]]);
		assert.match(JSON.stringify(stored.bot[1]), /#e44f67/);
		assert.deepEqual(
			stored.jobs.map(({ state }) => state),
			["failed", "closed"],
		);

		const run = async (code: string) => {
			await rm(plugin);
			await symlink(code, plugin);
			t = await t.restart(context);
		};
		await run(ROOT);
		const jobs = stored.jobs.map((job) => ({
			...{ stopAt: null, left: "", approvedBy: null },
			...(job as object),
		})) as nowJobs.JobRow[];
		const settingsNow = { ...stored.settings, quietJobs: true, freeHand: false };
		assert.deepEqual(await all({ contract: now, jobs: nowJobs }), { ...stored, settings: settingsNow, jobs });
		// How a job of before was approved isn't known.
		for (const job of jobs)
			for (const text of [goalText(job), retryText(job)]) assert.match(text, /Don't push, publish/);
		// What is new here is off, and holds nothing back.
		const news = await asServer(async (ctx) => {
			const notices = await ctx.get(NoticeStore, {});
			return {
				...{ stop: await stopNow(ctx), brief: await storedOf(coordinator, ctx) },
				hex: await (await ctx.get(HearingStore, {})).hex({}, ctx),
				devices: (await notices.devices.all.page({}, 9, ctx)).items,
			};
		});
		assert.deepEqual(news, { stop: undefined, brief: undefined, hex: false, devices: [] });
		// What came since starts empty, and off.
		await asOwner(async (ctx) => {
			const goat = withTicks(await ctx.get(now.CoordinatorKind.contract, atGoat), "follow")!;
			const mine = await ctx.get(RemindMe, {});
			assert.deepEqual([goat.waits.value, mine.hours.value, mine.requests.value], [[], 0, []]);
		});
		const [mode, standing] = await asOwner(async (ctx) => {
			const held = withTicks(await ctx.get(now.BotKind.contract, atBot), "read")!;
			return [held.jobSettings.value.mode, held.standing.value];
		});
		assert.deepEqual([mode, standing], ["on", now.NO_STANDING]);
		// The rail's list finds the bot of before.
		const rows = await asOwner(async (ctx) => {
			const at = { selection: now.RailBots.name, workspace: pi, screen: "test" };
			const { list } = await ctx.get(SelectionList, at);
			return (await until(list, (now) => now.rows.length > 0, within("the rail's bots", ctx))).rows;
		});
		assert.deepEqual(
			rows.map(({ name, parent }) => [name, parent]),
			[["Mara", project]],
		);
		if (version === MERGED) {
			const of = { bot, project, projectName: "App", coordinator, coordinatorName: "Goat", asker, title: "New" };
			const job = { ...of, goal: "Make it right.", doneWhen: "The tests pass." };
			const model = { choice: { provider: "one", model: "fast", thinking: "high" }, name: "Fast" } as never;
			const made = await asServer(async (ctx) => {
				const store = await ctx.get(nowJobs.JobStore, {});
				return (await store.ask({ job, state: "asked", model }, ctx)).id;
			});
			await run(before);
			assert.deepEqual(await all(old), stored, "the way back keeps what was there");
			await run(ROOT);
			assert.deepEqual(await all({ contract: now, jobs: nowJobs }), { ...stored, settings: settingsNow, jobs });
			const kept = await asServer(async (ctx) =>
				(await ctx.get(nowJobs.JobStore, {})).model.of.page({ id: made }, 1, ctx),
			);
			assert.deepEqual(kept.items, [model], "and what only this version knows is there again");
		}
		assert.deepEqual(t.errors, []);
	});
