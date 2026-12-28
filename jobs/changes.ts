// The branch a job works on, for its row: only from a git worktree made for it, as anybody's work may be in any other checkout.
import type { Context } from "@earendil-works/pi-roam/v1";
import type { ExecutionEnv } from "@earendil-works/pi-roam/v1/server";
import type { Changes } from "./contract.ts";

const GIT_SECONDS = 15;

type Where = {
	/** Where the job's session works. */
	readonly folder: string;
	/** When the job was asked for: an older worktree wasn't made for it. */
	readonly since: number;
	/** Whether the reader may read the repository at `root`. */
	readonly mayRead: (root: string) => boolean;
};

export async function readChanges(env: ExecutionEnv, where: Where, ctx: Context): Promise<Changes> {
	const { folder, since, mayRead } = where;
	// Neither command runs a program that the repository's configuration names.
	const git = async (...args: string[]) => {
		let out = "";
		const options = {
			...{ cwd: folder, timeout: GIT_SECONDS, env: { GIT_CONFIG_NOSYSTEM: "1", LC_ALL: "C" } },
			onOutput: (text: string, _context: Context, { stream }: { stream: string }) => {
				if (stream === "stdout") out += text;
			},
		};
		const result = await env.exec(["git", ...args], options, ctx);
		if (!result.ok) throw result.error;
		return result.value.exitCode === 0 ? out.replace(/\n$/, "") : undefined;
	};
	const paths = ["--git-common-dir", "--git-dir", "--show-toplevel"];
	const found = await git("rev-parse", "--path-format=absolute", ...paths);
	if (found === undefined) return { kind: "none" };
	const [common, own, root] = found.split("\n") as [string, string, string];
	if (!mayRead(root)) return { kind: "unread" };
	// Only a worktree made with "git worktree add" has a folder of its own beside the repository's.
	if (common === own) return { kind: "apart" };
	const link = await env.joinPath([root, ".git"], ctx);
	const made = link.ok ? await env.fileInfo(link.value, ctx) : link;
	if (!made.ok || made.value.mtimeMs < since) return { kind: "apart" };
	return { kind: "branch", branch: (await git("symbolic-ref", "--quiet", "--short", "HEAD")) ?? "" };
}
