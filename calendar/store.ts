// Which coordinator has a calendar, and which sessions read one or were told of it. No event and no link is in it: `token` names the link in Pi's
// Secrets. Server code of this plugin only: it checks no caller.
import {
	arr,
	bool,
	eq,
	type FacetHost,
	inArray,
	json,
	method,
	obj,
	oneOf,
	PersonId,
	type PiRoamPrincipal,
	queries,
	query,
	SessionId,
	str,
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
/** The marked sessions: what was read stays in the conversation. `gone`: deleted, and kept while a job or a wait needs it. */
const Reads = botsPlugin.table("calendar-reads", {
	version: 1,
	columns: { session: SessionId, full: bool(), gone: bool() },
	key: ["session"],
});
const Marked = obj({ session: SessionId, full: bool() });

export const CalendarStore = botsPlugin.local("calendar-store", {
	version: 1,
	params: {},
	members: {
		links: queries(Link, { of: obj({ coordinator: CoordinatorId }), ofPerson: obj({ person: PersonId }) }),
		connect: method(Link),
		/** Does nothing once `token` isn't the link's any more. */
		say: method(obj({ coordinator: CoordinatorId, token: str(), status: Status })),
		remove: method(obj({ coordinator: CoordinatorId })),
		/** The marked sessions, `gone`: those that are deleted. Queries, as a transaction whose reader leaves is reported as an error. */
		marks: queries(Marked, { of: obj({ session: SessionId }), gone: obj({}), all: obj({}) }),
		/** Never lowers a full mark. */
		note: method(obj({ session: SessionId, mark: oneOf("full", "light") })),
		/** The session is deleted. Safe to repeat. */
		leave: method(obj({ session: SessionId })),
		/** Safe to repeat. */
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
			marks: self.queries(
				reads,
				{ map: (row) => row, reads: ["session", "full"] },
				{
					of: ({ session }: { session: SessionId }) => query(Reads).where((row) => eq(row.session, session)),
					gone: (_args: Record<never, never>) => query(Reads).where((row) => eq(row.gone, true)),
					all: (_args: Record<never, never>) => query(Reads),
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
			note: ({ session, mark }, ctx) =>
				self.tx(async (tx) => {
					const row = await tx.get(reads, { session });
					if (!row?.full) tx.put(reads, { session, full: mark === "full", gone: row?.gone ?? false });
					return null;
				}, ctx),
			leave: ({ session }, ctx) =>
				self.tx(async (tx) => {
					const row = await tx.get(reads, { session });
					if (row !== undefined) tx.put(reads, { ...row, gone: true });
					return null;
				}, ctx),
			forget: ({ sessions }, ctx) =>
				self.tx(async (tx) => {
					tx.deleteWhere(reads, (row) => inArray(row.session, sessions));
					return null;
				}, ctx),
		};
	});
}
