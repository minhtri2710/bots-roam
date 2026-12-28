// Reminds people of what has waited for them too long, one step. It reads each person's Inbox as that person, so a request they
// may not answer any more isn't there. Quiet hours and the number a day are those of the looks in Pi's own settings.
import {
	type EpochMs,
	type Host,
	type PersonId,
	type PiRoamPrincipal,
	RequestInbox,
	reportError,
} from "@earendil-works/pi-roam/v1";
import { Things } from "@earendil-works/pi-roam/v1/server";
import { type Call, settingsAt } from "../dream/places.ts";
import { allOf } from "../jobs/store.ts";
import { isQuiet } from "../looks/look.ts";
import { RemindStore } from "./store.ts";

const HOUR_MS = 3_600_000;
const PAGE = 100;

export async function remindAll(now: number, host: Pick<Host<PiRoamPrincipal>, "root">, ctx: Call): Promise<void> {
	const store = await ctx.get(RemindStore, {});
	const people = await allOf((options) => store.who.all.page({}, PAGE, ctx, options));
	const wanting = people.filter(({ hours }) => hours > 0);
	if (wanting.length === 0) return;
	const { looks } = await settingsAt(await (await ctx.get(Things, {})).pi({}, ctx), ctx);
	const at = now as EpochMs;
	const quiet = isQuiet(now, looks);
	for (const { person, hours } of wanting) {
		try {
			const waiting = quiet ? [] : await inboxOf(person, host, ctx);
			const requests = waiting
				.filter(({ raisedAt }) => raisedAt <= now - hours * HOUR_MS)
				.map(({ request, expiresAt }) => ({ request, expiresAt }));
			await store.remind({ person, at, quiet, most: looks.wakesPerDay, requests }, ctx);
		} catch (error) {
			ctx.abortSignal?.throwIfAborted();
			reportError("bots: reminding a person", error, ctx);
		}
	}
}

/** The open requests `person` may answer now. */
export const inboxOf = (person: PersonId, host: Pick<Host<PiRoamPrincipal>, "root">, ctx: Call) =>
	host.root(
		async (own) => {
			const inbox = await own.get(RequestInbox, {});
			return allOf(async ({ after }) => {
				const { rows, next } = await inbox.actionablePage(
					{ limit: PAGE, ...(after && { after: after as never }) },
					own,
				);
				return next === undefined ? { items: rows } : { items: rows, next };
			});
		},
		ctx,
		{ principal: { kind: "person", person, name: "" } },
	);
