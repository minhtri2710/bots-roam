// The memory's changes, pure. An error's text is for agents and says what to do; people read its `words`.
import type { EpochMs, MessageData } from "@earendil-works/pi-roam/v1";
import {
	type By,
	CHANGES_KEPT,
	CHANGES_SIZE,
	type Entry,
	type KeptText,
	MEMORY_MAX,
	type Memory,
	type MemoryChange,
	type MemoryEdit,
	messages,
} from "../contract.ts";
import { type SecretKind, secretIn } from "./secrets.ts";
import { line, unquoted } from "./words.ts";

export class MemoryError extends Error {
	readonly words: MessageData;

	constructor(text: string, words: MessageData) {
		super(text);
		this.words = words;
	}
}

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

const SECRETS: Record<SecretKind, readonly [what: string, words: MessageData]> = {
	privateKey: ["a private key", messages.message("secretPrivateKey")],
	key: ["an access key", messages.message("secretKey")],
	password: ["a password", messages.message("secretPassword")],
	code: ["a PIN or a code", messages.message("secretCode")],
	card: ["a card number", messages.message("secretCard")],
	signIn: ["a link with a sign-in in it", messages.message("secretSignIn")],
};
/** Refuses a text with a secret in it, and says of what kind: never the text, which would be in the log then. */
function refuseSecret(text: string): void {
	const kind = secretIn(text);
	if (kind === undefined) return;
	const [what, words] = SECRETS[kind];
	throw new MemoryError(
		`this looks like ${what}, and a memory keeps no secrets: nothing was saved. Write where it is kept instead, never the secret itself`,
		words,
	);
}

function current(entries: readonly Entry[], { id, rev }: { id: string; rev: number }): Entry {
	const entry = entries.find((one) => one.id === id);
	if (entry === undefined)
		throw new MemoryError(`there is no entry ${id}: read the memory again`, messages.message("entryGone"));
	if (entry.rev !== rev)
		throw new MemoryError(
			`entry ${id} changed since you read it: read the memory again`,
			messages.message("entryChanged"),
		);
	return entry;
}

/** `fields` as `by` means them: an agent reads and writes entries quoted, so one sent back as it was shown is unchanged. */
function meant<T extends { readonly text?: string }>(fields: T, by: By, old?: Entry): T {
	if (by.kind === "person" || fields.text === undefined) return fields;
	return { ...fields, text: fields.text.trim() === (old && line(old.text)) ? old!.text : unquoted(fields.text) };
}

/** `newId` makes the ids of new entries. */
export function changeMemory(
	kept: Kept,
	edit: MemoryEdit,
	{ change, by, at, newId }: { change: string; by: By; at: EpochMs; newId: () => string },
): { kept: Kept; change: string | null } {
	if (kept.changes.some(({ id }) => id === change)) return { kept, change };
	refuseSecret(edit.note ?? "");
	const { rev, entries } = kept.memory;
	const next = rev + 1;
	const removed: Entry[] = [];
	const updated = new Map<string, Entry>();
	for (const { id, rev: read, ...given } of edit.update ?? []) {
		const old = current(entries, { id, rev: read });
		const fields = meant(given, by, old);
		// One stored already stays as it is, and can be confirmed.
		if (fields.text !== undefined && fields.text !== old.text) refuseSecret(fields.text);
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
	const fresh = (edit.add ?? []).map((draft): Entry => {
		const fields = meant(draft, by);
		refuseSecret(fields.text);
		return { ...fields, id: newId(), rev: next, at, by };
	});
	const added = [...updated.values(), ...fresh];
	if (added.length === 0 && removed.length === 0) return { kept, change: null };
	const after = [...entries.filter(({ id }) => !gone.has(id)).map((one) => updated.get(one.id) ?? one), ...fresh];
	const length = size(after);
	if (length > MEMORY_MAX && length > size(entries))
		throw new MemoryError(
			`the memory would hold ${length} characters of at most ${MEMORY_MAX}: remove or shorten entries first`,
			messages.message("memoryFull", MEMORY_MAX),
		);
	const made: MemoryChange = { id: change, at, by, note: edit.note ?? "", removed, added, undone: false };
	return {
		kept: { memory: { rev: next, entries: after }, changes: newest([made, ...kept.changes]) },
		change,
	};
}

/** Takes a change back; an entry changed or removed since stays as it is. Refused, it is kept to be undone later. */
export function undoMemory(kept: Kept, id: string): Kept {
	const change = kept.changes.find((one) => one.id === id);
	if (change === undefined) throw new MemoryError("this change is no longer kept", messages.message("changeGone"));
	if (change.undone) throw new MemoryError("this change was undone already", messages.message("changeUndone"));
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
	const length = size(entries);
	if (length > MEMORY_MAX && length > size(kept.memory.entries))
		throw new MemoryError(
			`the memory would hold ${length} characters of at most ${MEMORY_MAX}: remove or shorten entries first, then undo`,
			messages.message("undoFull", MEMORY_MAX),
		);
	return {
		memory: { rev: next, entries },
		changes: kept.changes.map((one) => (one.id === id ? { ...one, undone: true } : one)),
	};
}

/**
 * Takes a text no entry says any more out of every change, for good. In a change that has it the entry goes on both sides,
 * so that undoing the rest neither brings it back nor touches the entry; the note goes too, as it may tell of it.
 */
export function forgetText(kept: Kept, { change, entry, side }: KeptText): Kept {
	const text = kept.changes.find(({ id }) => id === change)?.[side].find(({ id }) => id === entry)?.text;
	if (text === undefined) throw new MemoryError("this text is no longer kept there", messages.message("textGone"));
	if (kept.memory.entries.some((one) => one.text === text))
		throw new MemoryError(
			"this text is still in the memory: remove its entry first",
			messages.message("textRemembered"),
		);
	return {
		memory: { ...kept.memory, rev: kept.memory.rev + 1 },
		changes: kept.changes.map((one) => {
			const gone = new Set([...one.removed, ...one.added].filter((each) => each.text === text).map(({ id }) => id));
			if (gone.size === 0) return one.note.includes(text) ? { ...one, note: "" } : one;
			const left = (entries: Entry[]) => entries.filter(({ id }) => !gone.has(id));
			return { ...one, note: "", removed: left(one.removed), added: left(one.added) };
		}),
	};
}
