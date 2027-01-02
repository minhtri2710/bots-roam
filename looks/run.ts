// Git, gh and find on a project's machine, run by this plugin itself: the program with its arguments and no shell, a time limit,
// and stdout kept to a bound. A repository's configuration is a stranger's: git gets options and an environment under which
// reading starts no program it names, as Pi Roam's own reviews do it (plugins/git/git-run.ts).
import { type Context, withCancel } from "@earendil-works/pi-roam/v1";
import type { MachineHost } from "@earendil-works/pi-roam/v1/server/environments";

type On = Pick<MachineHost, "env">;
/** `stdout` without what came before the character asked for. `cut`: there was more than the bound, and the program was stopped there. */
export type Output = { exitCode: number; stdout: string; stderr: string; cut: boolean };

const TIME_S = 20;
const STDERR_MAX = 4_096;
/** How many folders are looked up at once. */
const LOOKUPS = 32;
const NAMES_MAX = 64 * 1_024;
/** For the paths of all files of a repository. */
const PATHS_MAX = 64 * 1_024 * 1_024;

export const GIT_ENV = {
	GIT_OPTIONAL_LOCKS: "0",
	GIT_NO_LAZY_FETCH: "1",
	GIT_TERMINAL_PROMPT: "0",
	GIT_CONFIG_NOSYSTEM: "1",
	GIT_PAGER: "cat",
	LC_ALL: "C",
};
export const GIT_OPTIONS = [
	"--no-optional-locks",
	"--literal-pathspecs",
	...[
		"core.fsmonitor=false",
		"core.hooksPath=/dev/null",
		"core.quotepath=off",
		"core.pager=cat",
		"diff.external=",
		"diff.orderFile=/dev/null",
		// Of folders it remembers, which can be made up, git lists the files wherever they are.
		"core.untrackedCache=false",
		// Diff would write the index anew.
		"diff.autoRefreshIndex=false",
		// An index over many packs can name packs of another repository. Each pack has an index of its own.
		"core.multiPackIndex=false",
		// Git repeats words of it that it can't read.
		"core.attributesFile=/dev/null",
		// Names come from the commits, not from a file that the configuration names.
		"log.mailmap=false",
		// A submodule has a configuration of its own, which nothing here turns off: git isn't to go into one.
		"diff.submodule=short",
		"diff.ignoreSubmodules=all",
		"status.submoduleSummary=false",
		"log.showSignature=false",
		"color.ui=false",
	].flatMap((one) => ["-c", one]),
];
export const GH_ENV = {
	GH_PROMPT_DISABLED: "1",
	GH_NO_UPDATE_NOTIFIER: "1",
	GH_PAGER: "cat",
	NO_COLOR: "1",
	LC_ALL: "C",
};

async function run(
	{ env }: On,
	argv: readonly string[],
	{ cwd, vars, limit, from = 0 }: { cwd: string; vars: Record<string, string>; limit: number; from?: number },
	context: Context,
): Promise<Output> {
	const { context: own, cancel } = withCancel(context);
	const out: Output = { exitCode: 0, stdout: "", stderr: "", cut: false };
	let before = from;
	const done = await env.exec(
		argv,
		{
			cwd,
			timeout: TIME_S,
			env: vars,
			onOutput: (text, _context, { stream }) => {
				if (stream === "stderr") {
					out.stderr = (out.stderr + text).slice(0, STDERR_MAX);
					return;
				}
				if (out.cut) return;
				out.stdout += text.slice(before);
				before = Math.max(0, before - text.length);
				if (out.stdout.length <= limit) return;
				out.stdout = out.stdout.slice(0, limit);
				out.cut = true;
				cancel(new Error("enough output"));
			},
		},
		own,
	);
	if (out.cut) return out;
	if (done.ok) return { ...out, exitCode: done.value.exitCode };
	context.abortSignal?.throwIfAborted();
	const { code, message } = done.error;
	if (code === "spawn_error") {
		const there = await env.exists(cwd, context);
		if (there.ok && !there.value) throw new Error(`${argv[0]} can't run: the folder isn't there`);
	}
	const why = { timeout: "took too long", spawn_error: "can't be started on this machine: is it installed?" }[
		code as string
	];
	throw new Error(`${argv[0]} ${why ?? message}`);
}

/**
 * Runs `git <args>` in `cwd`. The filters and hooks its configuration names are off, so that status and diff run none. For diff,
 * show and log give --no-ext-diff and --no-textconv, and for status and diff --ignore-submodules=all: those can't be
 * turned off here.
 */
