// The one way this plugin runs git and gh: what a repository's configuration can't make it do, and its bounds.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdtemp, readFile, rm, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { NodeExecutionEnv } from "@earendil-works/pi-roam/v1/server";
import { git, whole } from "../run.ts";

let folder: string;
let on: Parameters<typeof git>[0];
before(async () => {
	folder = await mkdtemp(join(tmpdir(), "bots-run-"));
	on = { env: new NodeExecutionEnv({ cwd: folder }) };
	const plain = (...args: string[]) =>
		execFileSync("git", ["-c", "user.name=T", "-c", "user.email=t@example.com", ...args], {
			cwd: folder,
			stdio: "pipe",
		});
	plain("init", "-q");
	await writeFile(join(folder, "a.txt"), "one\n");
	plain("add", ".");
	plain("commit", "-qm", "one");
});
after(() => rm(folder, { recursive: true, force: true }));

it("runs no filter, whatever its name", async () => {
	const mark = join(folder, ".git", "ran");
	const config = (key: string, value: string) => execFileSync("git", ["config", key, value], { cwd: folder });
	for (const name of ["plain", "with=sign", "with.dot"]) {
		config(`filter.${name}.clean`, `sh -c 'echo ran >> "${mark}"; cat'`);
		config(`filter.${name}.required`, "true");
		await writeFile(join(folder, ".gitattributes"), `a.txt filter=${name}\n`);
		const touch = (text: string) => writeFile(join(folder, "a.txt"), text);
		await touch("two\n");
		const out = await git(on, folder, ["diff", "--no-ext-diff", "--no-textconv"], 10_000, context);
		assert.match(out.stdout, /\+two/, name);
		assert.equal(existsSync(mark), false, name);
		execFileSync("git", ["diff"], { cwd: folder, stdio: "ignore" });
		assert.ok(existsSync(mark), `a plain git does run ${name}`);
		await rm(mark);
	}
});

it("runs no hook that the configuration names, and leaves the index as it is", async () => {
	const mark = join(folder, ".git", "hooked");
	const config = (key: string, value: string) => execFileSync("git", ["config", key, value], { cwd: folder });
	await rm(join(folder, ".gitattributes"), { force: true });
	await writeFile(join(folder, "a.txt"), "one\n");
	execFileSync("git", ["update-index", "--refresh"], { cwd: folder });
	config("hook.with=sign.event", "post-index-change");
	config("hook.with=sign.command", `touch "${mark}" #`);
	const index = () => readFile(join(folder, ".git", "index"));
	await utimes(join(folder, "a.txt"), 1, 1);
	const was = await index();
	await git(on, folder, ["diff", "HEAD"], 10_000, context);
	assert.equal(existsSync(mark), false);
	assert.deepEqual(await index(), was);
	execFileSync("git", ["diff", "HEAD"], { cwd: folder, stdio: "ignore" });
	assert.ok(existsSync(mark), "a plain git does run it");
	execFileSync("git", ["config", "--remove-section", "hook.with=sign"], { cwd: folder });
});

it("goes into no submodule, whose own configuration nothing turns off", async () => {
	const own = join(folder, "own");
	const mark = join(folder, ".git", "ran-in-submodule");
	const plain = (cwd: string, ...args: string[]) =>
		execFileSync("git", ["-c", "user.name=T", "-c", "user.email=t@example.com", ...args], { cwd, stdio: "pipe" });
	plain(folder, "init", "-q", "own");
	await writeFile(join(own, "b.txt"), "one\n");
	plain(own, "add", ".");
	plain(own, "commit", "-qm", "one");
	plain(folder, "add", "own");
	plain(folder, "commit", "-qm", "with own");
	const evil = join(folder, ".git", "evil.sh");
	await writeFile(evil, `#!/bin/sh\necho ran >> "${mark}"\n`, { mode: 0o755 });
	plain(own, "config", "diff.external", evil);
	plain(own, "config", "core.fsmonitor", evil);
	await writeFile(join(own, "b.txt"), "two\n");
	plain(own, "commit", "-qam", "two");
	plain(folder, "config", "diff.submodule", "diff");
	plain(folder, "config", "status.submoduleSummary", "true");
	for (const args of [["diff"], ["status"]]) {
		await rm(mark, { force: true });
		await git(on, folder, args, 10_000, context);
		assert.equal(existsSync(mark), false, args[0]);
		plain(folder, ...args);
		assert.ok(existsSync(mark), `a plain git ${args[0]} does run it`);
	}
	await rm(own, { recursive: true });
	plain(folder, "reset", "-q", "HEAD~1");
});

it("keeps to its bound, and calls a cut or failed answer no answer", async () => {
	const cut = await git(on, folder, ["log"], 10, context);
	assert.deepEqual([cut.stdout.length, cut.cut], [10, true]);
	await assert.rejects(whole(Promise.resolve(cut), "git"), /more output than a look reads/);
	await assert.rejects(whole(git(on, folder, ["show", "nothing"], 100, context), "git"), /git: fatal/);
});
