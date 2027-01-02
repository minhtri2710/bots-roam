// What the rows of Dream Mode don't hold, in tables of their own, so that an older Bots opens the rest as it was: since when
// Bots waits with archiving a session until it is read, and what was left unread on purpose or for the next run. Counts and
// times alone, no word of a session. Server code of this plugin only: it checks no caller.
import {
	arr,
	EpochMs,
	epochNow,
	eq,
	type FacetHost,
	int,
	json,
	method,
	obj,
	type PiRoamPrincipal,
	queries,
	query,
	SessionId,
	type Static,
	str,
	ThingId,
	uuidv7,
} from "@earendil-works/pi-roam/v1";
import { DREAMS_KEPT } from "../contract.ts";
import { botsPlugin } from "../plugin.ts";
import { DreamNote } from "./contract.ts";

/** Sessions put away unread within this time of each other are told of in one line. */
const TOGETHER_MS = 24 * 3_600_000;
/** Longer than Bots ever waits: what is older is of a session that a person archived or went on with. */
const HELD_MS = 90 * TOGETHER_MS;

/** `touchedAt`: its last activity then. What was said since begins the wait anew. */
const Held = obj({ session: SessionId, touchedAt: EpochMs, since: EpochMs });
export type Held = Static<typeof Held>;
const Noted = obj({ thing: ThingId, notes: arr(DreamNote) });
const Left = { later: int({ min: 0 }), cut: int({ min: 0 }), shut: int({ min: 0 }) };

export const DreamNotesStore = botsPlugin.local("dream-notes-store", {
	version: 1,
	params: {},
	members: {
		notes: queries(Noted, { of: obj({ thing: ThingId }) }),
		/** The sessions Bots waits with. */
		held: method(obj({}), arr(Held)),
		/** Since when Bots waits with the session, from now on at the latest. */
		hold: method(obj({ session: SessionId, touchedAt: EpochMs }), EpochMs),
		/** It waits no longer. */
		letGo: method(obj({ session: SessionId })),
		/** What run `id` leaves unread; nothing where all are 0. */
		left: method(obj({ thing: ThingId, id: str(), ...Left })),
		/** A session was archived before these bots had read it all. */
		unread: method(obj({ things: arr(ThingId) })),
		gone: method(obj({ thing: ThingId })),
	},
});

const HeldTable = botsPlugin.table("dream-held", {
	version: 1,
	columns: { session: SessionId, touchedAt: EpochMs, since: EpochMs },
	key: ["session"],
});
const Notes = botsPlugin.table("dream-notes", {
	version: 1,
	columns: { thing: ThingId, row: json(Noted, { version: 1 }) },
	key: ["thing"],
});

export function serveDreamNotes(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(DreamNotesStore, (_params, self) => {
		const held = self.table(HeldTable);
		const notes = self.table(Notes);
		const change = (thing: ThingId, next: (notes: DreamNote[]) => DreamNote[], ctx: Parameters<typeof self.tx>[1]) =>
			self.tx(async (tx) => {
				const before = (await tx.get(notes, { thing }))?.row.notes ?? [];
				tx.put(notes, { thing, row: { thing, notes: next(before).slice(0, 2 * DREAMS_KEPT) } });
				return null;
			}, ctx);
		return {
			notes: self.queries(
				notes,
				{ map: ({ row }) => row, reads: ["row"] },
				{ of: ({ thing }: { thing: ThingId }) => query(Notes).where((row) => eq(row.thing, thing)) },
			),
			held: (_args, ctx) =>
				self.tx(async (tx) => {
					const all: Held[] = [];
					for await (const row of tx.rows(held, query(HeldTable))) all.push(row);
					return all;
				}, ctx),
			hold: ({ session, touchedAt }, ctx) =>
				self.tx(async (tx) => {
					const before = await tx.get(held, { session });
					if (before?.touchedAt === touchedAt) return before.since;
					const since = epochNow();
					const old: SessionId[] = [];
					for await (const row of tx.rows(held, query(HeldTable)))
						if (since - row.since > HELD_MS) old.push(row.session);
					for (const one of old) tx.delete(held, { session: one });
					tx.put(held, { session, touchedAt, since });
					return since;
				}, ctx),
			letGo: ({ session }, ctx) =>
				self.tx(async (tx) => {
					if ((await tx.get(held, { session })) !== undefined) tx.delete(held, { session });
					return null;
				}, ctx),
			left: ({ thing, id, ...left }, ctx) =>
				change(
					thing,
					(all) => [
						...(left.later + left.cut + left.shut > 0 ? [{ id, at: epochNow(), ...left, unread: 0 }] : []),
						...all.filter((one) => one.id !== id),
					],
					ctx,
				),
			unread: async ({ things }, ctx) => {
				const at = epochNow();
				const more = (all: DreamNote[]): DreamNote[] => {
					const last = all.find(({ unread }) => unread > 0);
					if (last === undefined || at - last.at > TOGETHER_MS)
						return [{ id: uuidv7(), at, later: 0, cut: 0, shut: 0, unread: 1 }, ...all];
					return [{ ...last, at, unread: last.unread + 1 }, ...all.filter((one) => one !== last)];
				};
				for (const thing of things) await change(thing, more, ctx);
				return null;
			},
			gone: ({ thing }, ctx) =>
				self.tx(async (tx) => {
					if ((await tx.get(notes, { thing })) !== undefined) tx.delete(notes, { thing });
					return null;
				}, ctx),
		};
	});
}
