// What is known about a person, written on the case's server as server code.
import { BACKGROUND_CONTEXT as context, type PersonId, type SessionId } from "@earendil-works/pi-roam/v1";
import { caseServer } from "@earendil-works/pi-roam/v1/testing";
import type { By, MemoryEdit } from "../../contract.ts";
import { AboutStore } from "../store.ts";

/** Changes it as the person, or as the agent of `session`; answers the memory and the change's id. */
export async function know(person: PersonId, edit: MemoryEdit, session?: SessionId) {
	const by: By = session === undefined ? { kind: "person", person } : { kind: "agent", session };
	return caseServer().host.root(
		async (ctx) => (await ctx.get(AboutStore, {})).change({ person, edit, by }, ctx),
		context,
	);
}
