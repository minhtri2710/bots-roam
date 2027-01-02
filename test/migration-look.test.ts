// Whether someone picked a bot's look, over an update from the version before and back: a server runs that version's code from
// this repository's history. Needs git and the whole history.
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
	type PiRoamPrincipal,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { makeThing, Things } from "@earendil-works/pi-roam/v1/server";
import { owner as machineOwner, testServer } from "@earendil-works/pi-roam/v1/testing";
import { type CoordinatorId, CoordinatorKind, type Look, type ProfileEdit } from "../contract.ts";
import * as now from "../view/data.ts";
import { lookFrom } from "../view/look.ts";

type Call = Ctx<PiRoamPrincipal>;
type Edit = Omit<typeof ProfileEdit.static, "rev">;
const ROOT = fileURLToPath(new URL("../", import.meta.url));
/** It noted a bot as edited whenever its words changed, and not when it was made with a look. */
const BEFORE = "c83261e";
/** What is stored for a bot nobody picked a look for. */
const FIRST: Look = { color: "#6366f1", shape: "round", expression: "curious", motion: "calm" };
const OWN_COLOR: Look = { ...FIRST, color: "#123456" };
const STAR: Look = { ...FIRST, shape: "star" };
const HAPPY: Look = { ...FIRST, expression: "happy" };

it(
	"gives bots whose words alone were changed their own face back, and keeps each look someone picked",
	{
		timeout: 120_000,
	},
	async (test) => {
		const folder = await mkdtemp(join(tmpdir(), "bots-look-"));
		test.after(() => rm(folder, { recursive: true, force: true }));
		const [before, plugin, tar] = [join(folder, "before"), join(folder, "bots-roam"), join(folder, "before.tar")];
		await mkdir(before);
		execFileSync("git", ["archive", "-o", tar, BEFORE], { cwd: ROOT });
		execFileSync("tar", ["-xf", tar, "-C", before]);
		await symlink(join(ROOT, "node_modules"), join(before, "node_modules"));
		await symlink(before, plugin);
		const old: typeof now = await import(join(before, "view", "data.ts"));
		const itsKind: typeof CoordinatorKind = (await import(join(before, "contract.ts"))).CoordinatorKind;

		let t = await testServer({ plugins: [plugin] }, context);
		test.after(() => t.close(context));
		const by = { kind: "person", person: (await machineOwner(t, context)).person } as const;
		/** As the server that runs now knows it: the version before serves an older contract. */
		let Coordinator = itsKind;
		const run = async (code: string) => {
			Coordinator = code === before ? itsKind : CoordinatorKind;
			await rm(plugin);
			await symlink(code, plugin);
			t = await t.restart(context);
		};
		let workspace: WorkspaceId;
		const make = (look?: Look) =>
			t.host.root(async (ctx: Call) => {
				const things = await ctx.get(Things, {});
				workspace = await things.pi({}, ctx);
				const args = { workspace, name: "Goat", input: look ? { look } : {}, by };
				return (await makeThing(things, Coordinator, args, ctx)).thing as CoordinatorId;
			}, context);
		const held = async (thing: CoordinatorId, ctx: Call) =>
			withTicks(await ctx.get(Coordinator.contract, { workspace, thing }), "edit")!;
		const edit = (thing: CoordinatorId, fields: Edit) =>
			t.host.root(async (ctx: Call) => {
				const one = await held(thing, ctx);
				await one.editProfile({ rev: one.profile.value.rev, ...fields }, ctx);
			}, context);
		/** The look pages of `code` show for it. */
		const shown = (thing: CoordinatorId, code = now) =>
			t.host.root(async (ctx: Call) => code.lookOf(thing, (await held(thing, ctx)).profile.value), context);

		// As an applied proposal does.
		const words = { role: "Herds.", soul: "Terse." };
		const [untouched, reworded, colored, starred, happy] = [
			await make(),
			await make(),
			await make(OWN_COLOR),
			await make(),
			await make(),
		];
		await edit(reworded, words);
		await edit(starred, { look: STAR });
		await edit(happy, { look: HAPPY });
		assert.deepEqual(await shown(reworded, old), FIRST, "the fault");

		await run(ROOT);
		const keeps = async () => {
			for (const one of [untouched, reworded]) assert.deepEqual(await shown(one), lookFrom(one));
			assert.deepEqual(await shown(colored), OWN_COLOR);
			assert.deepEqual(await shown(starred), STAR);
			assert.deepEqual(await shown(happy), HAPPY);
		};
		await keeps();
		for (const one of [untouched, reworded, colored, starred, happy]) await edit(one, words);
		await keeps();
		// The very look that stands for none can be picked too.
		const first = await make();
		await edit(first, { look: FIRST });
		const picked = { ...FIRST, color: FIRST.color.toUpperCase() };
		assert.deepEqual(await shown(first), picked);
		const made = await make(OWN_COLOR);

		await run(before);
		assert.deepEqual(await shown(reworded, old), lookFrom(reworded));
		for (const one of [colored, made]) assert.deepEqual(await shown(one, old), OWN_COLOR);
		assert.deepEqual(await shown(first, old), picked);
		await edit(reworded, words);

		await run(ROOT);
		await keeps();
		assert.deepEqual(await shown(first), picked);
		assert.deepEqual(t.errors, []);
	},
);
