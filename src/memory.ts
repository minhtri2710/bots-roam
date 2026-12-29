// The memory's changes, pure. An error's text is for agents and says what to do; people read its `words`.
import type { EpochMs, MessageData } from "@earendil-works/pi-roam/v1";
import {
	type By,
	CHANGES_KEPT,
	CHANGES_SIZE,
	type Entry,
	type KeptText,
	MEMORY_MAX,
	type MemoryChange,
	type MemoryEdit,
	type MemoryKept,
	messages,
} from "../contract.ts";
import { type SecretKind, secretIn } from "./secrets.ts";
import { dayIn, isDay, isEnded, zoneHere } from "./until.ts";
import { bare, line, unquoted } from "./words.ts";

export class MemoryError extends Error {
	readonly words: MessageData;

	constructor(text: string, words: MessageData) {
		super(text);
		this.words = words;
	}
}

/** A bot's memory as stored: the entries and the last changes, the newest first. */
export type Kept = { memory: MemoryKept; changes: MemoryChange[] };

export const NO_MEMORY: Kept = { memory: { rev: 0, entries: [] }, changes: [] };

const size = (entries: readonly Entry[]) => entries.reduce((sum, { text }) => sum + text.length, 0);

/** Those of `changes` that fit the limits, the first always. */
function newest(changes: readonly MemoryChange[]): MemoryChange[] {
	let left = CHANGES_SIZE;
	const over = changes.findIndex((change) => {
		left -= JSON.stringify(change).length;
		return left < 0;
	});
	const kept = Math.min(over === -1 ? changes.length : Math.max(over, 1), CHANGES_KEPT);
	return changes.filter((change, at) => at < kept || isMark(change));
}

const MARK = "forgot-";
/**
 * Whether it is no change but the mark that a text was forgotten for good, and when: it holds no text, only the last one
 * is kept, and no limit pushes it out.
 */
export const isMark = ({ id }: Pick<MemoryChange, "id">): boolean => id.startsWith(MARK);
/** Whether the dream `run` began before a text was forgotten for good: its answer may hold that text. Both ids tell the time. */
export const isVoid = (changes: readonly MemoryChange[], run: string): boolean =>
	changes.some((change) => isMark(change) && run < change.id.slice(MARK.length));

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
		`this looks like ${what}, and a memory keeps no secrets: nothing was saved. Write it without the value, for example where it is kept`,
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

/** When a change is made, and the zone its day counts in. */
type When = { readonly at: number; readonly zone: string };
const here = (): When => ({ at: Date.now(), zone: zoneHere() });

/** `entry` with `until` as its last day: null takes it away, undefined leaves it. */
function dated({ until: old, ...entry }: Entry, until: string | null | undefined, by: By, { at, zone }: When): Entry {
	const last = until === undefined ? old : (until ?? undefined);
	if (last === undefined) return entry;
	if (last !== old && !isDay(last))
		throw new MemoryError(`${last} is no day: write it as 2026-12-31`, messages.message("noDay"));
	if (last !== old && by.kind === "agent" && isEnded({ until: last }, at, zone))
		throw new MemoryError(
			`${last} is over, today is ${dayIn(at, zone)}: no session would get this entry`,
			messages.message("noDay"),
		);
	return { ...entry, until: last };
}

/** Refuses `after` where it is too large. An agent never sees the ended entries: it asks a person to look at them. */
function refuseFull(
	after: readonly Entry[],
	before: readonly Entry[],
	key: "memoryFull" | "undoFull",
	when: When,
): void {
	const length = size(after);
	if (length <= MEMORY_MAX || length <= size(before)) return;
	const ended = after.filter((entry) => isEnded(entry, when.at, when.zone)).length;
	const first =
		ended === 0 ? "" : `. ${ended} of its entries ended and still count: ask a person to remove those first`;
	throw new MemoryError(
		`the memory would hold ${length} characters of at most ${MEMORY_MAX}: remove or shorten entries first${key === "undoFull" ? ", then undo" : ""}${first}`,
		messages.message(key, MEMORY_MAX, ended),
	);
}

