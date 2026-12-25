// One look at one project, on its machine: fixed commands that only read. No model and no session's worker takes part.
import {
	arr,
	type Context,
	type FacetHost,
	method,
	obj,
	type PiRoamPrincipal,
	str,
	WorkspaceId,
	withAbortSignal,
} from "@earendil-works/pi-roam/v1";
import { Things } from "@earendil-works/pi-roam/v1/server";
import { MachineConnections, type MachineHost, reachMachine } from "@earendil-works/pi-roam/v1/server/environments";
import { nearestDefaults } from "@earendil-works/pi-roam/v1/server/sessions";
import { botsPlugin } from "../plugin.ts";
import { line } from "../src/words.ts";
import { gh, git, githubRepo, whole } from "./run.ts";
import { githubSeen, LIST_MAX, PartSeen, REFS_MAX, refsSeen, rowsIn } from "./seen.ts";

/** For one project, all its commands together. */
const LOOK_MS = 90_000;
const REFS_SIZE = 1_000_000;
const JSON_SIZE = 4_000_000;
const OWN_MAX = 50;
const WORDS_MAX = 300;

export const LookWork = botsPlugin.local("look-work", {
	version: 1,
	params: {},
	/** `broken`: why something of it, or all, couldn't be read; `seen` has the rest. */
	members: { look: method(obj({ project: WorkspaceId }), obj({ seen: arr(PartSeen), broken: str() })) },
});

async function lookAtGitHub(at: MachineHost, repo: string, context: Context): Promise<PartSeen> {
	const ask = (args: readonly string[]) => whole(gh(at, args, JSON_SIZE, context), `gh ${args[0]} ${args[1]}`);
	const list = async (what: "pr" | "run", most: number, fields: string, ...more: string[]) =>
		rowsIn(
			await ask([what, "list", `--repo=github.com/${repo}`, `--limit=${most}`, `--json=${fields}`, ...more]),
			`gh ${what} list`,
		);
	const [about] = rowsIn(
		`[${await ask(["repo", "view", `github.com/${repo}`, "--json=defaultBranchRef"])}]`,
		"gh repo view",
	);
	const branch = (about?.defaultBranchRef as { name?: string } | null | undefined)?.name ?? "";
	const pulls = await list("pr", LIST_MAX, "number,title,state", "--state=all");
	const own = await list("pr", OWN_MAX, "number,title,headRefOid,reviews", "--state=open", "--author=@me");
	const reviews = await list("pr", OWN_MAX, "number,title", "--state=open", "--search=user-review-requested:@me");
	const fields = "databaseId,attempt,workflowName,displayTitle,headBranch,headSha,status,conclusion,event";
	const runs = await list("run", LIST_MAX, fields);
	return { part: `github:${repo}`, seen: githubSeen(repo, { branch, pulls, own, reviews, runs }) };
}

export function serveLookWork(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(LookWork, (_params, self) => {
		const things = self.get(Things, {});
		const machines = self.registry(MachineConnections);
		return {
			look: async ({ project }, ctx) => {
				const seen: PartSeen[] = [];
				const limit = AbortSignal.any([
					AbortSignal.timeout(LOOK_MS),
					...(ctx.abortSignal === undefined ? [] : [ctx.abortSignal]),
				]);
				const context = withAbortSignal(limit, ctx);
				try {
					const { location } = await nearestDefaults(project, ctx);
					if (location?.kind !== "folder") throw new Error("the project has no folder");
					const { machine, folder } = location.location;
					const at = await reachMachine(things, machines.value, project, machine, context);
					if (at === undefined) throw new Error("the project's machine can't be reached");
					const refs = ["for-each-ref", "--format=%(objectname) %(refname)", `--count=${2 * REFS_MAX}`];
					const where = ["refs/heads", "refs/remotes", "refs/tags"];
					seen.push({
						part: "git",
						seen: refsSeen(await whole(git(at, folder, [...refs, ...where], REFS_SIZE, context), "git")),
					});
					const repo = githubRepo(await whole(git(at, folder, ["remote", "-v"], REFS_SIZE, context), "git"));
					if (repo !== null) seen.push(await lookAtGitHub(at, repo, context));
					return { seen, broken: "" };
				} catch (error) {
					ctx.abortSignal?.throwIfAborted();
					const why = limit.aborted ? "it took too long" : (error as Error).message;
					return { seen, broken: line(why).slice(0, WORDS_MAX) || "it failed" };
				}
			},
		};
	});
}
