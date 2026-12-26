// An older Bots after this one, and this one again: what is new here is ignored by the older code, breaks nothing it reads, and
// counts again on the way back. Needs git and the whole history.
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
import { MyPreferences } from "@earendil-works/pi-roam/v1/preferences";
import { makeThing, makeWorkspace, OneThing, Things } from "@earendil-works/pi-roam/v1/server";
import { owner as machineOwner, testServer, within } from "@earendil-works/pi-roam/v1/testing";
import * as now from "../contract.ts";
import { type Arrangement, RailArrangement } from "../rail/contract.ts";

type Call = Ctx<PiRoamPrincipal>;
const ROOT = fileURLToPath(new URL("../", import.meta.url));
const LOOK = { color: "#e44f67", shape: "heart", expression: "happy", motion: "calm" } as const;

for (const [version, commit] of [
	["0.5.0", "6df7790"],
	["0.6.0", "a3a7ef8"],
] as const)
	it(`lets ${version} go on after a return, and has its own again after that`, { timeout: 170_000 }, async (test) => {
		const folder = await mkdtemp(join(tmpdir(), "bots-return-"));
		test.after(() => rm(folder, { recursive: true, force: true }));
		const before = join(folder, "before");
		const plugin = join(folder, "bots-roam");
		await mkdir(before);
		const tar = join(folder, "before.tar");
		execFileSync("git", ["archive", "-o", tar, commit], { cwd: ROOT });
		execFileSync("tar", ["-xf", tar, "-C", before]);
		await symlink(join(ROOT, "node_modules"), join(before, "node_modules"));
		const old: typeof now = await import(join(before, "contract.ts"));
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
		const { atBot, atGoat } = await t.host.root(async (ctx: Call) => {
			const things = await ctx.get(Things, {});
			const pi = await things.pi({}, ctx);
			const machine = await until(
				(await ctx.get(OneThing, { kind: ThisDevice.name })).thing,
				(id) => id !== "",
				ctx,
			);
			const input = { machine, folder: path as FolderPath } as never;
			const made = await makeWorkspace(things, Project, { workspace: pi, name: "App", input, by }, ctx);
			const { list } = await ctx.get(ThingsList, { workspace: made.workspace, kind: now.BotKind.name, from: "" });
			const { rows } = await until(list, (now) => now.rows.length > 0, within("the bot", ctx));
			const goat = { workspace: pi, name: "Goat", input: { look: { ...LOOK, shape: "star" as const } }, by };
			const { thing } = await makeThing(things, now.CoordinatorKind, goat, ctx);
			return {
				atBot: { workspace: made.workspace, thing: idOf(now.BotKind, rows[0]!)! },
				atGoat: { workspace: pi, thing },
			};
		}, context);
		const bot = (code: typeof now) => async (ctx: Call) =>
			withTicks(await ctx.get(code.BotKind.contract, atBot), "edit")!;
		const both = (code: typeof now) =>
			asOwner(async (ctx) => {
				const goat = withTicks(await ctx.get(code.CoordinatorKind.contract, atGoat), "read")!;
				const own = await bot(code)(ctx);
				return JSON.parse(
					JSON.stringify([
						own.name.value,
						own.profile.value.role,
						own.profile.value.look,
						goat.profile.value.look,
					]),
				);
			});
		const arranged: Arrangement = {
			pinned: [{ coordinator: atGoat.thing }],
			sections: [{ id: "one", name: "Work", folded: true, bots: [{ bot: atBot.thing, project: atBot.workspace }] }],
			rest: [],
		};
		const mine = { key: RailArrangement.name };
		await asOwner(async (ctx) => {
			await (await bot(now)(ctx)).editProfile({ rev: 0, name: "Mara", role: "Keeper", look: LOOK }, ctx);
			await (await ctx.get(MyPreferences, mine)).set({ version: 1, value: arranged }, ctx);
		});
		const star = { ...LOOK, shape: "star" };
		assert.deepEqual(await both(now), ["Mara", "Keeper", LOOK, star]);

		await use(before);
		t = await t.restart(context);
		const orb = { ...LOOK, shape: "round" };
		assert.deepEqual(await both(old), ["Mara", "Keeper", orb, orb]);
		const cloud = { ...LOOK, shape: "cloud" } as const;
		await asOwner(async (ctx) => {
			await (await bot(old)(ctx)).editProfile({ rev: 1, role: "Keeper of the shop" }, ctx);
			const goat = withTicks(await ctx.get(old.CoordinatorKind.contract, atGoat), "edit")!;
			await goat.editProfile({ rev: 0, look: cloud }, ctx);
		});

		await use(ROOT);
		t = await t.restart(context);
		assert.deepEqual(await both(now), ["Mara", "Keeper of the shop", LOOK, cloud]);
		const kept = await asOwner(async (ctx) => (await ctx.get(MyPreferences, mine)).current.value.value);
		assert.deepEqual(JSON.parse(JSON.stringify(kept)), arranged);

		// Another shape takes the drawn one's place for good.
		await asOwner(async (ctx) => (await bot(now)(ctx)).editProfile({ rev: 2, look: cloud }, ctx));
		await asOwner(async (ctx) =>
			(await bot(now)(ctx)).editProfile({ rev: 3, look: { ...cloud, shape: "round" } }, ctx),
		);
		assert.deepEqual((await both(now))[2], orb);
		assert.deepEqual(t.errors, []);
	});
