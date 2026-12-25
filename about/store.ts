// The memory about each person, by person. Version 1 ships with 0.3.0. Server code of this plugin only: it checks no caller.
import {
	arr,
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
	str,
	uuidv7,
} from "@earendil-works/pi-roam/v1";
import { By, Memory, MemoryAnswer, MemoryChange, MemoryEdit } from "../contract.ts";
import { botsPlugin } from "../plugin.ts";
import { changeMemory, type Kept, NO_MEMORY, undoMemory } from "../src/memory.ts";
import { plain, refused, shortId } from "../src/stored.ts";

const KeptAbout = obj({ memory: Memory, changes: arr(MemoryChange) });

const Abouts = botsPlugin.table("about", {
	version: 1,
	columns: { person: PersonId, kept: json(KeptAbout, { version: 1 }) },
	key: ["person"],
});

export const AboutStore = botsPlugin.local("about-store", {
	version: 1,
	params: {},
	members: {
		kept: queries(KeptAbout, { of: obj({ person: PersonId }) }),
		change: method(obj({ person: PersonId, edit: MemoryEdit, by: By }), MemoryAnswer),
		undo: method(obj({ person: PersonId, change: str() }), MemoryAnswer),
		/** Persons removed from this Pi. Safe to repeat. */
		gone: method(obj({ persons: arr(PersonId) })),
	},
});

export function serveAboutStore(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(AboutStore, (_params, self) => {
		const abouts = self.table(Abouts);
		const write = <A>(
			person: PersonId,
			move: (now: Kept) => { kept: Kept; change: A },
			ctx: Parameters<typeof self.tx>[1],
		) =>
			self.tx(async (tx) => {
				const row = await tx.get(abouts, { person });
				let next: { kept: Kept; change: A };
				try {
					next = move(row === undefined ? NO_MEMORY : plain(row.kept as Kept));
				} catch (error) {
					throw refused(error);
				}
				tx.put(abouts, { person, kept: next.kept });
				return { change: next.change, memory: next.kept.memory };
			}, ctx);
		return {
			kept: self.queries(
				abouts,
				{ map: ({ kept }) => kept, reads: ["kept"] },
				{ of: ({ person }: { person: PersonId }) => query(Abouts).where((row) => eq(row.person, person)) },
			),
			change: ({ person, edit, by }, ctx) => {
				const made = { change: edit.id ?? uuidv7(), by, at: epochNow(), newId: shortId };
				return write(person, (now) => changeMemory(now, edit, made), ctx);
			},
			undo: ({ person, change }, ctx) => write(person, (now) => ({ kept: undoMemory(now, change), change }), ctx),
			gone: ({ persons }, ctx) =>
				self.tx(async (tx) => {
					tx.deleteWhere(abouts, (row) => inArray(row.person, persons));
					return null;
				}, ctx),
		};
	});
}
