// The last day an entry counts. It is stored at the end of the entry's id, as "k3f9x2a1c4@2026-12-31": a field of its own would
// ask for a higher version of every stored memory, which an older Bots couldn't open. Only this file knows that form.
import type { Static } from "@earendil-works/pi-roam/v1";
import type { Entry, EntryV1, KeptV1, Memory, MemoryChange, MemoryKept } from "../contract.ts";

const DATED = /^(.+)@(\d{4}-\d{2}-\d{2})$/;

/** Whether `day` is a day there is, written as 2026-12-31: such texts sort as their days do. */
export function isDay(day: string): boolean {
	const at = /^\d{4}-\d{2}-\d{2}$/.test(day) ? Date.parse(`${day}T00:00:00Z`) : Number.NaN;
	return !Number.isNaN(at) && new Date(at).toISOString().slice(0, 10) === day;
}

/** The time zone of the machine this runs on. */
export const zoneHere = (): string => Intl.DateTimeFormat().resolvedOptions().timeZone;

/** The day in `zone` at `now`; in the reader's own where theirs doesn't know that zone. */
export function dayIn(now: number, zone: string | undefined): string {
	const as = { year: "numeric", month: "2-digit", day: "2-digit" } as const;
	let format: Intl.DateTimeFormat;
	try {
		format = new Intl.DateTimeFormat("en-US", { ...as, timeZone: zone });
	} catch {
		format = new Intl.DateTimeFormat("en-US", as);
	}
	const part = Object.fromEntries(format.formatToParts(now).map(({ type, value }) => [type, value]));
	return `${part.year}-${part.month}-${part.day}`;
}

/** Its last day is over: it is no longer given to a model, and people see it as ended. */
export const isEnded = ({ until }: Pick<Entry, "until">, now: number, zone: string | undefined): boolean =>
	until !== undefined && until < dayIn(now, zone);
export const inForce = ({ entries, zone }: Pick<Memory, "entries" | "zone">, now: number): Entry[] =>
	entries.filter((entry) => !isEnded(entry, now, zone));

/** A memory as it is told, with the zone its days count in. */
export const told = (memory: MemoryKept): Memory =>
	memory.entries.some(({ until }) => until !== undefined) ? { ...memory, zone: zoneHere() } : memory;

/** An id whose end is no such day is a plain one: the entry stays in force. */
function entryOf(stored: EntryV1): Entry {
	const [, id, until] = DATED.exec(stored.id) ?? [];
	return id !== undefined && until !== undefined && isDay(until) ? { ...stored, id, until } : stored;
}
const storedEntry = ({ until, ...entry }: Entry): EntryV1 =>
	until === undefined ? entry : { ...entry, id: `${entry.id}@${until}` };

type Kept = { memory: MemoryKept; changes: MemoryChange[] };
export function keptOf({ memory, changes }: Static<typeof KeptV1>): Kept {
	// An older Bots, which takes another date for another entry, can by an undo put an old state beside the entry as it was
	// changed since. As in an undo here, the changed one stays: it stands first. The other's text is still under Changes.
	const ids = new Set<string>();
	const entries = memory.entries.map(entryOf).filter(({ id }) => !ids.has(id) && ids.add(id));
	return {
		memory: { ...memory, entries },
		changes: changes.map((one) => ({
			...one,
			removed: one.removed.map(entryOf),
			added: one.added.map(entryOf),
		})),
	};
}
export const storedKept = ({ memory, changes }: Kept): Static<typeof KeptV1> => ({
	memory: { ...memory, entries: memory.entries.map(storedEntry) },
	changes: changes.map((one) => ({
		...one,
		removed: one.removed.map(storedEntry),
		added: one.added.map(storedEntry),
	})),
});
