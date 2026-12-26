// What else has a name like a call's target. Every name is found as the server and told only where the reader may see it.
import {
	type Ctx,
	type FacetHost,
	isChordError,
	Locate,
	NOT_ASKED,
	PI_WORKSPACE,
	type PiRoamPrincipal,
	type ThingId,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { ServerRuntime } from "@earendil-works/pi-roam/v1/server";
import { rowsOf } from "../dream/places.ts";
import { botsPlugin } from "../plugin.ts";
import { peopleOnly } from "../src/people.ts";
import { Lookalikes } from "./contract.ts";
import { areAlike } from "./names.ts";

type Call = Ctx<PiRoamPrincipal>;
const MOST = 4;

/** All that has a name, workspaces and things. */
export const AllNamed = botsPlugin.selection("all-named", {
	kinds: "all",
	depth: "below",
	sort: [{ by: "name", dir: "asc" }],
});

/** Where it is as the caller of `ctx` sees it; undefined for what they may not see. */
async function locate(workspace: WorkspaceId, thing: ThingId | undefined, ctx: Call) {
	try {
		const asked = { ...NOT_ASKED, workspace, ...(thing === undefined ? {} : { thing }) };
		const located = (await ctx.get(Locate, asked)).located.value;
		if (located.kind !== "ready") return undefined;
		const names = located.path.map(({ name }) => name);
		if (located.placement === "workspace") return { name: names.at(-1)!, path: names.slice(0, -1) };
		return located.placement === "here" ? { name: located.row.name, path: names } : undefined;
	} catch (error) {
		if (isChordError(error, "forbidden")) return undefined;
		throw error;
	}
}

export function serveLookalikes(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(
		Lookalikes,
		(_params, _principal, _admitted, self) => {
			const runtime = self.registry(ServerRuntime);
			return {
				of: async ({ workspace, thing }, ctx) => {
					const meant = await locate(workspace, thing, ctx);
					if (meant === undefined) return { others: [], more: false };
					const id: string = thing ?? workspace;
					const all = await runtime.value.host.root((root) => rowsOf(AllNamed.name, PI_WORKSPACE, root), ctx);
					const own = all.find(({ row }) => row === id);
					const others = [];
					for (const { row, kind, name, parent, touchedAt } of all) {
						// The card names the kind: a project and its bot, which has its name, aren't taken for one another.
						if (row === id || kind !== own?.kind || !areAlike(name, meant.name)) continue;
						const seen =
							(await locate(row as WorkspaceId, undefined, ctx)) ?? (await locate(parent, row as ThingId, ctx));
						if (seen !== undefined) others.push({ id: row, ...seen, touchedAt });
						if (others.length > MOST) break;
					}
					return {
						...(own === undefined ? {} : { target: { id, ...meant, touchedAt: own.touchedAt } }),
						others: others.slice(0, MOST),
						more: others.length > MOST,
					};
				},
			};
		},
		peopleOnly,
	);
}
