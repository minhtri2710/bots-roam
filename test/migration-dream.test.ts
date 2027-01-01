// Dream Mode's settings, over an update from the version where each project had its own: a server runs that version's code
// from this repository's history. Needs git and the whole history.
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
	type PiRoamPrincipal,
	until,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { makeThing, makeWorkspace, OneThing, Things } from "@earendil-works/pi-roam/v1/server";
import { owner as machineOwner, testServer } from "@earendil-works/pi-roam/v1/testing";
import type * as now from "../contract.ts";
import { dreamAt, settingsAt } from "../dream/places.ts";

type Call = Ctx<PiRoamPrincipal>;
const ROOT = fileURLToPath(new URL("../", import.meta.url));
const BEFORE = "f09f80b";

it(
	"keeps a project off that had switched it off, takes the rest from Pi, and gives it all back on a way back",
	{ timeout: 120_000 },
	async (test) => {
		const folder = await mkdtemp(join(tmpdir(), "bots-dream-"));
		test.after(() => rm(folder, { recursive: true, force: true }));
		const [before, plugin, tar] = [join(folder, "before"), join(folder, "bots-roam"), join(folder, "before.tar")];
		await mkdir(before);
		execFileSync("git", ["archive", "-o", tar, BEFORE], { cwd: ROOT });
		execFileSync("tar", ["-xf", tar, "-C", before]);
		await symlink(join(ROOT, "node_modules"), join(before, "node_modules"));
		await symlink(before, plugin);
		const old: typeof now = await import(join(before, "contract.ts"));

		let t = await testServer({ plugins: [plugin] }, context);
		test.after(() => t.close(context));
		const by = { kind: "person", person: (await machineOwner(t, context)).person } as const;
		const asServer = <A>(act: (ctx: Call) => Promise<A>) => t.host.root(act, context);
		const ofPi = { on: true, everyHours: 48, model: null, maxTokens: 20_000 };
		const own = { everyHours: 6, model: null, maxTokens: 200_000 };
		const [off, on, none] = await asServer(async (ctx) => {
			const things = await ctx.get(Things, {});
			const pi = await things.pi({}, ctx);
			const one = async (kind: typeof ThisDevice.name) =>
				until((await ctx.get(OneThing, { kind })).thing, (id) => id !== "", ctx);
			const machine = await one(ThisDevice.name);
			const all = { workspace: pi, thing: (await one(old.SettingsKind.name)) as never };
			await withTicks(await ctx.get(old.SettingsKind.contract, all), "edit")!.set({ dream: ofPi }, ctx);
			const project = async (name: string, isOn?: boolean) => {
				const path = join(t.home, name);
				await mkdir(path);
				const input = { machine, folder: path as FolderPath } as never;
				const { workspace } = await makeWorkspace(things, Project, { workspace: pi, name, input, by }, ctx);
				if (isOn !== undefined) {
					const settings = { ...old.FIRST_SETTINGS, retries: 0, dream: { ...own, on: isOn } };
					await makeThing(things, old.SettingsKind, { workspace, name: "Bots", input: { settings }, by }, ctx);
				}
				return workspace;
			};
			return [await project("off", false), await project("on", true), await project("none")];
		});
		const run = async (code: string) => {
			await rm(plugin);
			await symlink(code, plugin);
			t = await t.restart(context);
		};
		const kept = (at = settingsAt) =>
			asServer(async (ctx) => {
				const { dream, retries } = await at(off!, ctx);
				return { dream, retries };
			});
		const stored = { dream: { ...own, on: false }, retries: 0 };

		await run(ROOT);
		const dreams = await asServer(async (ctx) => [
			await dreamAt(off!, ctx),
			await dreamAt(on!, ctx),
			await dreamAt(none!, ctx),
		]);
		assert.deepEqual(dreams, [{ ...ofPi, on: false }, ofPi, ofPi]);
		assert.deepEqual(await kept(), stored, "what isn't Dream Mode's stays the project's own");
		await run(before);
		assert.deepEqual(await kept((await import(join(before, "dream", "places.ts"))).settingsAt), stored);
		assert.deepEqual(t.errors, []);
	},
);
