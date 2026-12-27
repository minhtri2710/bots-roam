// What the stored memories share on the server: a bot's, a coordinator's and the one about a person.
import { invalid, uuidv7 } from "@earendil-works/pi-roam/v1";
import { MemoryError } from "./memory.ts";

export const refused = (error: unknown) =>
	invalid(
		"args",
		`bots: ${(error as Error).message}`,
		error instanceof MemoryError ? { message: error.words } : undefined,
	);
/** A copy of a stored value: what is kept or answered may not outlive the live draft. */
export const plain = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;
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
