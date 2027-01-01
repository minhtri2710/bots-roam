// The one way this plugin runs git and gh: what a repository's configuration can't make it do, and its bounds.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { appendFile, mkdir, mkdtemp, readFile, rm, symlink, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { NodeExecutionEnv } from "@earendil-works/pi-roam/v1/server";
import { checkIndex, git, whole } from "../run.ts";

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
	for (const name of ["", "plain", "with=sign", "with.dot"]) {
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

it("looks at nothing where a filter's name can't be told, so that it can't be turned off", async () => {
	const at = join(folder, "unnamed");
	const mark = join(folder, ".git", "ran-unnamed");
	await mkdir(at);
	const plain = (...args: string[]) =>
		execFileSync("git", ["-c", "user.name=T", "-c", "user.email=t@example.com", ...args], { cwd: at, stdio: "pipe" });
	plain("init", "-q");
	await writeFile(join(at, "a.txt"), "one\n");
	plain("add", ".");
	plain("commit", "-qm", "one");
	const odd = (before: string, after: string) =>
		Buffer.concat([Buffer.from(before), Buffer.of(0xff), Buffer.from(after)]);
	await appendFile(join(at, ".git", "config"), odd('[filter "', `"]\n\tclean = "touch '${mark}'; cat"\n`));
	await writeFile(join(at, ".gitattributes"), odd("a.txt filter=", "\n"));
	await writeFile(join(at, "a.txt"), "two\n");
	for (const what of ["status", "diff"]) await assert.rejects(git(on, at, [what], 10_000, context), /can't be told/);
	assert.equal(existsSync(mark), false);
	plain("diff");
	assert.ok(existsSync(mark), "a plain git does run it");
	await rm(at, { recursive: true });
});

it("reads no pack that an index over many packs names in another repository", async () => {
	const [theirs, own] = [join(folder, "theirs"), join(folder, "own-packs")];
	const plain = (cwd: string, ...args: string[]) =>
		execFileSync("git", ["-c", "user.name=T", "-c", "user.email=t@example.com", ...args], { cwd, encoding: "utf8" });
	for (const at of [theirs, own]) {
		await mkdir(at);
		plain(at, "init", "-q");
		await writeFile(join(at, "a.txt"), at === theirs ? "secret\n" : "own\n");
		plain(at, "add", ".");
		plain(at, "commit", "-qm", "one");
		plain(at, "repack", "-qad");
	}
	plain(theirs, "multi-pack-index", "write");
	const packs = join(theirs, ".git", "objects", "pack");
	const index = await readFile(join(packs, "multi-pack-index"));
	// A head of 12 bytes, then each chunk's name and start, 12 bytes each, and an end without a name.
	const count = index[6]!;
	const chunks = Array.from({ length: count + 1 }, (_, n) => ({
		name: index.toString("latin1", 12 + n * 12, 16 + n * 12),
		start: Number(index.readBigUInt64BE(16 + n * 12)),
	}));
	const table = Buffer.from(index.subarray(0, chunks[0]!.start));
	const bodies = chunks.slice(0, count).map(({ name, start }, n) => {
		const body = index.subarray(start, chunks[n + 1]!.start);
		if (name !== "PNAM") return body;
		const path = `../../../../theirs/.git/objects/pack/${body.toString("latin1").split("\0")[0]}`;
		return Buffer.from(path.padEnd(Math.ceil((path.length + 1) / 4) * 4, "\0"));
	});
	let start = table.length;
	for (let n = 0; n <= count; n++) {
		table.writeBigUInt64BE(BigInt(start), 16 + n * 12);
		start += bodies[n]?.length ?? 0;
	}
	const ending = index.subarray(chunks[count]!.start);
	await writeFile(join(own, ".git", "objects", "pack", "multi-pack-index"), Buffer.concat([table, ...bodies, ending]));
	const secret = `${plain(theirs, "rev-parse", "HEAD").trim()}:a.txt`;
	assert.equal(plain(own, "show", secret), "secret\n", "a plain git does read it");
	const out = await git(on, own, ["show", secret], 10_000, context);
	assert.notEqual(out.exitCode, 0);
	assert.doesNotMatch(out.stdout, /secret/);
	assert.equal((await git(on, own, ["show", "HEAD:a.txt"], 10_000, context)).stdout, "own\n");
	for (const at of [theirs, own]) await rm(at, { recursive: true });
});

const signed = (body: Buffer) => Buffer.concat([body, createHash("sha1").update(body).digest()]);
/** An index of git's with one entry, of an object that isn't there. */
function indexOf(path: string, { mtime = 0, size = 0 } = {}): Buffer {
	const entry = Buffer.alloc(Math.ceil((62 + path.length + 1) / 8) * 8);
	entry.writeUInt32BE(mtime, 8);
	entry.writeUInt32BE(0o100644, 24);
	entry.writeUInt32BE(size, 36);
	entry.fill(1, 40, 60);
	entry.writeUInt16BE(path.length, 60);
	entry.write(path, 62, "latin1");
	return signed(Buffer.concat([Buffer.from("DIRC\0\0\0\x02\0\0\0\x01", "latin1"), entry]));
}

it("compares no file that the index names behind a link out of the repository", async () => {
	const [at, away] = [join(folder, "linked"), join(folder, "away")];
	await mkdir(join(at, "kept"), { recursive: true });
	await mkdir(away);
	await writeFile(join(away, "secret.txt"), "TOPSECRET\n");
	await utimes(join(away, "secret.txt"), 1_700_000_000, 1_700_000_000);
	const plain = (args: string[], input = "") =>
		execFileSync("git", ["-c", "user.name=T", "-c", "user.email=t@example.com", ...args], {
			cwd: at,
			input,
			encoding: "utf8",
		});
	plain(["init", "-q"]);
	// Files that are gone, or whose folder is a link within the repository, keep nothing out.
	await writeFile(join(at, "kept", "a.txt"), "one\n");
	await mkdir(join(at, "gone"));
	await writeFile(join(at, "gone", "b.txt"), "two\n");
	await mkdir(join(at, "moved"));
	await writeFile(join(at, "moved", "a.txt"), "three\n");
	plain(["add", "."]);
	for (const name of ["gone", "moved"]) await rm(join(at, name), { recursive: true });
	await symlink("kept", join(at, "moved"));
	await checkIndex(on, at, context);
	await symlink(away, join(at, "link"));
	const inner = plain(["mktree", "--missing"], `100644 blob ${"01".repeat(20)}\tsecret.txt\n`).trim();
	const tree = plain(["mktree"], `040000 tree ${inner}\tlink\n`).trim();
	plain(["reset", "-q", "--soft", plain(["commit-tree", "-m", "one", tree]).trim()]);
	await writeFile(join(at, ".git", "index"), indexOf("link/secret.txt", { mtime: 1_700_000_000, size: 10 }));
	plain(["config", "core.checkStat", "minimal"]);
	plain(["config", "core.trustctime", "false"]);
	plain(["config", "diff.relative", "true"]);
	// Git repeats this value in a warning.
	plain(["config", "core.fsyncMethod", "must be run in a work tree"]);
	assert.match(plain(["diff", "HEAD"]), /TOPSECRET/, "a plain git does read it");
	for (const cwd of [at, join(at, "kept")]) await assert.rejects(checkIndex(on, cwd, context), /"link" leads out/);
	// What can't be looked up is taken for no folder that is gone.
	const failing = Object.create(on.env) as typeof on.env;
	failing.canonicalPath = async (path, ctx) =>
		path.endsWith("/link")
			? ({ ok: false, error: { code: "permission_denied", message: "no" } } as never)
			: on.env.canonicalPath(path, ctx);
	await assert.rejects(checkIndex({ env: failing }, at, context), /"link" can't be looked up/);
	await writeFile(join(at, ".git", "index"), indexOf("\xff/a.txt"));
	await assert.rejects(checkIndex(on, at, context), /can't be looked up/);
	for (const name of [at, away]) await rm(name, { recursive: true });
});

it("compares no files of a working tree that the configuration puts in another folder", async () => {
	const [at, away] = [join(folder, "placed"), join(folder, "elsewhere")];
	for (const one of [join(at, "tree"), away]) await mkdir(one, { recursive: true });
	const plain = (...args: string[]) =>
		execFileSync("git", ["-c", "user.name=T", "-c", "user.email=t@example.com", ...args], {
			cwd: at,
			encoding: "utf8",
		});
	plain("init", "-q");
	await writeFile(join(at, "a.txt"), "one\n");
	plain("add", ".");
	plain("commit", "-qm", "one");
	await checkIndex(on, at, context);
	for (const tree of [join(at, "tree"), away]) {
		await writeFile(join(tree, "a.txt"), "TOPSECRET\n");
		plain("config", "core.worktree", tree);
		assert.match(plain("diff", "HEAD"), /TOPSECRET/, "a plain git does read it");
		await assert.rejects(checkIndex(on, at, context), /working tree is in another folder/);
	}
	// Git that fails for another reason hasn't said that there is none.
	const failing = Object.create(on.env) as typeof on.env;
	failing.exec = async (argv, options, ctx) =>
		argv.includes("--show-toplevel")
			? ({ ok: true, value: { exitCode: 137 } } as never)
			: on.env.exec(argv, options, ctx);
	await assert.rejects(checkIndex({ env: failing }, at, context), /can't tell/);
	plain("config", "--unset", "core.worktree");
	// With none at all there are only commits to compare.
	plain("config", "core.bare", "true");
	await checkIndex(on, at, context);
	for (const one of [at, away]) await rm(one, { recursive: true });
});

it("looks up no folder below one that is gone", async () => {
	const at = join(folder, "many");
	await mkdir(at);
	const plain = (...args: string[]) => execFileSync("git", args, { cwd: at, stdio: "pipe" });
	plain("init", "-q");
	for (let n = 0; n < 60; n++) {
		await mkdir(join(at, "top", `${n}`, "deep"), { recursive: true });
		await writeFile(join(at, "top", `${n}`, "deep", "a"), "");
	}
	plain("add", ".");
	await rm(join(at, "top"), { recursive: true });
	let asked = 0;
	const counting = Object.create(on.env) as typeof on.env;
	counting.canonicalPath = (path, ctx) => {
		asked++;
		return on.env.canonicalPath(path, ctx);
	};
	await checkIndex({ env: counting }, at, context);
	assert.equal(asked, 2, "the repository and the folder at the top");
	await rm(at, { recursive: true });
});

it("lists no folder that the index remembers as one of the repository's", async () => {
	const at = join(folder, "cached");
	const [away, name] = ["../../listed", "A".repeat("../../listed".length)];
	await mkdir(join(at, "repo", name), { recursive: true });
	await mkdir(join(folder, "listed"));
	await writeFile(join(folder, "listed", "secret.txt"), "");
	const own = join(at, "repo");
	const plain = (...args: string[]) => execFileSync("git", args, { cwd: own, encoding: "utf8" });
	plain("init", "-q");
	await writeFile(join(own, name, "f"), "");
	for (const [key, value] of [
		["core.untrackedCache", "true"],
		["status.showUntrackedFiles", "all"],
	] as const)
		plain("config", key, value);
	plain("update-index", "--force-untracked-cache");
	// What changed just now isn't remembered.
	for (const one of [join(own, name), own]) await utimes(one, 1_700_000_000, 1_700_000_000);
	for (let n = 0; n < 3; n++) plain("status", "--short");
	const index = join(own, ".git", "index");
	const was = (await readFile(index)).subarray(0, -20).toString("latin1");
	await writeFile(index, signed(Buffer.from(was.replaceAll(`${name}\0`, `${away}\0`), "latin1")));
	const status = ["status", "--short", "--branch", "--ignore-submodules=all"];
	const out = await git(on, own, status, 10_000, context);
	assert.equal(out.exitCode, 0);
	assert.doesNotMatch(out.stdout, /secret/);
	assert.match(plain("--no-optional-locks", ...status), /secret/, "a plain git does list it");
	for (const one of [at, join(folder, "listed")]) await rm(one, { recursive: true });
});

it("tells by no order of a diff what a file holds that the configuration names", async () => {
	const at = join(folder, "ordered");
	await mkdir(at);
	const plain = (...args: string[]) => execFileSync("git", args, { cwd: at, stdio: "pipe" });
	plain("init", "-q");
	for (const name of ["a", "z"]) await writeFile(join(at, name), "one\n");
	plain("add", ".");
	for (const name of ["a", "z"]) await writeFile(join(at, name), "two\n");
	await writeFile(join(folder, ".git", "order"), "z\n");
	plain("config", "diff.orderFile", join(folder, ".git", "order"));
	assert.equal((await git(on, at, ["diff", "--name-only"], 10_000, context)).stdout, "a\nz\n");
	await rm(at, { recursive: true });
});

it("compares no file outside of the repository that the index names, seen from a folder in it too", async () => {
	const at = join(folder, "indexed");
	await mkdir(join(at, "sub"), { recursive: true });
	const plain = (...args: string[]) => execFileSync("git", args, { cwd: at, stdio: "pipe" });
	plain("init", "-q");
	await writeFile(join(at, "a..b.txt"), "one\n");
	plain("add", ".");
	await checkIndex(on, join(at, "sub"), context);
	for (const path of ["/etc/hosts", "../a.txt", "sub/../../a.txt"]) {
		await writeFile(join(at, ".git", "index"), indexOf(path));
		for (const cwd of [at, join(at, "sub")]) await assert.rejects(checkIndex(on, cwd, context), /outside/, path);
	}
	await rm(at, { recursive: true });
});

it("repeats no word of a file that the configuration names for attributes", async () => {
	const file = join(folder, ".git", "words");
	await writeFile(file, "a hunter2@x\n");
	execFileSync("git", ["config", "core.attributesFile", file], { cwd: folder });
	const { stderr } = await git(on, folder, ["diff", "HEAD"], 10_000, context);
	// Nor does git go by it.
	await writeFile(file, "* -diff\n");
	await writeFile(join(folder, "a.txt"), "changed\n");
	const { stdout } = await git(on, folder, ["diff", "--no-ext-diff", "HEAD", "--", "a.txt"], 10_000, context);
	assert.match(stdout, /\+changed/);
	execFileSync("git", ["config", "--unset", "core.attributesFile"], { cwd: folder });
	assert.doesNotMatch(stderr, /hunter2/);
	// Nor of one that git finds by itself.
	await writeFile(join(folder, ".gitattributes"), "a hunter2@x\n");
	assert.doesNotMatch((await git(on, folder, ["diff", "HEAD"], 10_000, context)).stderr, /hunter2/);
	await rm(join(folder, ".gitattributes"));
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
