// Which repository in a project's folder look_at may look at: one that lies in that folder itself, past all links, with its
// working tree and with what git keeps of it.
import type { Context } from "@earendil-works/pi-roam/v1";
import type { MachineHost } from "@earendil-works/pi-roam/v1/server/environments";
import { git, whole } from "../looks/run.ts";
import { REPO_MAX } from "./contract.ts";
import { isPathDown } from "./look.ts";

type On = Pick<MachineHost, "env">;
const PATHS_MAX = 20_000;
/** So many folders are looked through for the list. */
const LISTED_MAX = 200;

/** The full path of repository `repo` of `folder`; undefined where there is none, or where a part of it lies elsewhere. */
export async function repoIn({ env }: On, folder: string, repo: string, context: Context): Promise<string | undefined> {
	if (!isPathDown(repo)) return undefined;
	const real = async (path: string) => {
		const found = await env.canonicalPath(path, context);
		return found.ok ? found.value : undefined;
	};
	const [top, at] = [await real(folder), await real(`${folder}/${repo}`)];
	const isInside = (path: string | undefined) => top !== undefined && path?.startsWith(`${top}/`) === true;
	if (at === undefined || !isInside(at)) return undefined;
	const asked = ["rev-parse", "--path-format=absolute", "--show-toplevel", "--absolute-git-dir", "--git-common-dir"];
	const said = await whole(git({ env }, at, asked, PATHS_MAX, context), "git").catch(() => {
		context.abortSignal?.throwIfAborted();
		return "";
	});
	// Git goes up to the next repository, and a repository can name a working tree or a place for its data anywhere.
	const [tree, ...data] = await Promise.all(said.trimEnd().split("\n").map(real));
	return tree === at && data.length === 2 && data.every(isInside) ? at : undefined;
}

/** The repositories that lie right in `folder`, by what `repoIn` takes. */
export async function reposOf(on: On, folder: string, context: Context): Promise<string[]> {
	const all = await on.env.listDir(folder, context);
	if (!all.ok) return [];
	const names = all.value
		.filter(({ name, kind }) => kind === "directory" && name.length <= REPO_MAX)
		.map(({ name }) => name)
		.sort()
		.slice(0, LISTED_MAX);
	const found = await Promise.all(
		names.map(async (name) => {
			const own = await on.env.exists(`${folder}/${name}/.git`, context);
			return own.ok && own.value && (await repoIn(on, folder, name, context)) !== undefined;
		}),
	);
	return names.filter((_name, at) => found[at]);
}
