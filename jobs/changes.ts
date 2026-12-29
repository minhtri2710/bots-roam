// The branch a job works on, for its row: only from a git worktree made for it, as anybody's work may be in any other checkout.
import type { Context } from "@earendil-works/pi-roam/v1";
import type { ExecutionEnv } from "@earendil-works/pi-roam/v1/server";
import type { Changes } from "./contract.ts";

const GIT_SECONDS = 15;

type Where = {
	/** Where the job's session works. */
	readonly folder: string;
	/** The folder its project's sessions start in; null: none on that machine. */
	readonly project: string | null;
	/** When the job was asked for: an older worktree wasn't made for it. */
	readonly since: number;
	/** Whether the reader may read the repository at `root`. */
	readonly mayRead: (root: string) => boolean;
};

export async function readChanges(env: ExecutionEnv, where: Where, ctx: Context): Promise<Changes> {
	const { folder, project, since, mayRead } = where;
	// None of these commands runs a program that the repository's configuration names.
	const git = async (cwd: string, ...args: string[]) => {
		let out = "";
		const options = {
			...{ cwd, timeout: GIT_SECONDS, env: { GIT_CONFIG_NOSYSTEM: "1", LC_ALL: "C" } },
			onOutput: (text: string, _context: Context, { stream }: { stream: string }) => {
				if (stream === "stdout") out += text;
			},
		};
		const result = await env.exec(["git", ...args], options, ctx);
		if (!result.ok) throw result.error;
		return result.value.exitCode === 0 ? out.replace(/\n$/, "") : undefined;
	};
	const paths = ["--git-common-dir", "--git-dir", "--show-toplevel"];
	const found = await git(folder, "rev-parse", "--path-format=absolute", ...paths);
	if (found === undefined) return { kind: "none" };
	const [common, own, root] = found.split("\n") as [string, string, string];
	if (!mayRead(root)) return { kind: "unread" };
	// Only a worktree made with "git worktree add" has a folder of its own beside the repository's.
	if (common === own) return { kind: "apart" };
	const link = await env.joinPath([root, ".git"], ctx);
	const made = link.ok ? await env.fileInfo(link.value, ctx) : link;
	if (!made.ok || made.value.mtimeMs < since) return { kind: "apart" };
	// The reader may not be allowed to read the project's folder: nothing of it is told but whether it is the same repository's.
	// Its own checkout may be such a worktree too, where anybody works.
	const isProjects = async () => {
		if (project === null) return false;
		const its = await git(project, "rev-parse", "--path-format=absolute", "--git-common-dir", "--git-dir");
		const [itsCommon, itsOwn] = its?.split("\n") ?? [];
		return itsCommon === common && itsOwn !== own;
	};
	const isSame = await isProjects().catch(() => {
		ctx.abortSignal?.throwIfAborted();
		return false;
	});
	if (!isSame) return { kind: "apart" };
	return { kind: "branch", branch: (await git(folder, "symbolic-ref", "--quiet", "--short", "HEAD")) ?? "" };
}
