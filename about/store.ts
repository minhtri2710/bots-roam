// The memory about each person, by person. Version 1 ships with 0.3.0. Server code of this plugin only: it checks no caller.
import {
	arr,
	bool,
	epochNow,
	eq,
	type FacetHost,
	inArray,
	json,
	method,
	obj,
	PersonId,
	type PiRoamPrincipal,
	queries,
	query,
	SessionId,
	str,
	uuidv7,
} from "@earendil-works/pi-roam/v1";
import { By, KeptText, KeptV1, MemoryAnswer, MemoryChange, MemoryEdit, MemoryKept } from "../contract.ts";
import { botsPlugin } from "../plugin.ts";
import { changeMemory, forgetText, type Kept, NO_MEMORY, undoMemory } from "../src/memory.ts";
import { plain, refused, shortId } from "../src/stored.ts";
import { told as asTold, keptOf, storedKept } from "../src/until.ts";

const KeptAbout = obj({ memory: MemoryKept, changes: arr(MemoryChange) });

const Abouts = botsPlugin.table("about", {
	version: 1,
	columns: { person: PersonId, kept: json(KeptV1, { version: 1 }) },
	key: ["person"],
});

const Told = botsPlugin.table("about-told", { version: 1, columns: { session: SessionId }, key: ["session"] });

export const AboutStore = botsPlugin.local("about-store", {
	version: 2,
	params: {},
	members: {
		kept: queries(KeptAbout, { of: obj({ person: PersonId }) }),
		change: method(obj({ person: PersonId, edit: MemoryEdit, by: By }), MemoryAnswer),
		undo: method(obj({ person: PersonId, change: str() }), MemoryAnswer),
		forgetText: method(obj({ person: PersonId, at: KeptText }), MemoryAnswer),
		/** Notes for good that an agent of the session is told what is known about a person. */
		tell: method(obj({ session: SessionId })),
		wasTold: method(obj({ session: SessionId }), bool()),
		/** The session is gone. Safe to repeat. */
		forget: method(obj({ session: SessionId })),
		/** Persons removed from this Pi. Safe to repeat. */
		gone: method(obj({ persons: arr(PersonId) })),
	},
});

export function serveAboutStore(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(AboutStore, (_params, self) => {
		const abouts = self.table(Abouts);
		const told = self.table(Told);
		const write = <A>(
			person: PersonId,
			move: (now: Kept) => { kept: Kept; change: A },
			ctx: Parameters<typeof self.tx>[1],
		) =>
			self.tx(async (tx) => {
				const row = await tx.get(abouts, { person });
				let next: { kept: Kept; change: A };
				try {
					next = move(row === undefined ? NO_MEMORY : keptOf(plain(row.kept)));
				} catch (error) {
					throw refused(error);
				}
				tx.put(abouts, { person, kept: storedKept(next.kept) });
				return { change: next.change, memory: asTold(next.kept.memory) };
			}, ctx);
		return {
			kept: self.queries(
				abouts,
				{ map: ({ kept }) => keptOf(kept), reads: ["kept"] },
				{ of: ({ person }: { person: PersonId }) => query(Abouts).where((row) => eq(row.person, person)) },
			),
			change: ({ person, edit, by }, ctx) => {
				const made = { change: edit.id ?? uuidv7(), by, at: epochNow(), newId: shortId };
				return write(person, (now) => changeMemory(now, edit, made), ctx);
			},
			undo: ({ person, change }, ctx) => write(person, (now) => ({ kept: undoMemory(now, change), change }), ctx),
			forgetText: ({ person, at }, ctx) =>
				write(person, (now) => ({ kept: forgetText(now, at), change: null }), ctx),
			tell: ({ session }, ctx) =>
				self.tx(async (tx) => {
					if ((await tx.get(told, { session })) === undefined) tx.put(told, { session });
					return null;
				}, ctx),
			wasTold: ({ session }, ctx) => self.tx(async (tx) => (await tx.get(told, { session })) !== undefined, ctx),
			forget: ({ session }, ctx) =>
				self.tx(async (tx) => {
					if ((await tx.get(told, { session })) !== undefined) tx.delete(told, { session });
					return null;
				}, ctx),
			gone: ({ persons }, ctx) =>
				self.tx(async (tx) => {
					tx.deleteWhere(abouts, (row) => inArray(row.person, persons));
					return null;
				}, ctx),
		};
	});
}
