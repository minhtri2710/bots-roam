// Which repository in a project's folder look_at may look at: one that lies in that folder itself, past all links, with its
// working tree and with what git keeps of it, and in no folder of a project that is hidden from the coordinator.
import type { Context } from "@earendil-works/pi-roam/v1";
import type { MachineHost } from "@earendil-works/pi-roam/v1/server/environments";
import { git, leadsAway, whole } from "../looks/run.ts";
import { REPO_MAX } from "./contract.ts";
import { isPathDown } from "./look.ts";

/** `hidden`: folders on this machine; nothing is looked at in those that lie in `folder`. */
export type Place = { machine: Pick<MachineHost, "env">; folder: string; hidden: readonly string[] };
const PATHS_MAX = 20_000;
const LISTED_MAX = 50;
/** As `git config -z` tells them: the name, a line end, the value. */
const EXTENSION =
	/^extensions\.(?:(?:noop|noop-v1|partialclone|preciousobjects|worktreeconfig|objectformat|compatobjectformat|relativeworktrees|submodulepathconfig)(?:\n|$)|refstorage\n(?:files|reftable)$)/;

/** The full path of repository `repo` of `folder`; undefined where there is none, or where a part of it lies elsewhere. */
export async function repoIn({ machine, folder, hidden }: Place, repo: string, context: Context) {
	if (!isPathDown(repo)) return undefined;
	const real = async (path: string) => {
		const found = await machine.env.canonicalPath(path, context);
		return found.ok ? found.value : undefined;
	};
	const [top, at, ...away] = await Promise.all([folder, `${folder}/${repo}`, ...hidden].map(real));
	const isIn = (path: string | undefined, outer: string | undefined) =>
		outer !== undefined && path?.startsWith(`${outer}/`) === true;
	const inner = away.filter((one) => isIn(one, top));
	const isOpen = (path: string | undefined): path is string =>
		isIn(path, top) && !inner.some((one) => path === one || isIn(path, one));
	// One around such a folder may hold its files.
	if (!isOpen(at) || inner.some((one) => isIn(one, at))) return undefined;
	const asked = ["rev-parse", "--path-format=absolute", "--show-toplevel", "--absolute-git-dir", "--git-common-dir"];
	const said = await whole(git(machine, at, asked, PATHS_MAX, context), "git").catch((error: Error) => {
		if (/not a git repository/.test(error.message)) return "";
		throw error;
	});
	// Git goes up to the next repository, and a repository can name a working tree or a place for its data anywhere.
	const lines = said.replace(/\n$/, "").split("\n");
	// A name that isn't told as it is would have another place checked.
	if (lines.length !== 3 || said.includes("\ufffd")) return undefined;
	const [tree, own, shared] = await Promise.all(lines.map(real));
	if (tree !== at || !isOpen(own) || !isOpen(shared)) return undefined;
	// As git lays them out: one place, or a linked worktree's within the one it shares.
	const isLaidOut = own === shared || /^\/worktrees\/[^/]+$/.test(own.slice(shared.length));
	if (!isLaidOut || (own !== shared && !isIn(own, shared))) return undefined;
	// What a newer git may keep elsewhere, it says with an extension: only those known to name no place are taken.
	const extensions = ["config", "-z", "--get-regexp", "^extensions\\."];
	const { exitCode, stdout, cut } = await git(machine, at, extensions, PATHS_MAX, context);
	// It ends with 1 where there is none.
	if (cut || exitCode > 1 || !stdout.split("\0").every((one) => one === "" || EXTENSION.test(one))) return undefined;
	return (await leadsAway(machine, shared, context)) ? undefined : at;
}

/** The repositories that lie right in the folder, by what `repoIn` takes, and whether there may be more. */
export async function reposOf(place: Place, context: Context): Promise<{ repos: string[]; more: boolean }> {
	const { env } = place.machine;
	const all = await env.listDir(place.folder, context);
	const names = (all.ok ? all.value : [])
		.filter(({ name, kind }) => kind === "directory" && name.length <= REPO_MAX)
		.map(({ name }) => name)
		.sort();
	const isHeld = async (name: string) => {
		const own = await env.exists(`${place.folder}/${name}/.git`, context);
		return own.ok && own.value;
	};
	const isTaken = async (name: string) => {
		const at = await repoIn(place, name, context).catch(() => undefined);
		context.abortSignal?.throwIfAborted();
		return at !== undefined;
	};
	const only = async (from: string[], is: (name: string) => Promise<boolean>) => {
		const kept = await Promise.all(from.map(is));
		return from.filter((_name, at) => kept[at]);
	};
	const held = await only(names, isHeld);
	return { repos: await only(held.slice(0, LISTED_MAX), isTaken), more: held.length > LISTED_MAX };
}
