// Which coordinator has a calendar, and which sessions read one. No event and no link is in it: `token` names the link in Pi's
// Secrets. Server code of this plugin only: it checks no caller.
import {
	arr,
	eq,
	type FacetHost,
	inArray,
	json,
	method,
	nul,
	obj,
	PersonId,
	type PiRoamPrincipal,
	queries,
	query,
	SessionId,
	str,
	union,
} from "@earendil-works/pi-roam/v1";
import { CoordinatorId } from "../contract.ts";
import { botsPlugin } from "../plugin.ts";
import { Status } from "./contract.ts";

const LINK = { coordinator: CoordinatorId, person: PersonId, token: str() };
const Links = botsPlugin.table("calendar-links", {
	version: 1,
	columns: { ...LINK, status: json(Status, { version: 1 }) },
	key: ["coordinator"],
	indexes: { person: ["person"] },
});
const Link = obj({ ...LINK, status: Status });
/** `run`: the last one that read it. */
const Reads = botsPlugin.table("calendar-reads", {
	version: 1,
	columns: { session: SessionId, run: str() },
	key: ["session"],
});

export const CalendarStore = botsPlugin.local("calendar-store", {
	version: 1,
	params: {},
	members: {
		links: queries(Link, { of: obj({ coordinator: CoordinatorId }), ofPerson: obj({ person: PersonId }) }),
		connect: method(Link),
		/** Does nothing once `token` isn't the link's any more. */
		say: method(obj({ coordinator: CoordinatorId, token: str(), status: Status })),
		remove: method(obj({ coordinator: CoordinatorId })),
		/** Notes, before it is told anything, that the session read a calendar. An empty `run`, no agent's, leaves the last one. */
		note: method(obj({ session: SessionId, run: str() })),
		/** The last run of the session that read one; null: none did. */
		readBy: method(obj({ session: SessionId }), union([str(), nul()])),
		/** The sessions are gone. Safe to repeat. */
		forget: method(obj({ sessions: arr(SessionId) })),
	},
});

export function serveCalendarStore(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(CalendarStore, (_params, self) => {
		const links = self.table(Links);
		const reads = self.table(Reads);
		return {
			links: self.queries(
				links,
				{ map: (row) => row, reads: ["coordinator", "person", "token", "status"] },
				{
					of: ({ coordinator }: { coordinator: CoordinatorId }) =>
						query(Links).where((row) => eq(row.coordinator, coordinator)),
					ofPerson: ({ person }: { person: PersonId }) => query(Links).where((row) => eq(row.person, person)),
				},
			),
			connect: (row, ctx) =>
				self.tx(async (tx) => {
					tx.put(links, row);
					return null;
				}, ctx),
			say: ({ coordinator, token, status }, ctx) =>
				self.tx(async (tx) => {
					const row = await tx.get(links, { coordinator });
					if (row?.token === token) tx.put(links, { coordinator, person: row.person, token, status });
					return null;
				}, ctx),
			remove: ({ coordinator }, ctx) =>
				self.tx(async (tx) => {
					if ((await tx.get(links, { coordinator })) !== undefined) tx.delete(links, { coordinator });
					return null;
				}, ctx),
			note: ({ session, run }, ctx) =>
				self.tx(async (tx) => {
					if (run !== "" || (await tx.get(reads, { session })) === undefined) tx.put(reads, { session, run });
					return null;
				}, ctx),
			readBy: ({ session }, ctx) => self.tx(async (tx) => (await tx.get(reads, { session }))?.run ?? null, ctx),
			forget: ({ sessions }, ctx) =>
				self.tx(async (tx) => {
					tx.deleteWhere(reads, (row) => inArray(row.session, sessions));
					return null;
				}, ctx),
		};
	});
}