/** `newId` makes the ids of new entries. */
export function changeMemory(
	kept: Kept,
	edit: MemoryEdit,
	{
		change,
		by,
		at,
		newId,
		zone = zoneHere(),
	}: { change: string; by: By; at: EpochMs; newId: () => string; zone?: string },
): { kept: Kept; change: string | null } {
	if (kept.changes.some(({ id }) => id === change)) return { kept, change };
	if (by.kind === "plugin" && isVoid(kept.changes, change))
		throw new Error("a text was forgotten for good since this dream began: nothing was saved");
	refuseSecret(edit.note ?? "");
	const { rev, entries } = kept.memory;
	const next = rev + 1;
	const removed: Entry[] = [];
	const updated = new Map<string, Entry>();
	const when = { at, zone };
	for (const { id, rev: read, until, ...given } of edit.update ?? []) {
		const old = current(entries, { id, rev: read });
		const fields = meant(given, by, old);
		// One stored already stays as it is, and can be confirmed.
		if (fields.text !== undefined && fields.text !== old.text) refuseSecret(fields.text);
		if (updated.has(id)) throw new Error(`entry ${id} is named twice`);
		removed.push(old);
		// Only new text makes a new author: a dream leaves a person's entries alone, also one an agent confirmed.
		const author = fields.text === undefined || fields.text === old.text ? old.by : by;
		updated.set(id, dated({ ...old, ...fields, rev: next, at, by: author }, until, by, when));
	}
	const gone = new Set<string>();
	for (const one of edit.remove ?? []) {
		if (updated.has(one.id) || gone.has(one.id)) throw new Error(`entry ${one.id} is named twice`);
		removed.push(current(entries, one));
		gone.add(one.id);
	}
	const fresh = (edit.add ?? []).map(({ until, ...draft }): Entry => {
		const fields = meant(draft, by);
		refuseSecret(fields.text);
		return dated({ ...fields, id: newId(), rev: next, at, by }, until, by, when);
	});
	const added = [...updated.values(), ...fresh];
	if (added.length === 0 && removed.length === 0) return { kept, change: null };
	const after = [...entries.filter(({ id }) => !gone.has(id)).map((one) => updated.get(one.id) ?? one), ...fresh];
	refuseFull(after, entries, "memoryFull", when);
	const made: MemoryChange = { id: change, at, by, note: edit.note ?? "", removed, added, undone: false };
	return {
		kept: { memory: { rev: next, entries: after }, changes: newest([made, ...kept.changes]) },
		change,
	};
}

/** Which entries an undo of `change` can't bring back: from before the check, with a secret in them. */
export function heldBack({ added, removed }: MemoryChange, entries: readonly Entry[]): Entry[] {
	const made = new Map(added.map(({ id, rev }) => [id, rev]));
	const now = new Map(entries.map((entry) => [entry.id, entry]));
	return removed.filter(
		({ id, text }) => now.get(id)?.rev === made.get(id) && now.get(id)?.text !== text && secretIn(text) !== undefined,
	);
}

/**
 * Takes a change back; an entry changed or removed since stays as it is, and one from before the check with a secret in it
 * stays out. Refused, also when only such ones would come back, it is kept to be undone later.
 */
export function undoMemory(kept: Kept, id: string, when: When = here()): Kept {
	const change = kept.changes.find((one) => one.id === id);
	if (change === undefined) throw new MemoryError("this change is no longer kept", messages.message("changeGone"));
	if (change.undone) throw new MemoryError("this change was undone already", messages.message("changeUndone"));
	const next = kept.memory.rev + 1;
	const added = new Map(change.added.map((entry) => [entry.id, entry.rev]));
	const now = new Map(kept.memory.entries.map((entry) => [entry.id, entry]));
	const out = heldBack(change, kept.memory.entries);
	const outIds = new Set(out.map(({ id }) => id));
	const before = new Map(
		change.removed.filter(({ id }) => !outIds.has(id)).map((entry) => [entry.id, { ...entry, rev: next }]),
	);
	const entries = kept.memory.entries.flatMap((entry) => {
		if (added.get(entry.id) !== entry.rev || outIds.has(entry.id)) return [entry];
		const old = before.get(entry.id);
		return old === undefined ? [] : [old];
	});
	const there = new Set(entries.map((entry) => entry.id));
	for (const entry of before.values()) if (!added.has(entry.id) && !there.has(entry.id)) entries.push(entry);
	const isSame = entries.length === now.size && entries.every((entry) => now.get(entry.id) === entry);
	if (isSame && out.length > 0) refuseSecret(out[0]!.text);
	refuseFull(entries, kept.memory.entries, "undoFull", when);
	return {
		memory: { rev: next, entries },
		changes: kept.changes.map((one) => (one.id === id ? { ...one, undone: true } : one)),
	};
}

/**
 * Takes a text no entry says any more out of every change, for good. In a change that has it the entry goes on both sides,
 * so that undoing the rest neither brings it back nor touches the entry; the note goes too, as it may tell of it. With
 * `mark`, no dream that began before writes into the memory any more.
 */
export function forgetText(
	kept: Kept,
	{ change, entry, side }: KeptText,
	mark?: { readonly id: string; readonly at: EpochMs; readonly by: By },
): Kept {
	const text = kept.changes.find(({ id }) => id === change)?.[side].find(({ id }) => id === entry)?.text;
	if (text === undefined) throw new MemoryError("this text is no longer kept there", messages.message("textGone"));
	const says = bare(text);
	if (kept.memory.entries.some((one) => bare(one.text) === says))
		throw new MemoryError(
			"this text is still in the memory: remove its entry first",
			messages.message("textRemembered"),
		);
	const marks: MemoryChange[] =
		mark === undefined ? [] : [{ ...mark, id: `${MARK}${mark.id}`, note: "", removed: [], added: [], undone: true }];
	const changes = mark === undefined ? kept.changes : kept.changes.filter((one) => !isMark(one));
	return {
		memory: { ...kept.memory, rev: kept.memory.rev + 1 },
		changes: marks.concat(
			changes.map((one) => {
				const gone = new Set(
					[...one.removed, ...one.added].filter((each) => bare(each.text) === says).map(({ id }) => id),
				);
				if (gone.size === 0) return says !== "" && bare(one.note).includes(says) ? { ...one, note: "" } : one;
				const left = (entries: Entry[]) => entries.filter(({ id }) => !gone.has(id));
				return { ...one, note: "", removed: left(one.removed), added: left(one.added) };
			}),
		),
	};
}
