// A repository on a made-up GitHub for the tests of merging: a bare one on disk, which git reaches by github.com's address,
// and a gh that answers from a file and merges there. No real repository and no network.
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { chmod, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

/** Answers the API as far as Bots asks it. `gh pr merge` makes the merge commit in the bare repository. */
const GH = `#!${process.execPath}
const { execFileSync } = require("node:child_process");
const { readFileSync, appendFileSync, writeFileSync } = require("node:fs");
const { join } = require("node:path");
const args = process.argv.slice(2);
appendFileSync(join(__dirname, "calls"), JSON.stringify(args) + "\\n");
const fileOf = (name) => join(__dirname, name.replace("/", "+") + ".json");
const all = {};
const load = (name) => { try { all[name] = JSON.parse(readFileSync(fileOf(name), "utf8")); } catch {} return all[name]; };
const end = (words) => { process.stderr.write(words + "\\n"); process.exit(1); };
const flag = (name) => args[args.indexOf("--" + name) + 1];
const git = (repo, ...more) => execFileSync("git", ["-c", "user.name=T", "-c", "user.email=t@example.invalid", "--git-dir=" + all[repo].git, ...more], { encoding: "utf8" }).trim();
const out = (answer) => { process.stdout.write(JSON.stringify(answer)); process.exit(0); };
if (args[0] === "api") {
	const path = args.at(-1).split("?")[0];
	const name = path.split("/").slice(1, 3).join("/");
	if (load(name) === undefined) end("gh: Not Found (HTTP 404)");
	const said = all[name];
	const rest = path.slice(("repos/" + name).length);
	if (said.fail && rest.includes(said.fail)) end("gh: Bad Gateway (HTTP 502)");
	const asked = /^\\/pulls\\/(\\d+)$/.exec(rest);
	const pull = asked === null ? undefined : said.pulls[asked[1]];
	const head = pull && git(name, "rev-parse", "refs/heads/" + pull.branch);
	if (pull) git(name, "update-ref", "refs/pull/" + pull.number + "/head", head);
	if (rest === "") out({ full_name: name, default_branch: "main", allow_merge_commit: true, has_pages: said.pages === true });
	if (pull) out({
		number: pull.number, state: pull.merged ? "closed" : (pull.state ?? "open"), merged: !!pull.merged, draft: pull.draft === true,
		merge_commit_sha: pull.merged ?? null, created_at: pull.createdAt,
		head: { ref: pull.branch, sha: pull.headAtMerge ?? head, repo: { full_name: pull.from ?? name } },
		base: { ref: pull.into ?? "main", repo: { full_name: name } },
	});
	if (rest === "/git/ref/heads/main") out({ object: { sha: git(name, "rev-parse", "refs/heads/main") } });
	if (rest === "/actions/workflows") out({ total_count: said.workflows ?? 0 });
	if (rest.endsWith("/check-runs")) out({ total_count: said.checks ?? 0 });
	if (rest.endsWith("/status")) out({ total_count: said.statuses ?? 0 });
	if (rest.endsWith("/check-suites")) out({ total_count: 1, check_suites: [{ status: said.suite ?? "queued", latest_check_runs_count: 0 }] });
	if (rest === "/branches/main") out({ protected: said.required === true, protection: { required_status_checks: { contexts: said.required ? ["ci"] : [], checks: [] } } });
	if (rest === "/rules/branches/main") out(said.rules ?? []);
	if (rest === "/hooks") out(said.hooks ?? []);
	if (rest === "/deployments") out(said.deployments ?? []);
	if (rest.startsWith("/git/commits/")) {
		const sha = rest.slice("/git/commits/".length);
		const [tree, ...parents] = git(name, "show", "-s", "--format=%T %P", sha).split(" ");
		out({ sha, tree: { sha: tree }, parents: parents.map((one) => ({ sha: one })) });
	}
	end("gh: Not Found (HTTP 404)");
}
if (args[0] === "pr" && args[1] === "merge") {
	const name = flag("repo").replace("github.com/", "");
	const said = load(name);
	const pull = said.pulls[args[2]];
	const head = git(name, "rev-parse", "refs/heads/" + pull.branch);
	if (flag("match-head-commit") !== head) end("Head branch was modified. Review and try the merge again.");
	if (said.slow) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, said.slow);
	if (said.refuses) end("GraphQL: Pull Request is not mergeable");
	if (said.races) git(name, "update-ref", "refs/heads/main", said.races);
	const main = git(name, "rev-parse", "refs/heads/main");
	const tree = git(name, "merge-tree", "--write-tree", main, head).split("\\n")[0];
	const merge = git(name, "commit-tree", tree, "-p", main, "-p", head, "-m", "Merge");
	git(name, "update-ref", "refs/heads/main", merge);
	pull.merged = merge;
	pull.headAtMerge = head;
	writeFileSync(fileOf(name), JSON.stringify(said));
	if (said.silent) end("error connecting to api.github.com");
	process.exit(0);
}
end("unknown command");
`;

type Pull = { number: number; branch: string; createdAt: string; [key: string]: unknown };
type Said = { git: string; pulls: Record<number, Pull>; [key: string]: unknown };
export const git = (folder: string, ...args: string[]): string =>
	execFileSync("git", ["-c", "user.name=T", "-c", "user.email=t@example.invalid", ...args], {
		cwd: folder,
		encoding: "utf8",
		env: { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1" },
		stdio: ["ignore", "pipe", "pipe"],
	}).trim();

export type Hub = Awaited<ReturnType<typeof hub>>;
/** Puts the made-up gh before the real one, and sends git there too, for this process and what it starts. */
export async function hub() {
	const home = await mkdtemp(join(tmpdir(), "bots-hub-"));
	const bin = join(home, "bin");
	await mkdir(bin);
	await writeFile(join(bin, "gh"), GH);
	await chmod(join(bin, "gh"), 0o755);
	const before = { ...process.env };
	// Else a suite that runs node --test here takes itself for a part of this test and runs nothing.
	delete process.env.NODE_TEST_CONTEXT;
	Object.assign(process.env, {
		PATH: `${bin}:${process.env.PATH}`,
		GIT_CONFIG_COUNT: "1",
		GIT_CONFIG_KEY_0: `url.${home}/repos/.insteadOf`,
		GIT_CONFIG_VALUE_0: "https://github.com/",
	});
	const fileOf = (repo: string) => join(bin, `${repo.replace("/", "+")}.json`);
	const says = (repo: string) => JSON.parse(readFileSync(fileOf(repo), "utf8")) as Said;
	/** What GitHub says of a repository from now on. */
	const say = (repo: string, fields: Record<string, unknown>) =>
		writeFileSync(fileOf(repo), JSON.stringify({ ...says(repo), ...fields }));
	const sayPull = (repo: string, fields: Partial<Pull>, number = 7) => {
		const { pulls } = says(repo);
		say(repo, { pulls: { ...pulls, [number]: { ...pulls[number], ...fields, number } } });
	};
	return {
		home,
		say,
		sayPull,
		says,
		/** What gh was called with. */
		calls: (): string[][] =>
			existsSync(join(bin, "calls"))
				? readFileSync(join(bin, "calls"), "utf8")
						.trim()
						.split("\n")
						.map((one) => JSON.parse(one) as string[])
				: [],
		/** A repository with these files on main, cloned into `folder`. */
		async repo(name: string, folder: string, files: Record<string, string>): Promise<void> {
			const bare = join(home, "repos", `${name}.git`);
			await mkdir(bare, { recursive: true });
			git(bare, "init", "-q", "--bare", "-b", "main");
			git(folder, "init", "-q", "-b", "main");
			git(folder, "remote", "add", "origin", `https://github.com/${name}.git`);
			await put(folder, files, "First");
			git(folder, "push", "-q", "origin", "main");
			writeFileSync(fileOf(name), JSON.stringify({ git: bare, pulls: {} }));
		},
		async close() {
			for (const key of ["PATH", "GIT_CONFIG_COUNT", "GIT_CONFIG_KEY_0", "GIT_CONFIG_VALUE_0"])
				if (before[key] === undefined) delete process.env[key];
				else process.env[key] = before[key];
			await rm(home, { recursive: true, force: true });
		},
	};
}

/** Writes the files and commits them; the commit. */
export async function put(folder: string, files: Record<string, string>, message = "Change"): Promise<string> {
	for (const [path, text] of Object.entries(files)) {
		await mkdir(join(folder, path, ".."), { recursive: true });
		await writeFile(join(folder, path), text);
	}
	git(folder, "add", "-A");
	git(folder, "commit", "-q", "--allow-empty", "-m", message);
	return git(folder, "rev-parse", "HEAD");
}
