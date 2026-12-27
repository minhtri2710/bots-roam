// Who wants to be reminded, and of which requests each was. Version 1 ships with the version after 0.7.0. Server code of this
// plugin only: it checks no caller.
import {
	and,
	arr,
	bool,
	EpochMs,
	eq,
	type FacetHost,
	inArray,
	int,
	method,
	obj,
	PersonId,
	type PiRoamPrincipal,
	queries,
	query,
	type RequestId,
	str,
	uuidv7,
} from "@earendil-works/pi-roam/v1";
import { RequestIdSchema } from "../contract.ts";
import { botsPlugin } from "../plugin.ts";
import { Hours } from "./contract.ts";

const DAY_MS = 24 * 3_600_000;

/** `hushed`: it is a quiet hour, so nothing shows. */
const Who = obj({ person: PersonId, hours: Hours, hushed: bool() });
/** `reminder`: those of one share it. */
const Told = obj({
	person: PersonId,
	request: RequestIdSchema,
	reminder: str(),
	at: EpochMs,
	until: EpochMs,
	closed: bool(),
});

export const RemindStore = botsPlugin.local("remind-store", {
	version: 1,
	params: {},
	members: {
		who: queries(Who, { all: obj({}), of: obj({ person: PersonId }) }),
		told: queries(Told, { open: obj({ person: PersonId }) }),
		/** Off, it closes what is open too. */
		set: method(obj({ person: PersonId, hours: Hours })),
		/** Reminds of those of `requests` it never reminded of, all in one, unless it is quiet or `most` were made in 24 hours. */
		remind: method(
			obj({
				...{ person: PersonId, at: EpochMs, quiet: bool(), most: int() },
				requests: arr(obj({ request: RequestIdSchema, expiresAt: EpochMs })),
			}),
		),
		close: method(obj({ person: PersonId, requests: arr(RequestIdSchema) })),
		/** Persons removed from this Pi. Safe to repeat. */
		gone: method(obj({ persons: arr(PersonId) })),
	},
});

const WhoTable = botsPlugin.table("remind-who", {
	version: 1,
	columns: { person: PersonId, hours: int(), hushed: bool() },
	key: ["person"],
});
const ToldTable = botsPlugin.table("remind-told", {
	version: 1,
	columns: {
		person: PersonId,
		request: str<RequestId>(),
		reminder: str(),
		at: EpochMs,
		until: EpochMs,
		closed: bool(),
	},
	key: ["person", "request"],
});
const toldOf = ({ person }: { person: PersonId }) => query(ToldTable).where((row) => eq(row.person, person));

export function serveRemindStore(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(RemindStore, (_params, self) => {
		const people = self.table(WhoTable);
		const told = self.table(ToldTable);
		return {
			who: self.queries(
				people,
				{ map: (row) => row, reads: ["person", "hours", "hushed"] },
				{
					all: (_args: Record<never, never>) => query(WhoTable),
					of: ({ person }: { person: PersonId }) => query(WhoTable).where((row) => eq(row.person, person)),
				},
			),
			told: self.queries(
				told,
				{ map: (row) => row, reads: ["person", "request", "reminder", "at", "until", "closed"] },
				{
					open: ({ person }: { person: PersonId }) =>
						query(ToldTable).where((row) => and(eq(row.person, person), eq(row.closed, false))),
				},
			),
			set: ({ person, hours }, ctx) =>
				self.tx(async (tx) => {
					const hushed = (await tx.get(people, { person }))?.hushed ?? false;
					tx.put(people, { person, hours, hushed });
					if (hours > 0) return null;
					const rows = [];
					for await (const row of tx.rows(told, toldOf({ person }))) if (!row.closed) rows.push(row);
					for (const row of rows) tx.put(told, { ...row, closed: true });
					return null;
				}, ctx),
			remind: ({ person, at, quiet, most, requests }, ctx) =>
				self.tx(async (tx) => {
					const who = await tx.get(people, { person });
					if (who === undefined || who.hours === 0) return null;
					if (who.hushed !== quiet) tx.put(people, { ...who, hushed: quiet });
					if (quiet) return null;
					const rows = [];
					for await (const row of tx.rows(told, toldOf({ person }))) rows.push(row);
					const known = new Set(rows.map(({ request }) => request));
					const fresh = requests.filter(({ request }) => !known.has(request));
					const today = new Set(rows.filter((row) => row.at > at - DAY_MS).map(({ reminder }) => reminder));
					if (fresh.length === 0 || today.size >= most) return null;
					// Of one that expired nobody can be reminded again.
					for (const row of rows)
						if (Math.max(row.until, row.at) < at - 2 * DAY_MS) tx.delete(told, { person, request: row.request });
					const reminder = uuidv7();
					for (const { request, expiresAt } of fresh)
						tx.put(told, { person, request, reminder, at, until: expiresAt, closed: false });
					return null;
				}, ctx),
			close: ({ person, requests }, ctx) =>
				self.tx(async (tx) => {
					for (const request of requests) {
						const row = await tx.get(told, { person, request });
						if (row !== undefined) tx.put(told, { ...row, closed: true });
					}
					return null;
				}, ctx),
			gone: ({ persons }, ctx) =>
				self.tx(async (tx) => {
					tx.deleteWhere(people, (row) => inArray(row.person, persons));
					tx.deleteWhere(told, (row) => inArray(row.person, persons));
					return null;
				}, ctx),
		};
	});
}
