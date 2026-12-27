// One check of one pull request or run, by one fixed command that only reads, as the looks run theirs: gh away from the
// repository, no shell, a time limit. No model and no session's worker takes part.
import { type FacetHost, method, obj, oneOf, type PiRoamPrincipal, str, WorkspaceId } from "@earendil-works/pi-roam/v1";
import { Things } from "@earendil-works/pi-roam/v1/server";
import { MachineConnections, reachMachine } from "@earendil-works/pi-roam/v1/server/environments";
import { folderOf } from "../gate/server.ts";
import { gh, git, githubRepo, whole } from "../looks/run.ts";
import { rowsIn } from "../looks/seen.ts";
import { botsPlugin } from "../plugin.ts";
import { line, titled } from "../src/words.ts";

const SIZE = 100_000;
const TITLE_MAX = 200;
const WORDS_MAX = 300;

/** `how`: how it ended; empty while it hasn't. `broken`: why it couldn't be read; the rest is empty then. */
export const Found = obj({ title: str(), url: str(), how: str(), broken: str() });

export const WaitWork = botsPlugin.local("wait-work", {
	version: 1,
	params: {},
	/** `number`: of the pull request or the run, checked by the caller. */
	members: { check: method(obj({ project: WorkspaceId, what: oneOf("pull-request", "run"), number: str() }), Found) },
});

export function serveWaitWork(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(WaitWork, (_params, self) => {
		const things = self.get(Things, {});
		const machines = self.registry(MachineConnections);
		return {
			check: async ({ project, what, number }, ctx) => {
				try {
					const at = await folderOf(project, ctx);
					const machine = at && (await reachMachine(things, machines.value, project, at.machine, ctx));
					if (!at || !machine) throw new Error("the project's machine can't be reached");
					const repo = githubRepo(await whole(git(machine, at.folder, ["remote", "-v"], SIZE, ctx), "git"));
					if (repo === null) throw new Error("the project has no repository on github.com");
					const [kind, fields, path] =
						what === "run"
							? (["run", "workflowName,displayTitle,status,conclusion", "actions/runs"] as const)
							: (["pr", "title,state", "pull"] as const);
					const args = [kind, "view", number, `--repo=github.com/${repo}`, `--json=${fields}`];
					const [row] = rowsIn(
						`[${await whole(gh(machine, args, SIZE, ctx), `gh ${kind} view`)}]`,
						`gh ${kind} view`,
					);
					const words = (...keys: string[]) => keys.map((key) => titled(String(row?.[key] ?? ""))).join(": ");
					const how =
						what === "run"
							? row?.status === "completed"
								? words("conclusion") || "completed"
								: ""
							: ({ MERGED: "merged", CLOSED: "closed" }[String(row?.state)] ?? "");
					return {
						title: [...(what === "run" ? words("workflowName", "displayTitle") : words("title"))]
							.slice(0, TITLE_MAX)
							.join(""),
						url: `https://github.com/${repo}/${path}/${number}`,
						...{ how, broken: "" },
					};
				} catch (error) {
					ctx.abortSignal?.throwIfAborted();
					const broken = line((error as Error).message).slice(0, WORDS_MAX) || "it failed";
					return { title: "", url: "", how: "", broken };
				}
			},
		};
	});
}
