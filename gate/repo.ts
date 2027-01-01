// Which repository in a project's folder look_at may look at: one that lies in that folder itself, past all links, with its
// working tree and with what git keeps of it, and in no folder of a project that is hidden from the coordinator.
import type { Context } from "@earendil-works/pi-roam/v1";
import type { MachineHost } from "@earendil-works/pi-roam/v1/server/environments";
import { git, leadsOf, whole } from "../looks/run.ts";
import { REPO_MAX } from "./contract.ts";
import { isPathDown } from "./look.ts";

/** `hidden`: folders on this machine; nothing is looked at in those that lie in `folder`. */
export type Place = { machine: Pick<MachineHost, "env">; folder: string; hidden: readonly string[] };
const PATHS_MAX = 20_000;
const LISTED_MAX = 50;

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
	const isHidden = away.some((one) => isIn(one, top) && (at === one || isIn(at, one)));
	if (at === undefined || !isIn(at, top) || isHidden) return undefined;
	const asked = ["rev-parse", "--path-format=absolute", "--show-toplevel", "--absolute-git-dir", "--git-common-dir"];
	const said = await whole(git(machine, at, asked, PATHS_MAX, context), "git").catch((error: Error) => {
		if (/not a git repository/.test(error.message)) return "";
		throw error;
	});
	// Git goes up to the next repository, and a repository can name a working tree or a place for its data anywhere.
	const [tree, ...data] = await Promise.all(said.trimEnd().split("\n").map(real));
	const own = data.filter((path) => path !== undefined && isIn(path, top)) as string[];
	if (tree !== at || data.length !== 2 || own.length !== 2) return undefined;
	const leads = (await whole(leadsOf(machine, [...new Set(own)], PATHS_MAX, context), "find"))
		.split("\n")
		.slice(0, -1);
	// Borrowed objects can be borrowed on, so none are taken. A link may lead to another place in the folder.
	if (leads.some((path) => path.endsWith("/objects/info/alternates"))) return undefined;
	return (await Promise.all(leads.map(real))).every((path) => isIn(path, top)) ? at : undefined;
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
