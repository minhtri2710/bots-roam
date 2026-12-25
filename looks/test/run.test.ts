// The one way this plugin runs git and gh: what a repository's configuration can't make it do, and its bounds.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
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

it("keeps to its bound, and calls a cut or failed answer no answer", async () => {
	const cut = await git(on, folder, ["log"], 10, context);
	assert.deepEqual([cut.stdout.length, cut.cut], [10, true]);
	await assert.rejects(whole(Promise.resolve(cut), "git"), /more output than a look reads/);
	await assert.rejects(whole(git(on, folder, ["show", "nothing"], 100, context), "git"), /git: fatal/);
});
