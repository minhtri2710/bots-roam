// The reminder's check on the case's server, at a time of the test's.
import { BACKGROUND_CONTEXT as context, type PersonId, type SessionId } from "@earendil-works/pi-roam/v1";
import { caseServer } from "@earendil-works/pi-roam/v1/testing";
import { note } from "../../calendar/mark.ts";
import { remindAll } from "../remind.ts";
import { RemindStore } from "../store.ts";

/** Has `session` count as one that read a calendar. */
export async function mark(session: SessionId): Promise<void> {
	await caseServer().host.root((ctx) => note(session, "full", ctx), context);
}

export async function check(later: number): Promise<void> {
	const { host } = caseServer();
	await host.root((ctx) => remindAll(Date.now() + later, host, ctx), context);
}

/** Has `person` be reminded after `hours`. */
export async function pick(person: PersonId, hours: number): Promise<void> {
	await caseServer().host.root(async (ctx) => (await ctx.get(RemindStore, {})).set({ person, hours }, ctx), context);
}
