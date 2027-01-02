// Bots archives a session only once Dream Mode has read it, for nobody can read one that is archived. It waits with those
// that a bot is still to read: not for ever, as a dream can fail for days, and then the bot's page says so.
import type { Context, SessionId, ThingId } from "@earendil-works/pi-roam/v1";
import { isPersonal } from "../about/server.ts";
import { openTo } from "../src/place.ts";
import { NEWS_WAIT_HOURS } from "./contract.ts";
import { DreamNotesStore } from "./notes.ts";
import { botsNow, type Call, dreamAt, type Row, rowNow, sessionsOf } from "./places.ts";
import { isFresh, newsOf } from "./read.ts";
import { DreamStore } from "./store.ts";

/** After the longest that a few lines wait for a run, this many more are given the time to go well. */
const RUNS_MORE = 2;
/** The longest that Bots waits with archiving a session. */
export const waitMs = (everyHours: number) => (NEWS_WAIT_HOURS + RUNS_MORE * everyHours) * 3_600_000;

let last: Promise<unknown> = Promise.resolve();
/**
 * One after the other: the last look before a model is asked, and each archiving with the look before it. So no session is
 * archived between the two, and an answer that is paid for isn't lost to Bots itself.
 */
export function inLine<A>(act: () => Promise<A>): Promise<A> {
	const turn = last.then(act, act);
	last = turn.catch(() => {});
	return turn;
}

/** The bots still to read something of `row`'s session, and whether to wait for them. */
async function readersOf(row: Row, ctx: Call): Promise<{ waits: boolean; readers: ThingId[] }> {
	const { session, touchedAt } = row;
	const store = await ctx.get(DreamStore, {});
	const readers: ThingId[] = [];
	let isRead = false;
	let everyHours = 0;
	for (const bot of await botsNow(ctx)) {
		const { thing, workspace } = bot;
		const { open = null, read = [] } = (await store.rows.of.page({ thing }, 1, ctx)).items[0] ?? {};
		const dream = await dreamAt(workspace, ctx);
		if (!dream.on && open === null) continue;
		if (!isFresh(read, row) || !(await openTo(workspace, session, ctx))) continue;
		if (!(await sessionsOf(bot, ctx)).some((one) => one.session === session) || (await isPersonal(session, ctx)))
			continue;
		if (await isAllRead(row, read, ctx)) continue;
		readers.push(thing);
		isRead ||= open !== null;
		everyHours = Math.max(everyHours, dream.everyHours);
	}
	if (readers.length === 0) return { waits: false, readers };
	const since = await (await ctx.get(DreamNotesStore, {})).hold({ session, touchedAt: touchedAt as never }, ctx);
	return { waits: isRead || Date.now() - since < waitMs(everyHours), readers };
}

/** One that can't be read now isn't read: it may be later. */
async function isAllRead(row: Row, read: Parameters<typeof newsOf>[1], ctx: Call): Promise<boolean> {
	try {
		return (await newsOf(row, read, 1, ctx, true)).bytes === 0;
	} catch {
		(ctx as Context).abortSignal?.throwIfAborted();
		return false;
	}
}

/** Whether Bots still waits with archiving `row`'s session. */
export const isAwaited = async (row: Row, ctx: Call): Promise<boolean> => (await readersOf(row, ctx)).waits;

/**
 * Has `archive` archive the session, unless Bots waits with it or it is used meanwhile: the wait for the turn and the look for
 * readers take time. `archive` answers whether it did.
 */
export const archiveOnceRead = (session: SessionId, archive: () => Promise<boolean>, ctx: Call): Promise<void> =>
	inLine(async () => {
		const row = await rowNow(session, ctx);
		if (row === undefined) return;
		const { waits, readers } = await readersOf(row, ctx);
		if (waits) return;
		const now = await rowNow(session, ctx);
		if (now?.touchedAt !== row.touchedAt || !(await archive())) return;
		const notes = await ctx.get(DreamNotesStore, {});
		await notes.letGo({ session }, ctx);
		if (readers.length > 0) await notes.unread({ things: readers }, ctx);
	});

/** The sessions Bots ever waited with and didn't archive, also where it no longer waits. */
export const everAwaited = async (ctx: Call): Promise<Set<SessionId>> =>
	new Set((await (await ctx.get(DreamNotesStore, {})).held({}, ctx)).map(({ session }) => session));