export async function git(
	on: On,
	cwd: string,
	args: readonly string[],
	limit: number,
	context: Context,
	from?: number,
): Promise<Output> {
	const list = ["git", ...GIT_OPTIONS, "config", "-z", "--name-only", "--get-regexp", "^(filter|hook)\\."];
	const named = await run(on, list, { cwd, vars: GIT_ENV, limit: NAMES_MAX }, context);
	// It ends with 1 where there is none.
	if (named.exitCode > 1) throw new Error(named.stderr);
	if (named.cut) throw new Error("git has too many filters and hooks in this repository's configuration");
	// Turned off under another name it would still run.
	if (named.stdout.includes("\ufffd"))
		throw new Error("git has a filter or hook in this repository's configuration whose name can't be told");
	const keys = named.stdout.split("\0");
	const drivers = new Set(keys.flatMap((key) => /^filter\.(.*)\.[^.]+$/s.exec(key)?.[1] ?? []));
	const hooks = new Set(keys.flatMap((key) => /^hook\.(.*)\.[^.]+$/s.exec(key)?.[1] ?? []));
	// As variables, not as -c: a name with "=" in it would end the key there and keep its filter.
	const off = [
		...[...drivers].flatMap((name) => [
			...["clean", "smudge", "process"].map((what) => [`filter.${name}.${what}`, ""] as const),
			[`filter.${name}.required`, "false"] as const,
		]),
		...[...hooks].map((name) => [`hook.${name}.enabled`, "false"] as const),
	];
	const vars: Record<string, string> = { ...GIT_ENV, GIT_CONFIG_COUNT: String(off.length) };
	for (const [at, [key, value]] of off.entries()) {
		vars[`GIT_CONFIG_KEY_${at}`] = key;
		vars[`GIT_CONFIG_VALUE_${at}`] = value;
	}
	const out = await run(on, ["git", ...GIT_OPTIONS, ...args], { cwd, vars, limit, from }, context);
	// Words of a .gitattributes, which a link can have git read elsewhere; the last line may be cut before it says so.
	const lines = out.stderr.split("\n").slice(0, out.stderr.length < STDERR_MAX ? undefined : -1);
	return { ...out, stderr: lines.filter((line) => !line.includes(" is not a valid attribute name")).join("\n") };
}

/** Runs `gh <args>` away from any repository: name the one meant with `--repo`. */
export const gh = (
	on: Pick<MachineHost, "env" | "home">,
	args: readonly string[],
	limit: number,
	context: Context,
	from?: number,
) => run(on, ["gh", ...args], { cwd: on.home, vars: GH_ENV, limit, from }, context);

/**
 * Whether git's own data in the folder `dir`, a full path, may go on elsewhere: a link, wherever it leads, as another can
 * follow there, or a list of borrowed objects. Hooks don't count: none runs here.
 */
export async function leadsAway(on: On, dir: string, context: Context): Promise<boolean> {
	// Asked of the file system itself, which may take one letter case for the other.
	const borrowed = await on.env.exists(`${dir}/objects/info/alternates`, context);
	if (!borrowed.ok || borrowed.value) return true;
	const argv = ["find", dir, "-type", "l", "-print0"];
	const find = () => whole(run(on, argv, { cwd: dir, vars: { LC_ALL: "C" }, limit: NAMES_MAX }, context), "find");
	// Git at work there takes files away while find goes through them.
	const again = (error: Error) => {
		if (/No such file/.test(error.message)) return find();
		throw error;
	};
	const found = await find().catch(again).catch(again).catch(again);
	return found.split("\0").some((path) => path !== "" && !`${path}/`.startsWith(`${dir}/hooks/`));
}

/**
 * Fails where the index of the repository that `cwd` is in names a file outside of it, by its path or behind a link: status and
 * diff would read that one.
 */
