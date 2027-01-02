// What Bots asks Guards and Web search. A question that fails or finds nobody is no yes.
import {
	type Ctx,
	idOf,
	type PiRoamPrincipal,
	type SessionId,
	ThingsList,
	until,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { GuardsHere, SearchKind } from "./twins.ts";

/** `ctx`: as the session's own worker. */
export const guardsIsOn = async (session: SessionId, ctx: Ctx<PiRoamPrincipal>): Promise<boolean> =>
	(await (await ctx.get(GuardsHere, { session })).now({}, ctx)).on;

/** Whether a search there can cost nothing: no paid service that searches is on. */
export async function searchIsFree(workspace: WorkspaceId, ctx: Ctx<PiRoamPrincipal>): Promise<boolean> {
	const { list } = await ctx.get(ThingsList, { workspace, kind: SearchKind.name, from: "" });
	const row = (await until(list, () => true, ctx)).rows.findLast(({ hidden }) => !hidden);
	const thing = row && idOf(SearchKind, row);
	if (thing === undefined) return false;
	const read = withTicks(await ctx.get(SearchKind.contract, { workspace, thing }), "read");
	return read?.paid.value.every((service) => service === "scrape" || service === "crawl") === true;
}
