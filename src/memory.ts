// The memory's changes, pure. Errors reach whoever asked, agents too: they say what to do.
import type { EpochMs } from "@earendil-works/pi-roam/v1";
import {
	type By,
	CHANGES_KEPT,
	CHANGES_SIZE,
	type Entry,
	MEMORY_MAX,
	type Memory,
	type MemoryChange,
	type MemoryEdit,
} from "../contract.ts";

/** A bot's memory as stored: the entries and the last changes, the newest first. */
export type Kept = { memory: Memory; changes: MemoryChange[] };

export const NO_MEMORY: Kept = { memory: { rev: 0, entries: [] }, changes: [] };

const size = (entries: readonly Entry[]) => entries.reduce((sum, { text }) => sum + text.length, 0);

/** Those of `changes` that fit the limits, the first always. */
function newest(changes: readonly MemoryChange[]): MemoryChange[] {
	let left = CHANGES_SIZE;
	const over = changes.findIndex((change) => {
		left -= JSON.stringify(change).length;
		return left < 0;
	});
	return changes.slice(0, Math.min(over === -1 ? changes.length : Math.max(over, 1), CHANGES_KEPT));
}

function current(entries: readonly Entry[], { id, rev }: { id: string; rev: number }): Entry {
	const entry = entries.find((one) => one.id === id);
	if (entry === undefined) throw new Error(`there is no entry ${id}: read the memory again`);
	if (entry.rev !== rev) throw new Error(`entry ${id} changed since you read it: read the memory again`);
	return entry;
}

/** `newId` makes the ids of new entries. */
export function changeMemory(
	kept: Kept,
	edit: MemoryEdit,
	{ change, by, at, newId }: { change: string; by: By; at: EpochMs; newId: () => string },
): { kept: Kept; change: string | null } {
	if (kept.changes.some(({ id }) => id === change)) return { kept, change };
	const { rev, entries } = kept.memory;
	const next = rev + 1;
	const removed: Entry[] = [];
	const updated = new Map<string, Entry>();
	for (const { id, rev: read, ...fields } of edit.update ?? []) {
		const old = current(entries, { id, rev: read });
		if (updated.has(id)) throw new Error(`entry ${id} is named twice`);
		removed.push(old);
		// Only new text makes a new author: a dream leaves a person's entries alone, also one an agent confirmed.
		const author = fields.text === undefined || fields.text === old.text ? old.by : by;
		updated.set(id, { ...old, ...fields, rev: next, at, by: author });
	}
	const gone = new Set<string>();
	for (const one of edit.remove ?? []) {
		if (updated.has(one.id) || gone.has(one.id)) throw new Error(`entry ${one.id} is named twice`);
		removed.push(current(entries, one));
		gone.add(one.id);
	}
	const fresh = (edit.add ?? []).map((draft): Entry => ({ ...draft, id: newId(), rev: next, at, by }));
	const added = [...updated.values(), ...fresh];
	if (added.length === 0 && removed.length === 0) return { kept, change: null };
	const after = [...entries.filter(({ id }) => !gone.has(id)).map((one) => updated.get(one.id) ?? one), ...fresh];
	const length = size(after);
	if (length > MEMORY_MAX && length > size(entries))
		throw new Error(
			`the memory would hold ${length} characters of at most ${MEMORY_MAX}: remove or shorten entries first`,
		);
	const made: MemoryChange = { id: change, at, by, note: edit.note ?? "", removed, added, undone: false };
	return {
		kept: { memory: { rev: next, entries: after }, changes: newest([made, ...kept.changes]) },
		change,
	};
}

/** Takes a change back; an entry changed or removed since stays as it is. */
export function undoMemory(kept: Kept, id: string): Kept {
	const change = kept.changes.find((one) => one.id === id);
	if (change === undefined) throw new Error("this change is no longer kept");
	if (change.undone) throw new Error("this change was undone already");
	const next = kept.memory.rev + 1;
	const added = new Map(change.added.map((entry) => [entry.id, entry.rev]));
	const before = new Map(change.removed.map((entry) => [entry.id, { ...entry, rev: next }]));
	const entries = kept.memory.entries.flatMap((entry) => {
		if (added.get(entry.id) !== entry.rev) return [entry];
		const old = before.get(entry.id);
		return old === undefined ? [] : [old];
	});
	const there = new Set(entries.map((entry) => entry.id));
	for (const entry of before.values()) if (!added.has(entry.id) && !there.has(entry.id)) entries.push(entry);
	return {
		memory: { rev: next, entries },
		changes: kept.changes.map((one) => (one.id === id ? { ...one, undone: true } : one)),
	};
}
