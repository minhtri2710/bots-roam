// What the stored memories share on the server: a bot's, a coordinator's and the one about a person.
import { createHash } from "node:crypto";
import { invalid, type SessionId, uuidv7 } from "@earendil-works/pi-roam/v1";
import type { By, Entry, MemoryChange } from "../contract.ts";
import { MemoryError } from "./memory.ts";

export const refused = (error: unknown) =>
	invalid(
		"args",
		`bots: ${(error as Error).message}`,
		error instanceof MemoryError ? { message: error.words } : undefined,
	);
/** A copy of a stored value: what is kept or answered may not outlive the live draft. */
export const plain = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;
/** In place of the id of a session that a reader may not know of. */
export const UNNAMED = "" as SessionId;
/** As people and agents get it: that an agent wrote it, not in which session, which may be a Private one. */
export const byShown = (by: By): By => (by.kind === "agent" ? { ...by, session: UNNAMED } : by);
export const entryShown = (entry: Entry): Entry => ({ ...entry, by: byShown(entry.by) });
/** The id of an agent's change begins with its session's. */
export const changeId = ({ id, by }: Pick<MemoryChange, "id" | "by">) =>
	by.kind === "agent" && id.includes(by.session) ? createHash("sha256").update(id).digest("hex") : id;
export const changeShown = (change: MemoryChange): MemoryChange => ({
	...change,
	id: changeId(change),
	by: byShown(change.by),
	removed: change.removed.map(entryShown),
	added: change.added.map(entryShown),
});
/** The stored id of the change that a reader knows by `id`. */
export const storedChange = (changes: readonly MemoryChange[], id: string): string =>
	changes.find((change) => changeId(change) === id)?.id ?? id;
/**
 * Of two crossing edits of one thing, only the later one may write what is stored apart from its revision: answers whether
 * `rev` is still the last one told of `id`.
 */
export function lastEdits() {
	const revs = new Map<string, number>();
	return {
		tell: (id: string, rev: number) => void revs.set(id, Math.max(rev, revs.get(id) ?? 0)),
		isLast: (id: string, rev: number) => revs.get(id) === rev,
	};
}
/** Short: agents name entries by it, and every prompt carries it. */
export const shortId = () => uuidv7().replaceAll("-", "").slice(-10);
