// What Dream Mode leaves unread for the next run and what Bots waits to archive, over a way back to the version before it: a
// server runs that version's code from this repository's history. Needs git and the whole history.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, rm, symlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "node:test";
import { fileURLToPath } from "node:url";
import { FIRST_SETTINGS } from "../contract.ts";
import { HOUR, newWorld } from "../dream/test/world.node.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const BEFORE = "f4cbf51";

it(
	"opens in the version before what this one wrote, which reads on there, and comes back",
	{ timeout: 120_000 },
	async (test) => {
		const folder = await mkdtemp(join(tmpdir(), "bots-news-"));
		test.after(() => rm(folder, { recursive: true, force: true }));
		const [before, plugin, tar] = [join(folder, "before"), join(folder, "bots-roam"), join(folder, "before.tar")];
		await mkdir(before);
		execFileSync("git", ["archive", "-o", tar, BEFORE], { cwd: ROOT });
		execFileSync("tar", ["-xf", tar, "-C", before]);
		await symlink(join(ROOT, "node_modules"), join(before, "node_modules"));
		await symlink(ROOT, plugin);
		const w = await newWorld([plugin], JSON.stringify({ add: [], note: "Nothing." }));
		test.after(() => w.close());
		const run = async (code: string) => {
			await rm(plugin);
			await symlink(code, plugin);
			await w.restart();
		};
		const app = await w.newProject();
		const long = await w.newSession(app, "Long");
		for (let n = 0; n < 6; n++) await w.say(long, `${n} ${"x ".repeat(450)}`);
		const dream = { ...FIRST_SETTINGS.dream, on: true, maxTokens: 1_000 };
		await w.setSettings({ dream, archive: { on: true, idleHours: 1 } });
		await w.say(await w.newSession(app, "Newest"), "Hi.");
		await w.sweep(Date.now() + 2 * HOUR);
		await w.dreams(app);
		const thing = await w.thingOf(app);
		const [row, notes] = [await w.kept(thing), await w.notesOf(app)];
		assert.ok(
			row!.read.some(({ session, at }) => session === long && at === 0),
			"there is more to read",
		);
		assert.equal(notes[0]!.later, 1);

		await run(before);
		assert.deepEqual(await w.kept(thing), row, "the version before reads the rows as they are");
		const old: typeof import("../dream/dream.ts") = await import(join(before, "dream", "dream.ts"));
		await w.asServer((ctx) => old.startDue(Date.now() + 25 * HOUR, ctx));
		assert.notEqual((await w.kept(thing))!.open, null, "and finds the rest there as news");
		await w.restart();
		const ended = await w.runEnded(app, 2);
		assert.deepEqual([ended.error, ended.sessions], ["", [long]]);
		const after = await w.kept(thing);

		await run(ROOT);
		assert.deepEqual(await w.kept(thing), after);
		assert.deepEqual(await w.notesOf(app), notes);
		assert.deepEqual(w.server().errors, []);
	},
);
