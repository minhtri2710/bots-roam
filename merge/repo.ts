// What Bots itself reads of a pull request, from GitHub and from a clone it makes, and the one command that merges. Programs
// run with their arguments and no shell. Nothing here takes a word of an agent for a fact.
import type { Context } from "@earendil-works/pi-roam/v1";
import type { ExecutionEnv } from "@earendil-works/pi-roam/v1/server";
import { GH_ENV, GIT_ENV, GIT_OPTIONS } from "../looks/run.ts";
import type { Why } from "./contract.ts";
import { checkFiles, deployFiles, guarded, kindOf, repoOf, sameRepo } from "./rules.ts";

const GH_S = 30;
const GIT_S = 60;
const FETCH_S = 600;
const MERGE_S = 60;
const SAID_MAX = 1_000;
const OUT_MAX = 64 * 1_024 * 1_024;
const SHA = /^[\da-f]{40}$/;
const BRANCH = /^(?![-/])(?!.*(?:\.\.|@\{|\/\/))[\w./@+#=-]{1,250}$/;

/** Why a pull request isn't merged this way: nothing is wrong with Bots. */
export class Not extends Error {
	readonly why: Why;
	constructor(why: Why, detail: string) {
		super(detail);
		this.why = why;
	}
}

type Ran = { exitCode: number; stdout: string; stderr: string };
type How = { cwd: string; seconds: number; vars: Record<string, string> };
async function run(env: ExecutionEnv, argv: string[], { cwd, seconds, vars }: How, ctx: Context): Promise<Ran> {
	const out = { stdout: "", stderr: "" };
	const done = await env.exec(
		argv,
		{
			...{ cwd, timeout: seconds, env: vars },
			onOutput: (text, _context, { stream }) => {
				if (out[stream].length <= OUT_MAX) out[stream] += text;
			},
		},
		ctx,
	);
	ctx.abortSignal?.throwIfAborted();
	if (!done.ok) throw new Error(`${argv[0]} didn't end: ${done.error.code}`);
	if (out.stdout.length > OUT_MAX) throw new Error(`${argv[0]} answered too much`);
	return { exitCode: done.value.exitCode, ...out };
}

/** Else git on a Mac takes a path for another spelling of it, and finds no change there. */
const AS_STORED = ["-c", "core.precomposeunicode=false"];
/** No filter of the account's own, such as Git LFS: the suite gets the files that the reviewer reads. */
const NO_ACCOUNT = { GIT_CONFIG_GLOBAL: "/dev/null" };
export type At = { readonly env: ExecutionEnv; readonly folder: string };

/** What GitHub's API answers; throws for anything but an answer. */
async function api({ env, folder }: At, path: string, ctx: Context): Promise<unknown> {
	const argv = ["gh", "api", "--hostname", "github.com", "--method", "GET", path];
	const ran = await run(env, argv, { cwd: folder, seconds: GH_S, vars: GH_ENV }, ctx);
	if (ran.exitCode !== 0) throw new Not("github", `${path}: ${ran.stderr.trim().slice(0, SAID_MAX)}`);
	try {
		return JSON.parse(ran.stdout) as unknown;
	} catch {
		throw new Not("github", `${path}: no answer that can be read`);
	}
}

/** The field of an answer at `keys`, which must be of type `type`: a missing one is no answer. */
function field<T extends "string" | "number" | "boolean">(
	from: unknown,
	type: T,
	...keys: (string | number)[]
): { string: string; number: number; boolean: boolean }[T] {
	const found = keys.reduce<unknown>((now, key) => (now as Record<string | number, unknown> | null)?.[key], from);
	if (typeof found !== type) throw new Not("github", `GitHub's answer has no ${keys.join(".")}`);
	return found as never;
}

/** The pull request as it is now. */
export type Pulled = { repo: string; main: string; base: string; sha: string; branch: string; createdAt: number };

/**
 * Reads the pull request and refuses one that isn't open, from a branch of the same repository and into its main branch,
 * and a repository that has checks or where a merge may by itself deploy.
 */
export async function pulled(at: At, asked: string, number: number, ctx: Context): Promise<Pulled> {
	const get = (path: string) => api(at, `repos/${asked}${path}`, ctx);
	const [repository, pull] = await Promise.all([get(""), get(`/pulls/${number}`)]);
	const repo = field(repository, "string", "full_name");
	if (!sameRepo(repo, asked)) throw new Not("pull", `${asked} is ${repo} now`);
	const main = field(repository, "string", "default_branch");
	const branch = field(pull, "string", "head", "ref");
	const sha = field(pull, "string", "head", "sha");
	if (field(pull, "number", "number") !== number) throw new Not("github", "GitHub answered another pull request");
	if (field(pull, "string", "state") !== "open" || field(pull, "boolean", "merged"))
		throw new Not("pull", "the pull request isn't open");
	if (field(pull, "boolean", "draft")) throw new Not("pull", "the pull request is a draft");
	const ends = [field(pull, "string", "base", "repo", "full_name"), (pull as Head).head?.repo?.full_name ?? ""];
	if (!ends.every((one) => sameRepo(one, repo))) throw new Not("pull", "its branch is in another repository");
	if (field(pull, "string", "base", "ref") !== main) throw new Not("pull", `it isn't into ${main}`);
	if (branch === main) throw new Not("pull", "its branch is the main branch");
	if (!BRANCH.test(main) || !BRANCH.test(branch) || !SHA.test(sha)) throw new Not("github", "a name can't be read");
	if (!field(repository, "boolean", "allow_merge_commit"))
		throw new Not("pull", "the repository allows no merge commits");
	const base = await mainNow(at, repo, main, ctx);
	await checkless(at, { repo, main, base, sha, pages: field(repository, "boolean", "has_pages") }, ctx);
	const createdAt = Date.parse(field(pull, "string", "created_at"));
	return { repo, main, base, sha, branch, createdAt };
}
type Head = { head?: { repo?: { full_name?: string } | null } };

/** The commit of the main branch now. */
export async function mainNow(at: At, repo: string, main: string, ctx: Context): Promise<string> {
	const sha = field(await api(at, `repos/${repo}/git/ref/heads/${main}`, ctx), "string", "object", "sha");
	if (!SHA.test(sha)) throw new Not("github", "GitHub's answer has no commit");
	return sha;
}

type Repo = { repo: string; main: string; base: string; sha: string; pages: boolean };
/** Throws where GitHub shows any check, or anything that starts at a merge; the files of both commits are looked at apart. */
async function checkless(at: At, { repo, main, base, sha, pages }: Repo, ctx: Context): Promise<void> {
	const get = (path: string) => api(at, `repos/${repo}${path}`, ctx);
	const count = async (path: string) => field(await get(path), "number", "total_count");
	const list = async (path: string) => {
		const found = await get(path);
		if (!Array.isArray(found)) throw new Not("github", `${path}: no list`);
		return found as unknown[];
	};
	const shown = await Promise.all([
		count("/actions/workflows?per_page=1").then((some) => some > 0 && "workflows"),
		...[base, sha].flatMap((commit) => [
			count(`/commits/${commit}/check-runs?per_page=1&filter=all`).then((some) => some > 0 && "checks"),
			count(`/commits/${commit}/status?per_page=1`).then((some) => some > 0 && "statuses"),
			// Apps that check nothing have one too, which stays queued without a run.
			get(`/commits/${commit}/check-suites?per_page=100`).then((found) => {
				const suites = (found as { check_suites?: { status?: string; latest_check_runs_count?: number }[] })
					.check_suites;
				if (!Array.isArray(suites) || field(found, "number", "total_count") > suites.length)
					throw new Not("github", "the check suites can't all be read");
				return suites.some((one) => one.status !== "queued" || one.latest_check_runs_count !== 0) && "check suites";
			}),
		]),
		get(`/branches/${main}`).then((found) => {
			if (!field(found, "boolean", "protected")) return false;
			const needs = (
				found as { protection?: { required_status_checks?: { contexts?: unknown[]; checks?: unknown[] } } }
			).protection?.required_status_checks;
			return needs === undefined || (needs.contexts?.length ?? 1) + (needs.checks?.length ?? 1) > 0
				? "required checks"
				: false;
		}),
		list(`/rules/branches/${main}?per_page=100`).then((rules) =>
			rules.length === 100 ||
			rules.some((one) =>
				["required_status_checks", "workflows", "required_deployments", "code_scanning", "merge_queue"].includes(
					String((one as { type?: unknown }).type),
				),
			)
				? "rules that need checks"
				: false,
		),
	]);
	const has = [...new Set(shown.filter((one) => one !== false))];
	if (has.length > 0) throw new Not("ci", `GitHub shows ${has.join(", ")}`);
	const [hooks, deployments] = await Promise.all([list("/hooks"), list("/deployments?per_page=1")]);
	const starts = [
		pages && "GitHub Pages",
		hooks.some((one) => (one as { active?: unknown }).active !== false) && "a webhook",
		deployments.length > 0 && "deployments",
	].filter((one) => one !== false);
	if (starts.length > 0) throw new Not("deploys", `GitHub shows ${starts.join(", ")}`);
}

/** A bare clone of its own, from which Bots reads; the suite gets another. */
export class Clone {
	readonly #env: ExecutionEnv;
	readonly folder: string;
	readonly #git: string;
	constructor({ env, folder }: At) {
		this.#env = env;
		this.folder = folder;
		this.#git = `${folder}/read.git`;
	}

	/** `account`: with the account's own settings, which a fetch may need to get through. */
	async #run(args: string[], ctx: Context, seconds = GIT_S, cwd = this.folder, account = false): Promise<Ran> {
		const vars = { ...GIT_ENV, ...(account ? {} : NO_ACCOUNT), GIT_INDEX_FILE: `${this.folder}/index` };
		return run(this.#env, ["git", ...GIT_OPTIONS, ...AS_STORED, ...args], { cwd, seconds, vars }, ctx);
	}
	async git(args: string[], ctx: Context, seconds?: number, account?: boolean): Promise<string> {
		const ran = await this.#run([`--git-dir=${this.#git}`, ...args], ctx, seconds, undefined, account);
		if (ran.exitCode !== 0) throw new Error(`git ${args[0]}: ${ran.stderr.trim().slice(0, SAID_MAX)}`);
		return ran.stdout;
	}
	/** Whether it ends with 0, and not with 1; throws for any other end. */
	async says(args: string[], ctx: Context): Promise<boolean> {
		const { exitCode, stderr } = await this.#run([`--git-dir=${this.#git}`, ...args], ctx);
		if (exitCode > 1) throw new Error(`git ${args[0]}: ${stderr.trim().slice(0, SAID_MAX)}`);
		return exitCode === 0;
	}

	/** Whether `commit` is known here and a part of `sha`. */
	async holds(sha: string, commit: string, ctx: Context): Promise<boolean> {
		const args = [`--git-dir=${this.#git}`, "merge-base", "--is-ancestor", commit, sha];
		return (await this.#run(args, ctx)).exitCode === 0;
	}

	/** Gets both commits from GitHub; throws `Not` when they aren't those GitHub's API named. */
	async fetch({ repo, main, base, sha }: Pulled, number: number, ctx: Context): Promise<void> {
		const made = await this.#run(["init", "--quiet", "--bare", "--initial-branch=none", this.#git], ctx);
		if (made.exitCode !== 0) throw new Error(`git init: ${made.stderr.trim().slice(0, SAID_MAX)}`);
		await this.git(
			[
				// The one sign-in that is used is gh's.
				...["-c", "credential.helper=", "-c", "credential.helper=!gh auth git-credential"],
				...["fetch", "--quiet", "--no-tags", "--no-write-fetch-head", "--no-recurse-submodules"],
				`https://github.com/${repo}.git`,
				...[`+refs/heads/${main}:refs/heads/base`, `+refs/pull/${number}/head:refs/heads/head`],
			],
			ctx,
			FETCH_S,
			true,
		);
		if ((await this.commit("head", ctx)) !== sha || (await this.commit("base", ctx)) !== base)
			throw new Not("moved", "a commit came while it was read");
	}
	commit = async (ref: string, ctx: Context): Promise<string> =>
		(await this.git(["rev-parse", "--verify", `${ref}^{commit}`], ctx)).trim();
	tree = async (sha: string, ctx: Context): Promise<string> =>
		(await this.git(["rev-parse", "--verify", `${sha}^{tree}`], ctx)).trim();
	paths = async (sha: string, ctx: Context): Promise<string[]> =>
		(await this.git(["ls-tree", "-r", "-z", "--name-only", sha], ctx)).split("\0").filter(Boolean);
	/** Each changed file, a renamed one by both of its names, with the letter git gives the change. */
	async changed(base: string, sha: string, ctx: Context): Promise<{ how: string; path: string }[]> {
		const said = await this.git(["diff", "--no-ext-diff", "--no-renames", "--name-status", "-z", base, sha], ctx);
		const parts = said.split("\0");
		return parts.flatMap((how, at) => (at % 2 === 0 && how !== "" ? [{ how, path: parts[at + 1]! }] : []));
	}
	/** Files that a commit on the way changed and that are in the end as they were. */
	async undone(base: string, sha: string, ctx: Context): Promise<string[]> {
		const said = await this.git(
			["log", "-m", "--no-renames", "--name-only", "--format=", "-z", `${base}..${sha}`],
			ctx,
		);
		const ended = new Set((await this.changed(base, sha, ctx)).map(({ path }) => path));
		const before = new Set(await this.paths(base, ctx));
		const after = new Set(await this.paths(sha, ctx));
		return [...new Set(said.split("\0"))].filter(
			(path) => path !== "" && !ended.has(path) && !(before.has(path) && after.has(path)),
		);
	}
	/** The change of one file; `--text`, as a .gitattributes of the branch may call a file of code binary. */
	diff = (base: string, sha: string, path: string, ctx: Context): Promise<string> =>
		this.git(
			[
				"diff",
				"--no-ext-diff",
				"--no-textconv",
				"--no-renames",
				"--text",
				"--submodule=short",
				base,
				sha,
				"--",
				path,
			],
			ctx,
		);
	/** A file as it is in the commit; undefined where there is none. */
	async file(sha: string, path: string, ctx: Context): Promise<string | undefined> {
		if (!(await this.paths(sha, ctx)).includes(path)) return undefined;
		const at = (await this.git(["ls-tree", "-z", sha, "--", path], ctx)).split("\0")[0] ?? "";
		const found = /^\d+ blob ([\da-f]+)\t/.exec(at)?.[1];
		return found === undefined ? undefined : this.git(["cat-file", "blob", found], ctx);
	}
	async search(sha: string, text: string, ctx: Context): Promise<string> {
		const args = ["grep", "--no-color", "-n", "-I", "--fixed-strings", "-e", text, sha];
		const ran = await this.#run([`--git-dir=${this.#git}`, ...args], ctx);
		return ran.exitCode === 0 ? ran.stdout.replaceAll(`${sha}:`, "") : "";
	}

	/** A clean checkout of `sha` for the suite, which shares no file with this clone; its folder. */
	async checkout(repo: string, sha: string, ctx: Context): Promise<string> {
		const to = `${this.folder}/checkout`;
		const git = async (args: string[], seconds?: number, cwd?: string) => {
			const { exitCode, stderr } = await this.#run(args, ctx, seconds, cwd);
			if (exitCode !== 0) throw new Error(`git ${args[0]}: ${stderr.trim().slice(0, SAID_MAX)}`);
		};
		await git(["clone", "--quiet", "--no-hardlinks", "--no-checkout", "--branch=head", this.#git, to], FETCH_S);
		await git(["remote", "set-url", "origin", `https://github.com/${repo}.git`], GIT_S, to);
		// With an index of its own, not the one this clone compares with.
		const vars = { ...GIT_ENV, ...NO_ACCOUNT, GIT_INDEX_FILE: `${to}/.git/index` };
		const own = ["-c", "core.hooksPath=/dev/null", "-c", "core.attributesFile=/dev/null"];
		const argv = ["git", ...AS_STORED, ...own, "checkout", "--quiet", "--detach", sha];
		const ran = await run(this.#env, argv, { cwd: to, seconds: FETCH_S, vars }, ctx);
		if (ran.exitCode !== 0) throw new Error(`git checkout: ${ran.stderr.trim().slice(0, SAID_MAX)}`);
		return to;
	}
	/** Whether the files of `sha` lie in `folder` as they are in the commit. Read by this clone, not by the one there. */
	async isIntact(folder: string, sha: string, ctx: Context): Promise<boolean> {
		await this.git(["read-tree", sha], ctx);
		const at = [`--git-dir=${this.#git}`, `--work-tree=${folder}`];
		await this.#run([...at, "update-index", "-q", "--refresh"], ctx, GIT_S, folder);
		const ran = await this.#run([...at, "diff-files", "--quiet", "--ignore-submodules=none"], ctx, GIT_S, folder);
		if (ran.exitCode > 1) throw new Error("git can't compare the checkout");
		return ran.exitCode === 0;
	}
}

/**
 * Refuses a change that isn't on top of the main branch as it is now, files of a service that checks or deploys in either
 * commit, and a change that people decide on. Answers the tree of the head.
 */
export async function fit(clone: Clone, { repo, base, sha }: Pulled, ctx: Context): Promise<string> {
	if (base === sha || !(await clone.says(["merge-base", "--is-ancestor", base, sha], ctx)))
		throw new Not("behind", "the main branch as it is now isn't in the branch: bring it in");
	const [before, after] = [await clone.paths(base, ctx), await clone.paths(sha, ctx)];
	const all = [...new Set([...before, ...after])];
	const checks = checkFiles(all);
	if (checks.length > 0) throw new Not("ci", `the repository has ${shortly(checks)}`);
	const deploys = deployFiles(all);
	if (deploys.length > 0) throw new Not("deploys", `the repository has ${shortly(deploys)}`);
	const kinds = [kindOf(repo, undefined)];
	// A plugin may lie in a folder of a larger repository.
	for (const [commit, paths] of [[base, before] as const, [sha, after] as const])
		for (const path of paths.filter((one) => /(?:^|\/)plugin\.json$/.test(one)))
			kinds.push(kindOf(repo, nameIn((await clone.file(commit, path, ctx)) ?? "")));
	const changed = (await clone.changed(base, sha, ctx)).map(({ path }) => path);
	const asks = [...new Set(kinds.flatMap((kind) => guarded(kind, changed)))];
	if (asks.length > 0) throw new Not("guarded", `it changes ${shortly(asks)}`);
	if (/^160000 /m.test(await clone.git(["ls-tree", "-r", sha], ctx)))
		throw new Not("guarded", "the repository has a submodule, which this way neither checks out nor reads");
	return clone.tree(sha, ctx);
}
const nameIn = (text: string): string | undefined => {
	try {
		return String((JSON.parse(text) as { name?: unknown }).name);
	} catch {
		return undefined;
	}
};
const SHORT = 5;
const shortly = (paths: readonly string[]): string =>
	paths.slice(0, SHORT).join(", ") + (paths.length > SHORT ? ` and ${paths.length - SHORT} more` : "");

/**
 * The branch and repository of the git worktree at `folder`, both made after `since`; a `Not` says why there is none.
 * `from`: the commit the branch was made at.
 */
export async function ownBranch(
	env: ExecutionEnv,
	folder: string,
	since: number,
	ctx: Context,
): Promise<{ branch: string; repo: string | undefined; from: string }> {
	const git = async (...args: string[]) => {
		const how = { cwd: folder, seconds: GIT_S, vars: GIT_ENV };
		const ran = await run(env, ["git", ...GIT_OPTIONS, ...args], how, ctx);
		return ran.exitCode === 0 ? ran.stdout.replace(/\n$/, "") : undefined;
	};
	const paths = ["--git-common-dir", "--git-dir", "--show-toplevel"];
	const found = await git("rev-parse", "--path-format=absolute", ...paths);
	const [common, own, root] = found?.split("\n") ?? [];
	if (found === undefined || common === own)
		throw new Not("branch", "the job's session isn't in a worktree of its own");
	const link = await env.fileInfo(`${root}/.git`, ctx);
	if (!link.ok || link.value.mtimeMs < since) throw new Not("branch", "the worktree is older than the job");
	// In full: the short name is another where a tag has it too.
	const branch = /^refs\/heads\/(.+)$/.exec((await git("symbolic-ref", "--quiet", "HEAD")) ?? "")?.[1];
	if (branch === undefined) throw new Not("branch", "the job's worktree is on no branch");
	const log = await git("reflog", "show", "--date=unix", "--format=%H %gd", `refs/heads/${branch}`, "--");
	const [, from, at] = /^([\da-f]{40}) .*@\{(\d+)\}$/.exec(log?.split("\n").at(-1) ?? "") ?? [];
	// It tells whole seconds.
	if (from === undefined || (Number(at) + 1) * 1_000 <= since)
		throw new Not("branch", "nothing shows that the job made its branch");
	return { branch, from, repo: repoOf((await git("config", "--get", "remote.origin.url")) ?? "") };
}

export type Merged = { sha: string; tree: string; parents: string[] };

/** What became of the pull request: its merge commit, null while it isn't merged. */
export async function mergedAs(
	at: At,
	repo: string,
	number: number,
	sha: string,
	ctx: Context,
): Promise<Merged | null> {
	const pull = await api(at, `repos/${repo}/pulls/${number}`, ctx);
	if (!field(pull, "boolean", "merged")) return null;
	const merge = field(pull, "string", "merge_commit_sha");
	if (field(pull, "string", "head", "sha") !== sha) return { sha: merge, tree: "", parents: [] };
	const commit = await api(at, `repos/${repo}/git/commits/${merge}`, ctx);
	const parents = (commit as { parents?: { sha?: unknown }[] }).parents ?? [];
	return { sha: merge, tree: field(commit, "string", "tree", "sha"), parents: parents.map((one) => String(one.sha)) };
}

/** Merges exactly `sha`, once. How it ended is asked of GitHub, not read from here. */
export async function merge(
	{ env, folder }: At,
	repo: string,
	number: number,
	sha: string,
	ctx: Context,
): Promise<string> {
	const argv = [
		"gh",
		"pr",
		"merge",
		String(number),
		"--repo",
		`github.com/${repo}`,
		"--merge",
		"--match-head-commit",
		sha,
	];
	const ran = await run(env, argv, { cwd: folder, seconds: MERGE_S, vars: GH_ENV }, ctx);
	return ran.exitCode === 0 ? "" : ran.stderr.trim().slice(0, SAID_MAX) || `gh ended with ${ran.exitCode}`;
}
