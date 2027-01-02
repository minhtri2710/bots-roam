// Reading what was said in a session since a bot last read it: how much there is, and as much of it as a run has room for,
// from where the last run ended. What doesn't fit waits for the next run.
import { withTicks } from "@earendil-works/pi-roam/v1";
import type { EntryRecord } from "@earendil-works/pi-roam/v1/server";
import { AgentConversation } from "@earendil-works/pi-roam/v1/sessions";
import { RUNS_KEPT } from "./contract.ts";
import type { Call, Row } from "./places.ts";
import type { Bookmark } from "./store.ts";
import { bytesOf, lineOf, portionOf, type Said, startOf, type Told } from "./text.ts";

const PAGE = 100;
/** Most entries are tool calls and results, which are passed over. */
const PAGES_MAX = 50;
/** Sizes kept in memory; begun anew when there are more. */
const KNOWN_MAX = 1_000;

const bookmarkOf = (read: readonly Bookmark[], { session }: Row) => read.find((one) => one.session === session);

export const isFresh = (read: readonly Bookmark[], row: Row): boolean =>
	(row.summary?.answeredAt ?? 0) > 0 && row.touchedAt > (bookmarkOf(read, row)?.at ?? 0);

/** What was said in `row`'s session after entry `after`, oldest first: the newest `most` bytes of it, one message at least. */
async function unread(
	row: Row,
	after: number,
	most: number,
	ctx: Call,
): Promise<{ said: Said[]; last: number; cut: boolean }> {
	const conversation = row.summary!.main;
	const held = withTicks(await ctx.get(AgentConversation, { session: row.session, conversation }), "read");
	if (held === undefined) throw new Error("a session can't be read");
	const said: Said[] = [];
	let last = after;
	let left = most;
	let maxEntry: number | undefined;
	const ends = (cut: boolean) => ({ said: said.reverse(), last, cut });
	for (let page = 0; ; page++) {
		const bounds = { minEntry: after + 1, ...(maxEntry === undefined ? {} : { maxEntry }) };
		const { items, more } = await held.entries({ ...bounds, order: "descending", limit: PAGE } as never, ctx);
		const entries = (items as EntryRecord[]).toSorted((a, b) => b.id - a.id);
		for (const entry of entries) {
			last = Math.max(last, entry.id);
			const line = lineOf(entry);
			if (line === undefined) continue;
			left -= bytesOf(line);
			if (left < 0 && said.length > 0) return ends(true);
			said.push({ entry: entry.id, at: entry.model?.[0]?.timestamp ?? row.touchedAt, line });
		}
		const first = entries.at(-1)?.id;
		if (!more || first === undefined || first <= after + 1) return ends(false);
		if (page + 1 >= PAGES_MAX) return ends(true);
		maxEntry = first - 1;
	}
}

/**
 * What a run reads of `row`'s session: `share` bytes of the `left` ones of `whole`, and the bookmark it leaves. The session stays
 * fresh while there is more. Without lines and with more there is no room left for its next message: the next run reads it.
 */
export async function read(
	row: Row,
	bookmarks: readonly Bookmark[],
	{ share, left, whole }: { share: number; left: number; whole: number },
	ctx: Call,
): Promise<{ told: Told; seen: Bookmark[] }> {
	const { session, name } = row;
	const before = bookmarkOf(bookmarks, row);
	const { said, last, cut } = await unread(row, before?.entry ?? 0, whole * RUNS_KEPT, ctx);
	const lines = portionOf(said, share, left);
	const [first] = said;
	// Larger than a whole run: its start, or no run would ever get past it.
	const isShort = first !== undefined && lines.length === 0 && left === whole;
	if (isShort) lines.push(startOf(first.line, left));
	const more = lines.length < said.length;
	const seen = {
		session,
		entry: more ? (said[lines.length - 1]?.entry ?? 0) : last,
		at: (more ? (before?.at ?? 0) : row.touchedAt) as Bookmark["at"],
	};
	return {
		told: { name, lines, cut: cut || isShort, more },
		seen: more && lines.length === 0 ? [] : [seen],
	};
}

/** `since`: when the oldest of it was said, where it is less than was asked for. */
export type News = { bytes: number; since: number };
const known = new Map<string, News & { touchedAt: number; most: number }>();

/**
 * How much was said in `row`'s session since the bot read it, up to `most` bytes. Kept in memory while the session rests, as
 * a look at it starts its worker. `exact`: that nothing is left is looked up each time.
 */
export async function newsOf(
	row: Row,
	bookmarks: readonly Bookmark[],
	most: number,
	ctx: Call,
	exact = false,
): Promise<News> {
	if (!isFresh(bookmarks, row)) return { bytes: 0, since: row.touchedAt };
	const after = bookmarkOf(bookmarks, row)?.entry ?? 0;
	const key = `${row.session}:${after}`;
	const kept = known.get(key);
	const isKnown = kept?.touchedAt === row.touchedAt && (kept.bytes >= most || kept.most >= most);
	if (isKnown && !(exact && kept.bytes === 0)) return kept;
	const { said, cut } = await unread(row, after, most, ctx);
	// Cut: what didn't fit makes it more than was asked for.
	const bytes = cut ? most : said.reduce((sum, { line }) => sum + bytesOf(line), 0);
	const news = { bytes, since: said[0]?.at ?? row.touchedAt };
	if (known.size >= KNOWN_MAX) known.clear();
	known.set(key, { ...news, touchedAt: row.touchedAt, most });
	return news;
}
