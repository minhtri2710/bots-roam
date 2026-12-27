// Another person's arrangement on the case's server, written and read as that person.
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	type PiRoamPrincipal,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { MyPreferences } from "@earendil-works/pi-roam/v1/preferences";
import { caseServer, type PagePerson, person } from "@earendil-works/pi-roam/v1/testing";
import { type Arrangement, RailArrangement } from "../contract.ts";

const as = <A>(principal: PagePerson, act: (ctx: Ctx<PiRoamPrincipal>) => Promise<A>): Promise<A> =>
	caseServer().host.root(act, context, { principal });
const mine = { key: RailArrangement.name };

/** A new person who is Editor of `workspace` and arranged their bots so. */
export async function arrangeFor(name: string, workspace: WorkspaceId, value: Arrangement): Promise<PagePerson> {
	const one = await person(caseServer(), { name, in: [workspace] }, context);
	await as(one, async (ctx) => (await ctx.get(MyPreferences, mine)).set({ version: 1, value }, ctx));
	return one;
}

export async function arrangedOf(one: PagePerson): Promise<Arrangement> {
	return as(one, async (ctx) => JSON.parse(JSON.stringify((await ctx.get(MyPreferences, mine)).current.value.value)));
}
