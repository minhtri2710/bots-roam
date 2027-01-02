// Back to the version before coordinators could have a free hand, and here again, on one server's data with that switch on. The
// older code reads and changes its settings as it did, and the switch is as it was after that. Needs git and the history.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, rm, symlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, until, withTicks } from "@earendil-works/pi-roam/v1";
import { OneThing, Things } from "@earendil-works/pi-roam/v1/server";
import { owner as machineOwner, testServer, within } from "@earendil-works/pi-roam/v1/testing";
import * as now from "../contract.ts";

const BEFORE = "0001e4e";
const ROOT = fileURLToPath(new URL("../", import.meta.url));

it("keeps the switch over a return to the version before it", { timeout: 170_000 }, async (test) => {
	const folder = await mkdtemp(join(tmpdir(), "bots-hand-return-"));
	test.after(() => rm(folder, { recursive: true, force: true }));
	const [before, plugin, tar] = [join(folder, "before"), join(folder, "bots-roam"), join(folder, "before.tar")];
	await mkdir(before);
	execFileSync("git", ["archive", "-o", tar, BEFORE], { cwd: ROOT });
	execFileSync("tar", ["-xf", tar, "-C", before]);
	await symlink(join(ROOT, "node_modules"), join(before, "node_modules"));
	const old: typeof now = await import(join(before, "contract.ts"));
	await symlink(ROOT, plugin);
	let t = await testServer({ plugins: [plugin] }, context);
	test.after(() => t.close(context));
	const owner = await machineOwner(t, context);
	/** Changes the settings as `code` knows them, and answers them. */
	const set = async (code: typeof now, next: object) => {
		const at = await t.host.root(async (ctx) => {
			const { thing } = await ctx.get(OneThing, { kind: now.SettingsKind.name });
			const id = await until(thing, (one) => one !== "", within("the settings", ctx));
			return { workspace: await (await ctx.get(Things, {})).pi({}, ctx), thing: id as never };
		}, context);
		return (await t.client(owner, context)).root(async (ctx) => {
			const edit = withTicks(await ctx.get(code.SettingsKind.contract, at), "edit")!;
			await edit.set(next, ctx);
			const isSet = (all: object) => Object.entries(next).every(([key, value]) => Reflect.get(all, key) === value);
			return until(edit.settings, isSet, within("the change", ctx));
		}, context);
	};
	const use = async (code: string) => {
		await rm(plugin);
		await symlink(code, plugin);
		t = await t.restart(context);
	};
	const on = await set(now, { freeHand: true, retries: 0 });
	await use(before);
	const { freeHand: _unknown, ...known } = on;
	assert.deepEqual(await set(old, { paused: true }), { ...known, paused: true });
	await use(ROOT);
	assert.deepEqual(await set(now, { paused: false }), on);
	assert.deepEqual(t.errors, []);
});