export async function checkIndex(on: On, cwd: string, context: Context): Promise<void> {
	const ask = (what: string) => whole(git(on, cwd, ["rev-parse", what], NAMES_MAX, context), "git");
	if ((await ask("--is-inside-work-tree")) !== "true\n") {
		const { exitCode, stderr } = await git(on, cwd, ["rev-parse", "--show-toplevel"], NAMES_MAX, context);
		// Without a working tree git reads no file of one: it compares commits alone.
		if (exitCode !== 0 && /^fatal: this operation must be run in a work tree$/m.test(stderr)) return;
		if (exitCode !== 0) throw new Error("git can't tell where this repository's working tree is");
		throw new Error(
			"this repository's working tree is in another folder, so status and diff aren't read here; log and show are",
		);
	}
	const top = (await ask("--show-toplevel")).replace(/\n$/, "");
	// From the top, wherever in the repository the folder is.
	const args = ["--no-literal-pathspecs", "ls-files", "-z", "--full-name", ":/"];
	const paths = (await whole(git(on, cwd, args, PATHS_MAX, context), "git")).split("\0");
	if (paths.some((path) => path.startsWith("/") || (path.includes("..") && path.split("/").includes(".."))))
		throw new Error("git's index names a file outside of this repository");
	// Git takes a file behind a link for deleted, and yet diff can read it there.
	const gone = ["diff-files", "-z", "--name-only", "--diff-filter=D"];
	const files = (await whole(git(on, cwd, gone, PATHS_MAX, context), "git")).split("\0");
	await checkFolders(on, top, files, context);
}

/** Fails where a folder of `files`, paths in the folder `top`, leads out of it, or where that can't be told. */
async function checkFolders({ env }: On, top: string, files: readonly string[], context: Context): Promise<void> {
	const unread = "so status and diff aren't read here; log and show are";
	const own = await env.canonicalPath(top, context);
	if (!own.ok) throw new Error(`this repository can't be looked up, ${unread}`);
	const isThere = async (folder: string) => {
		const at = await env.canonicalPath(`${top}/${folder}`, context);
		const isGone = !at.ok && (at.error.code === "not_found" || at.error.code === "not_directory");
		// A name that isn't told as it is would have another folder looked up.
		if (folder.includes("\ufffd") || (!at.ok && !isGone))
			throw new Error(`${JSON.stringify(folder)} can't be looked up, ${unread}`);
		if (at.ok && !`${at.value}/`.startsWith(`${own.value}/`))
			throw new Error(`${JSON.stringify(folder)} leads out of this repository, ${unread}`);
		return at.ok;
	};
	// From the top down: below a folder that is gone there is nothing to look up.
	let left = files.map((path) => path.split("/").slice(0, -1));
	for (let depth = 1; ; depth++) {
		left = left.filter((parts) => parts.length >= depth);
		const folderOf = (parts: readonly string[]) => parts.slice(0, depth).join("/");
		const folders = [...new Set(left.map(folderOf))];
		if (folders.length === 0) return;
		const there = new Set<string>();
		for (let at = 0; at < folders.length; at += LOOKUPS) {
			const some = folders.slice(at, at + LOOKUPS);
			const found = await Promise.all(some.map(isThere));
			for (const [n, folder] of some.entries()) if (found[n]) there.add(folder);
		}
		left = left.filter((parts) => there.has(folderOf(parts)));
	}
}

/** The stdout of a program that has to end well and whole; else its first words of complaint. */
export async function whole(running: Promise<Output>, what: string): Promise<string> {
	const { exitCode, stdout, stderr, cut } = await running;
	if (cut) throw new Error(`${what}: more output than a look reads`);
	if (exitCode !== 0) throw new Error(`${what}: ${stderr.trim().split("\n")[0] || `it ended with ${exitCode}`}`);
	return stdout;
}

/** The repository on github.com that `git remote -v` names, as owner/name. The remotes in the order gh prefers them. */
export function githubRepo(remotes: string): string | null {
	const urls = new Map<string, string>();
	for (const line of remotes.split("\n")) {
		const [, name, url] = /^(\S+)\t(\S+) \(fetch\)/.exec(line) ?? [];
		if (name !== undefined && url !== undefined) urls.set(name, url);
	}
	const order = ["upstream", "github", "origin"].flatMap((name) => urls.get(name) ?? []);
	for (const url of [...order, ...urls.values()]) {
		const [, web, host = "", path = ""] =
			/^(https?|ssh|git):\/\/(?:[^@/]*@)?([^/:]+)(?::\d+)?\/(.+)$/.exec(url) ??
			/^()(?:[^@/:]*@)?([^/:]+):(.+)$/.exec(url) ??
			[];
		// A host without a dot is a name from the ssh configuration, such as github-work.
		const named = (web === "" || web === "ssh") && /^[^.]*github[^.]*$/i.test(host);
		const known = named || /^(www\.|ssh\.)?github\.com$/i.test(host);
		const repo = path.replace(/\/+$/, "").replace(/\.git$/, "");
		if (known && /^[A-Za-z0-9][\w-]*\/(?!\.\.?$)[\w.-]+$/.test(repo)) return repo;
	}
	return null;
}
