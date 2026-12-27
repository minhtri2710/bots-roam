// A stored brief on the case's server, written as server code.
import { BACKGROUND_CONTEXT as context, type PersonId } from "@earendil-works/pi-roam/v1";
import { caseServer, person } from "@earendil-works/pi-roam/v1/testing";
import { BriefStore, type Stored } from "../store.ts";

export async function putBrief(row: Stored): Promise<void> {
	await caseServer().host.root(async (ctx) => (await ctx.get(BriefStore, {})).put(row, ctx), context);
}

export async function newPerson(name: string): Promise<PersonId> {
	return (await person(caseServer(), { name }, context)).person;
}
