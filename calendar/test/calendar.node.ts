// A coordinator with a calendar on the case's server, and a server in Google's place in that process.
import { BACKGROUND_CONTEXT as context, type PersonId } from "@earendil-works/pi-roam/v1";
import { caseServer } from "@earendil-works/pi-roam/v1/testing";
import type { CoordinatorId } from "../../contract.ts";
import type { Status } from "../contract.ts";
import { CalendarStore } from "../store.ts";
import { event, google } from "./google.ts";

let here: Awaited<ReturnType<typeof google>> | undefined;

/** What the calendar holds from now on: one event, and one that can't be placed if `odd`; or Google refuses. */
export async function calendarHas(what: "one" | "odd" | "refusal"): Promise<void> {
	here ??= await google();
	if (what === "refusal") here.answers((_request, response) => void response.writeHead(404).end());
	else
		here.has(
			...event("a", "Dentist", 0),
			...(what === "odd" ? event("b", "Odd", 0, "RRULE:FREQ=DAILY;BYHOUR=9") : []),
		);
}
export async function calendarOver(): Promise<void> {
	await here?.close();
	here = undefined;
}

/** Another's calendar at `coordinator`, in this state. */
export async function connected(coordinator: CoordinatorId, person: PersonId, status: Status): Promise<void> {
	await caseServer().host.root(
		async (ctx) => (await ctx.get(CalendarStore, {})).connect({ coordinator, person, token: "none", status }, ctx),
		context,
	);
}
