// Git and gh on a project's machine, run by this plugin itself: the program with its arguments and no shell, a time limit,
// and stdout kept to a bound. A repository's configuration is a stranger's: git gets options and an environment under which
// reading starts no program it names, as Pi Roam's own reviews do it (plugins/git/git-run.ts).
import { type Context, withCancel } from "@earendil-works/pi-roam/v1";
import type { MachineHost } from "@earendil-works/pi-roam/v1/server/environments";

type On = Pick<MachineHost, "env">;
/** `cut`: there was more than the bound, and the program was stopped there. */
export type Output = { exitCode: number; stdout: string; stderr: string; cut: boolean };

const TIME_S = 20;
/** A Trash on another volume may have to copy. */
const TRASH_S = 300;
const STDERR_MAX = 4_096;
const NAMES_MAX = 64 * 1_024;

const GIT_ENV = {
	GIT_OPTIONAL_LOCKS: "0",
	GIT_NO_LAZY_FETCH: "1",
	GIT_TERMINAL_PROMPT: "0",
	GIT_CONFIG_NOSYSTEM: "1",
	GIT_PAGER: "cat",
	LC_ALL: "C",
};
const GIT_OPTIONS = [
	"--no-optional-locks",
	"--literal-pathspecs",
	...[
		"core.fsmonitor=false",
		"core.hooksPath=/dev/null",
		"core.quotepath=off",
		"core.pager=cat",
		"diff.external=",
		// A submodule has a configuration of its own, which nothing here turns off: git isn't to go into one.
		"diff.submodule=short",
		"diff.ignoreSubmodules=all",
		"status.submoduleSummary=false",
		"log.showSignature=false",
		"color.ui=false",
	].flatMap((one) => ["-c", one]),
];
const GH_ENV = { GH_PROMPT_DISABLED: "1", GH_NO_UPDATE_NOTIFIER: "1", GH_PAGER: "cat", NO_COLOR: "1", LC_ALL: "C" };

async function run(
	{ env }: On,
	argv: readonly string[],
	{
		cwd,
		vars,
		limit,
		seconds = TIME_S,
	}: { cwd: string; vars: Record<string, string>; limit: number; seconds?: number },
	context: Context,
): Promise<Output> {
	const { context: own, cancel } = withCancel(context);
	const out: Output = { exitCode: 0, stdout: "", stderr: "", cut: false };
	const done = await env.exec(
		argv,
		{
			cwd,
			timeout: seconds,
			env: vars,
			onOutput: (text, _context, { stream }) => {
				if (stream === "stderr") {
					out.stderr = (out.stderr + text).slice(0, STDERR_MAX);
					return;
				}
				if (out.cut) return;
				out.stdout += text;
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
 * Runs `git <args>` in `cwd`. The filters its configuration names are off, so that status and diff run none. For diff,
 * show and log give --no-ext-diff and --no-textconv, and for status and diff --ignore-submodules=all: those can't be
 * turned off here.
 */
export async function git(on: On, cwd: string, args: readonly string[], limit: number, context: Context) {
	const list = ["git", ...GIT_OPTIONS, "config", "-z", "--name-only", "--get-regexp", "^filter\\."];
	const named = await run(on, list, { cwd, vars: GIT_ENV, limit: NAMES_MAX }, context);
	if (named.cut) throw new Error("git has too many filters in this repository's configuration");
	const drivers = new Set(named.stdout.split("\0").flatMap((key) => /^filter\.(.+)\.[^.]+$/s.exec(key)?.[1] ?? []));
	// As variables, not as -c: a name with "=" in it would end the key there and keep its filter.
	const off = [...drivers].flatMap((name) => [
		...["clean", "smudge", "process"].map((what) => [`filter.${name}.${what}`, ""] as const),
		[`filter.${name}.required`, "false"] as const,
	]);
	const vars: Record<string, string> = { ...GIT_ENV, GIT_CONFIG_COUNT: String(off.length) };
	for (const [at, [key, value]] of off.entries()) {
		vars[`GIT_CONFIG_KEY_${at}`] = key;
		vars[`GIT_CONFIG_VALUE_${at}`] = value;
	}
	return run(on, ["git", ...GIT_OPTIONS, ...args], { cwd, vars, limit }, context);
}

/** Runs `gh <args>` away from any repository: name the one meant with `--repo`. */
export const gh = (on: Pick<MachineHost, "env" | "home">, args: readonly string[], limit: number, context: Context) =>
	run(on, ["gh", ...args], { cwd: on.home, vars: GH_ENV, limit }, context);

/** The files and links below `folder`, each with its whole path and a NUL after it. */
export const find = (on: On, folder: string, limit: number, context: Context) =>
	run(on, ["find", folder, "!", "-type", "d", "-print0"], { cwd: folder, vars: { LC_ALL: "C" }, limit }, context);

/** A name as lsof writes it in the C locale: a backslash doubled, and each byte that isn't ASCII as \xhh. */
const unescaped = (name: string) =>
	Buffer.from(
		name.replace(/\\(?:x([0-9a-f]{2})|(.))/gi, (_all, hex?: string, one?: string) =>
			hex === undefined ? one! : String.fromCharCode(Number.parseInt(hex, 16)),
		),
		"latin1",
	).toString();

/** The working folder of every program the machine's user runs; undefined when that can't be told. */
export async function workingFolders(on: Pick<MachineHost, "env" | "home">, context: Context) {
	// Not on every PATH: macOS has it in /usr/sbin.
	for (const lsof of ["lsof", "/usr/sbin/lsof"]) {
		try {
			const args = [lsof, "-w", "-n", "-P", "-d", "cwd", "-F0n"];
			const { stdout, cut } = await run(
				on,
				args,
				{ cwd: on.home, vars: { LC_ALL: "C" }, limit: 4_000_000 },
				context,
			);
			// It ends with 1 also when it only couldn't read some.
			const folders = stdout
				.split("\0")
				.flatMap((one) => /^\n?n(\/.*)$/s.exec(one)?.[1] ?? [])
				.map(unescaped);
			if (!cut && folders.length > 0) return folders;
		} catch {
			context.abortSignal?.throwIfAborted();
		}
	}
	return undefined;
}

/** Moves `folder` to the Trash of the machine's user, as macOS's own `trash` does it. */
export async function trash(on: Pick<MachineHost, "env" | "home">, folder: string, context: Context): Promise<void> {
	await whole(
		run(on, ["trash", folder], { cwd: on.home, vars: {}, limit: NAMES_MAX, seconds: TRASH_S }, context),
		"trash",
	);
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
