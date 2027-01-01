// What a project allows its jobs in advance, over an update from the version before it and back: a server runs that version's
// code from this repository's history. Needs git and the whole history.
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
import { makeWorkspace, OneThing, raiseAsServer, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { owner as machineOwner, testServer, within } from "@earendil-works/pi-roam/v1/testing";
import * as now from "../contract.ts";

type Call = Ctx<PiRoamPrincipal>;
const ROOT = fileURLToPath(new URL("../", import.meta.url));
const BEFORE = "f09f80b";

it(
	"starts with nothing allowed on older data, serves older holders, and keeps it over a way back",
	{ timeout: 120_000 },
	async (test) => {
		const folder = await mkdtemp(join(tmpdir(), "bots-standing-"));
		test.after(() => rm(folder, { recursive: true, force: true }));
		const [before, plugin, tar] = [join(folder, "before"), join(folder, "bots-roam"), join(folder, "before.tar")];
		await mkdir(before);
		execFileSync("git", ["archive", "-o", tar, BEFORE], { cwd: ROOT });
		execFileSync("tar", ["-xf", tar, "-C", before]);
		await symlink(join(ROOT, "node_modules"), join(before, "node_modules"));
		await symlink(before, plugin);
		const old: typeof now = await import(join(before, "contract.ts"));
		// The last version whose requests didn't say since when they wait.
		const between = join(folder, "between");
		await mkdir(between);
		execFileSync("git", ["archive", "-o", tar, "35f5c7a"], { cwd: ROOT });
		execFileSync("tar", ["-xf", tar, "-C", between]);
		await symlink(join(ROOT, "node_modules"), join(between, "node_modules"));
		const timeless: typeof now = await import(join(between, "contract.ts"));

		let t = await testServer({ plugins: [plugin] }, context);
		test.after(() => t.close(context));
		const owner = await machineOwner(t, context);
		const by = { kind: "person", person: owner.person } as const;
		const asOwner = async <A>(act: (ctx: Call) => Promise<A>) => (await t.client(owner, context)).root(act, context);
		const path = join(t.home, "app");
		await mkdir(path);
		const at = await t.host.root(async (ctx) => {
			const things = await ctx.get(Things, {});
			const machine = await until(
				(await ctx.get(OneThing, { kind: ThisDevice.name })).thing,
				(id) => id !== "",
				ctx,
			);
			const args = {
				workspace: await things.pi({}, ctx),
				name: "App",
				input: { machine, folder: path as FolderPath },
				by,
			};
			const { workspace } = await makeWorkspace(things, Project, args as never, ctx);
			const { list } = await ctx.get(ThingsList, { workspace, kind: now.BotKind.name, from: "" });
			const { rows } = await until(list, (all) => all.rows.length > 0, within("the bot", ctx));
			return { workspace, thing: idOf(now.BotKind, rows[0]!)! };
		}, context);
		const run = async (code: string) => {
			await rm(plugin);
			await symlink(code, plugin);
			t = await t.restart(context);
		};
		const setOld = (mode: "ask" | "on") =>
			asOwner(async (ctx) => {
				const held = withTicks(await ctx.get(old.BotKind.contract, at), "edit")!;
				await held.setJobs({ mode, max: 1 }, ctx);
				assert.equal(held.jobSettings.value.mode, mode);
			});
		const standing = () =>
			asOwner(async (ctx) => withTicks(await ctx.get(now.BotKind.contract, at), "read")!.standing.value);

		await setOld("on");
		await run(ROOT);
		assert.deepEqual(await standing(), now.NO_STANDING);
		// A page of before, still open, holds the bot of now.
		await setOld("on");
		await asOwner(async (ctx) =>
			withTicks(await ctx.get(now.BotKind.contract, at), "edit")!.setStanding({ rule: "push", on: true }, ctx),
		);
		const given = await standing();
		// So does a page that reads the requests, of which some name a job now.
		const { workspace, thing: bot } = at;
		const job = {
			job: "a-job",
			workspace,
			bot,
			coordinator: "Goat",
			project: "App",
			title: "T",
			goal: "G",
			doneWhen: "D",
		};
		await t.host.root(async (ctx) => {
			const made = { workspace, name: "Asks", input: {}, by };
			const { workspace: asker } = await makeWorkspace(
				await ctx.get(Things, {}),
				SessionWorkspace,
				made as never,
				ctx,
			);
			const ask = {
				workspace,
				input: job,
				why: "Why.",
				by: { kind: "agent", session: asker },
				key: "a-job",
			};
			await raiseAsServer(await ctx.get(Things, {}), now.JobRequest, ask as never, ctx);
		}, context);
		const asked = (code: typeof now) => asOwner(async (ctx) => (await ctx.get(code.AsksForMe, {})).open({}, ctx));
		const [ask] = await asked(now);
		assert.equal(ask!.job, "a-job");
		assert.ok(Math.abs(Date.now() - ask!.raisedAt) < 60_000);
		const { raisedAt: _, ...untimed } = ask!;
		assert.deepEqual(await asked(timeless), [untimed]);
		const { job: __, ...unlinked } = untimed;
		assert.deepEqual(await asked(old), [unlinked]);
		assert.equal(given.push?.person, owner.person);
		await run(before);
		await setOld("on");
		await run(ROOT);
		assert.deepEqual(await standing(), given);
		assert.deepEqual(t.errors, []);
	},
);
