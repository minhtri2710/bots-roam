// Read-only commands in a project's folder on its machine: the program itself, never a shell, with a time limit and its
// output cut at a bound. The repository is untrusted: its configuration can name programs (a file system monitor, hooks,
// filters, a signature check, an external diff), and none of them may run. Hardened as Pi Roam's own plugins/git/git-run.ts;
// through the environment, so that it holds for the git that gh starts, too.
import { type Context, withCancel } from "@earendil-works/pi-roam/v1";
import type { ExecutionEnv } from "@earendil-works/pi-roam/v1/server";

const TIMEOUT_MS = 20_000;
const STDERR_MAX = 4_000;

const ENV: Record<string, string> = {
	GIT_OPTIONAL_LOCKS: "0",
	GIT_NO_LAZY_FETCH: "1",
	GIT_TERMINAL_PROMPT: "0",
	GIT_CONFIG_NOSYSTEM: "1",
	GIT_LITERAL_PATHSPECS: "1",
	GIT_PAGER: "cat",
	GH_PAGER: "cat",
	GH_PROMPT_DISABLED: "1",
	GH_NO_UPDATE_NOTIFIER: "1",
	NO_COLOR: "1",
	LC_ALL: "C",
};
const CONFIG: readonly (readonly [string, string])[] = [
	["core.fsmonitor", "false"],
	["core.hooksPath", "/dev/null"],
	["core.pager", "cat"],
	["core.quotepath", "off"],
	["color.ui", "false"],
	["diff.external", ""],
	["diff.submodule", "short"],
	["diff.ignoreSubmodules", "all"],
	["status.submoduleSummary", "false"],
	["log.showSignature", "false"],
];
const FILTERS_MAX = 64_000;

/** `cut`: the output was longer than the bound, and the program was stopped there. */
export type Ran = {
	readonly exitCode: number;
	readonly stdout: string;
	readonly stderr: string;
	readonly cut: boolean;
};

const envOf = (config: readonly (readonly [string, string])[]) => ({
	...ENV,
	GIT_CONFIG_COUNT: String(config.length),
	...Object.fromEntries(
		config.flatMap(([key, value], at) => [
			[`GIT_CONFIG_KEY_${at}`, key],
			[`GIT_CONFIG_VALUE_${at}`, value],
		]),
	),
});

/** The commands of one look at `folder`: the filters its configuration names are read once for all of them. */
export class Programs {
	readonly #env: ExecutionEnv;
	readonly #folder: string;
	#hardened: Promise<Record<string, string>> | undefined;

	constructor(env: ExecutionEnv, folder: string) {
		this.#env = env;
		this.#folder = folder;
	}

	/** Throws, in plain words, when the program can't be started or takes too long; else answers what it did. */
	async run(argv: readonly string[], limit: number, context: Context): Promise<Ran> {
		this.#hardened ??= this.#filtersOff(context);
		return this.#exec(argv, limit, await this.#hardened, context);
	}

	/** A clean or process filter runs on a changed file during status and diff: each one named is turned off. */
	async #filtersOff(context: Context): Promise<Record<string, string>> {
		const names = ["git", "config", "--null", "--name-only", "--get-regexp", "^filter\\."];
		const { stdout, cut } = await this.#exec(names, FILTERS_MAX, envOf(CONFIG), context);
		if (cut) throw new Error("the repository's configuration names too many filters");
		const filters = new Set(stdout.split("\0").flatMap((key) => /^filter\.(.+)\.[^.]+$/s.exec(key)?.[1] ?? []));
		return envOf([
			...CONFIG,
			...[...filters].flatMap((name): [string, string][] => [
				[`filter.${name}.clean`, ""],
				[`filter.${name}.smudge`, ""],
				[`filter.${name}.process`, ""],
				[`filter.${name}.required`, "false"],
			]),
		]);
	}

	async #exec(argv: readonly string[], limit: number, env: Record<string, string>, context: Context): Promise<Ran> {
		const run = withCancel(context);
		let [stdout, stderr, cut] = ["", "", false];
		const result = await this.#env.exec(
			argv,
			{
				cwd: this.#folder,
				timeout: TIMEOUT_MS,
				env,
				onOutput: (text, _context, { stream }) => {
					if (stream === "stderr") stderr = (stderr + text).slice(0, STDERR_MAX);
					else if (!cut) {
						stdout += text;
						if (stdout.length <= limit) return;
						stdout = stdout.slice(0, limit);
						cut = true;
						run.cancel(new Error("bots: enough output"));
					}
				},
			},
			run.context,
		);
		if (cut) return { exitCode: 0, stdout, stderr: "", cut };
		if (result.ok) return { exitCode: result.value.exitCode, stdout, stderr, cut };
		context.abortSignal?.throwIfAborted();
		const { code, message } = result.error;
		if (code === "timeout") throw new Error(`${argv[0]} took too long`);
		throw new Error(code === "spawn_error" ? `${argv[0]} can't be started there` : `${argv[0]}: ${message}`);
	}
}
