// One dream: what was said in a bot's sessions since the last one, as much as the budget takes, put to a model once, and its
// answer applied to the memory under the run's id. Each step finds what the one before stored, so a run cut off anywhere
// goes on: the model is asked again only when its answer was not stored, and the memory takes a run's id only once.
import type { SessionId } from "@earendil-works/pi-roam/v1";
import type { ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import { isPersonal } from "../about/server.ts";
import { type Entry, PERSONAL } from "../contract.ts";
import { madeAt } from "../src/made.ts";
import { isVoid } from "../src/memory.ts";
import { openTo } from "../src/place.ts";
import { inForce, isEnded } from "../src/until.ts";
import { DreamWork, NEWS_TOKENS, NEWS_WAIT_HOURS } from "./contract.ts";
import { inLine } from "./hold.ts";
import { DreamNotesStore } from "./notes.ts";
import { type Bot, botsNow, type Call, dreamAt, heldBot, piOf, type Row, sessionsOf, settingsAt } from "./places.ts";
import { isFresh, newsOf, read } from "./read.ts";
import { dreamSessionOn, isOfferedAt, mayUse, modelOf } from "./session.ts";
import { type Bookmark, type DreamRow, DreamStore, type OpenRun } from "./store.ts";
import { bytesFor, bytesOf, editOf, inTurn, promptOf, SYSTEM, stillFits, type Told } from "./text.ts";

/** The most sessions one run reads; the others wait for the next. */
const SESSIONS_MAX = 8;
/** A run begun this often without an end is given up; the next one reads the same again. */
export const TRIES_MAX = 4;
const PAUSED = "the bot is paused";
const LEFT = "a session it read was made private, moved, archived or personal meanwhile, so";
const DROPPED = `${LEFT} its answer was dropped`;
const UNASKED =
	"a session it read was closed to the model, made private, moved, archived or personal meanwhile, so the model was not asked";
const FORGOTTEN = "a text was forgotten for good meanwhile, so its answer was dropped";

export async function isPaused(bot: Bot, ctx: Call): Promise<boolean> {
	return (await heldBot(bot, ctx)).paused.value || (await settingsAt(bot.workspace, ctx)).paused;
}

/** Starts a run for each bot whose Dream Mode is on, whose interval is over and whose sessions have news worth a run. */
export async function startDue(now: number, ctx: Call): Promise<void> {
	if (!(await dreamAt(await piOf(ctx), ctx)).on) return;
	const store = await ctx.get(DreamStore, {});
	for (const bot of await botsNow(ctx)) {
		const dream = await dreamAt(bot.workspace, ctx);
		if (!dream.on || (await isPaused(bot, ctx))) continue;
		const row = (await store.rows.of.page({ thing: bot.thing }, 1, ctx)).items[0];
		if (row !== undefined && !isDue(row, dream.everyHours, now)) continue;
		if (await hasNews(bot, row, now, ctx)) await store.start({ thing: bot.thing, by: { kind: "plugin" } }, ctx);
	}
}

/**
 * Whether there is enough new to ask a model, or some that has waited long enough; or nothing but what it may not read, which
 * the run says. What the model may not get is said once: it can stay so for ever, and would push all other runs out.
 */
async function hasNews(bot: Bot, kept: DreamRow | undefined, now: number, ctx: Call): Promise<boolean> {
	const bookmarks = kept?.read ?? [];
	let left = bytesFor(NEWS_TOKENS);
	let some = false;
	const { rows, later, personal, shut, asked } = await readable(bot, bookmarks, ctx);
	for (const row of [...rows, ...later]) {
		try {
			const { bytes, since } = await newsOf(row, bookmarks, left, ctx);
			if (bytes === 0) continue;
			some = true;
			left -= bytes;
			if (left <= 0 || now - since >= NEWS_WAIT_HOURS * 3_600_000) return true;
		} catch {
			ctx.abortSignal?.throwIfAborted();
			// The run tries again, and says so when it can't be read.
			return true;
		}
	}
	if (some) return false;
	if (shut === 0) return personal;
	// The picked model is gone: a failure like any other, until someone picks another.
	const pi = await piOf(ctx);
	if (asked !== null && !(await orNot(() => isOfferedAt(pi, asked, ctx), ctx))) return true;
	const { items } = await (await ctx.get(DreamNotesStore, {})).notes.of.page({ thing: bot.thing }, 1, ctx);
	const last = items[0]?.notes.find(({ id }) => id === kept?.runs[0]?.id);
	return (last?.shut ?? 0) < shut;
}

/** What `look` answers, false where it can't be told: what isn't known to be allowed isn't done, and holds up nothing else. */
async function orNot(look: () => Promise<boolean>, ctx: Call): Promise<boolean> {
	try {
		return await look();
	} catch {
		ctx.abortSignal?.throwIfAborted();
		return false;
	}
}

/**
 * The sessions with news that a run may read, the last active first, and `asked`, the model they would go to: the one picked
 * for the bot, else that of `lender`, in whose conversation the run is then. What was said where `asked` may not be used isn't
 * read; `shut` counts those sessions. `later`: those of them that lend their own model to another run.
 */
async function readable(bot: Bot, bookmarks: readonly Bookmark[], ctx: Call) {
	const open: Row[] = [];
	let personal = false;
	for (const row of await sessionsOf(bot, ctx)) {
		if (!isFresh(bookmarks, row) || !(await openTo(bot.workspace, row.session, ctx))) continue;
		if (await isPersonal(row.session, ctx)) personal = true;
		else open.push(row);
	}
	const { model } = await dreamAt(bot.workspace, ctx);
	const lenders = model === null ? (await Promise.all(open.map((row) => lentBy(row, ctx)))).flat() : [];
	const lent = await lenderOf(bot, lenders, bookmarks, ctx);
	const asked = model ?? lent?.own ?? null;
	const may = await Promise.all(
		open.map(async ({ session }) => asked !== null && (await orNot(() => mayUse(session, asked, ctx), ctx))),
	);
	const rows = open.filter((_row, at) => may[at]);
	const later = lenders.map(({ row }) => row).filter((row) => !rows.includes(row));
	let shut = 0;
	for (const row of open) {
		if (rows.includes(row)) continue;
		// Something was said in one that was never read. Of the others only a look tells, and where it can't there may be.
		const wasRead = bookmarks.some(({ session }) => session === row.session);
		if (wasRead && (await orNot(async () => (await newsOf(row, bookmarks, 1, ctx)).bytes === 0, ctx))) continue;
		// Without a lender nothing new was said in those that could lend.
		if (asked !== null || !later.includes(row)) shut++;
	}
	return { rows, later, personal, shut, asked, lender: lent?.row ?? null };
}

type Lent = { row: Row; own: ModelChoice };

/**
 * Which of `lenders` with news lends its model: the one that was read or lent its own longest ago, or was made before that. That
 * time changes only by a run it was in, so each gets its turn, also where no model may be used in all their places. A run that
 * failed counts for all that were in it: the others don't wait until each of them has tried the same model.
 */
async function lenderOf(bot: Bot, lenders: readonly Lent[], bookmarks: readonly Bookmark[], ctx: Call) {
	const store = await ctx.get(DreamStore, {});
	const { runs = [] } = (await store.rows.of.page({ thing: bot.thing }, 1, ctx)).items[0] ?? {};
	// A failed run's first session is the one that lent its model.
	const lentAt = ({ row: { session } }: Lent) => runs.find(({ sessions }) => sessions[0] === session)?.at ?? 0;
	const servedAt = (one: Lent) => {
		const { session } = one.row;
		const failed = runs.find(({ error, sessions }) => error !== "" && sessions.includes(session));
		const read = bookmarks.find((mark) => mark.session === session);
		return Math.max(madeAt(session) ?? 0, read?.at ?? 0, failed?.at ?? 0, lentAt(one));
	};
	let unreadable: Lent | undefined;
	for (const one of lenders.toSorted((a, b) => servedAt(a) - servedAt(b) || lentAt(a) - lentAt(b))) {
		try {
			if ((await newsOf(one.row, bookmarks, 1, ctx)).bytes > 0) return one;
		} catch {
			ctx.abortSignal?.throwIfAborted();
			unreadable ??= one;
		}
	}
	// The run says why it can't be read.
	return unreadable;
}

/** `row` with its own model, where its place still allows that one. */
async function lentBy(row: Row, ctx: Call): Promise<Lent[]> {
	const { session, summary } = row;
	const lent: Lent[] = [];
	await orNot(async () => {
		const own = await modelOf(session, summary!.main, ctx);
		if (own !== null && (await mayUse(session, own, ctx))) lent.push({ row, own });
		return true;
	}, ctx);
	return lent;
}

/** Whether all `sessions` are still the bot's, open to whoever sees its memory, and hold nothing known about a person. */
async function stillOpen(bot: Bot, sessions: readonly SessionId[], ctx: Call): Promise<boolean> {
	const its = new Set((await sessionsOf(bot, ctx)).map(({ session }) => session));
	for (const session of sessions) {
		if (!its.has(session) || !(await openTo(bot.workspace, session, ctx))) return false;
		if (await isPersonal(session, ctx)) return false;
	}
	return true;
}

/** The longest a dream waits for having failed. An interval that is longer by itself stays. */
const WAIT_MAX_HOURS = 12;
/** Ends that say nothing of whether the next one works: what people did meanwhile, or nothing it may read. */
const NO_FAULT: readonly string[] = [PAUSED, DROPPED, UNASKED, FORGOTTEN, PERSONAL];

/** The interval, twice as long for each failure since the last dream that went well. */
function waitHours(runs: DreamRow["runs"], everyHours: number): number {
	const told = runs.filter(({ error }) => !NO_FAULT.includes(error));
	const good = told.findIndex(({ error }) => error === "");
	const failed = good === -1 ? told.length : good;
	return Math.max(everyHours, Math.min(WAIT_MAX_HOURS, everyHours * 2 ** failed));
}

export const isDue = ({ open, runs }: Pick<DreamRow, "open" | "runs">, everyHours: number, now: number): boolean =>
	open === null && now - (runs[0]?.at ?? 0) >= waitHours(runs, everyHours) * 3_600_000;

const notOffered = (model: string) =>
	`the model Dream Mode is set to, ${model}, can't be used: it is gone, only a project has it, or its provider isn't signed in`;
const NO_MODEL = "no session with news has a model that it may use, and none is picked for Dream Mode";
const notAllowed = (model: string) => `the sessions here may not use ${model}, so nothing was sent to it`;

/** Takes `run` of `bot` to its end. Throws when it was cut off: it stays open, to be taken up again. */
export async function dream(bot: Bot, run: OpenRun, bookmarks: readonly Bookmark[], ctx: Call): Promise<void> {
	const store = await ctx.get(DreamStore, {});
	const { thing } = bot;
	const { id } = run;
	const held = await heldBot(bot, ctx);
	const finish = (error: string, sessions: SessionId[] = [], tokens = 0, seen: Bookmark[] = []) =>
		store.finish({ thing, id, sessions, tokens, error, read: seen }, ctx);
	const hasForgotten = async () => isVoid(await held.memoryChanges({}, ctx), id);
	let { answer, sessions } = run;
	if (answer === null) {
		if (await hasForgotten()) return void (await finish(FORGOTTEN));
		if (await isPaused(bot, ctx)) return void (await finish(PAUSED));
		const { rows, personal, shut, asked: choice, lender } = await readable(bot, bookmarks, ctx);
		// Those that Bots waits with get every other place, the longest idle first: more recent ones never keep them out.
		const awaited = await (await ctx.get(DreamNotesStore, {})).held({}, ctx);
		const isHeld = (row: Row) =>
			awaited.some(({ session, touchedAt }) => session === row.session && touchedAt === row.touchedAt);
		const waiting = rows.filter(isHeld).toReversed();
		const others = inTurn(
			rows.filter((row) => !isHeld(row)),
			waiting,
		).filter((row) => row !== lender);
		const fresh = [...(lender === null ? [] : [lender]), ...others].slice(0, SESSIONS_MAX);
		fresh.sort((a, b) => b.touchedAt - a.touchedAt);
		const why = async (model: ModelChoice) =>
			(lender !== null || (await isOfferedAt(await piOf(ctx), model, ctx)) ? notAllowed : notOffered)(model.model);
		const whole = bytesFor((await dreamAt(bot.workspace, ctx)).maxTokens);
		let budget = whole;
		const seen: Bookmark[] = [];
		let [later, cut] = [0, 0];
		const told: { row: Row; told: Told }[] = [];
		// It had its turn, also where the run fails at reading it: the next one is another's.
		if (lender !== null) await store.reading({ thing, id, sessions: [lender.session] }, ctx);
		// The longest idle first: it gets no more news, and Bots may be waiting to archive it.
		for (const [at, row] of fresh.toReversed().entries()) {
			const share = Math.floor(budget / (fresh.length - at));
			const part = await read(row, bookmarks, { share, left: budget, whole }, ctx);
			seen.push(...part.seen);
			if (part.told.more) later++;
			// Of one without room the next run finds the same again.
			if (part.told.cut && part.seen.length > 0) cut++;
			if (part.told.lines.length === 0) continue;
			budget -= part.told.lines.reduce((sum, line) => sum + bytesOf(line), 0);
			told.unshift({ row, told: part.told });
		}
		const notes = await ctx.get(DreamNotesStore, {});
		if (told.length === 0) {
			// Nothing but work without a word for longer than is looked at: the run stays, to say that more is left out.
			const passed = cut > 0 ? seen.map(({ session }) => session) : [];
			await notes.left({ thing, id, later, cut, shut }, ctx);
			let error = personal ? PERSONAL : "";
			if (shut > 0) error = choice === null ? NO_MODEL : await why(choice);
			return void (await finish(cut > 0 ? "" : error, passed, 0, seen));
		}
		const its = told.map(({ row }) => row.session);
		// The lender first, also where there was no room for it: by that the next runs know of its turn if this one fails (`lenderOf`).
		sessions = lender === null ? its : [lender.session, ...its.filter((session) => session !== lender.session)];
		// The run keeps to this one, also when another is picked while the model is at work.
		const model = choice!;
		// A bot's place may be closed to a provider that Pi has: what its memory holds doesn't go to it either.
		if (lender === null && !(await isOfferedAt(bot.workspace, model, ctx)))
			return void (await finish(await why(model), sessions));
		const on =
			lender === null
				? await dreamSessionOn(model, ctx)
				: { session: lender.session, conversation: lender.summary!.main };
		if (on === null) return void (await finish(notOffered(model.model), sessions));
		await store.reading({ thing, id, sessions }, ctx);
		const askedAt = Date.now();
		const entries = inForce(held.memory.value, askedAt);
		const sizeOf = (all: readonly Entry[]) => all.reduce((sum, { text }) => sum + text.length, 0);
		const work = await ctx.get(DreamWork, { session: on.session });
		// Before the last look, as a worker may take long to start: that look comes right before the sending.
		await work.ready({ setTo: lender === null ? model : null }, ctx);
		// Asked again, as what was read may be newer than the first look. Where that can't be told it throws, and nothing is sent.
		const isOpen = await inLine(async () => {
			if (!(await stillOpen(bot, sessions, ctx))) return false;
			for (const session of sessions) if (!(await mayUse(session, model, ctx))) return false;
			return lender !== null || isOfferedAt(bot.workspace, model, ctx);
		});
		if (!isOpen) return void (await finish(UNASKED, sessions));
		const said = await work.ask(
			{
				conversation: on.conversation,
				model,
				system: SYSTEM,
				prompt: promptOf(
					bot.name,
					entries,
					told.map((one) => one.told),
					askedAt,
					sizeOf(held.memory.value.entries) - sizeOf(entries),
				),
			},
			ctx,
		);
		if (said.error !== "") return void (await finish(said.error, sessions, said.tokens));
		try {
			answer = { edit: editOf(said.text, entries), tokens: said.tokens, read: seen };
		} catch (error) {
			return void (await finish((error as Error).message, sessions, said.tokens));
		}
		await notes.left({ thing, id, later, cut, shut }, ctx);
		// Not even stored then. What it read counts as read, or the next dream would learn the text from it again.
		if (await hasForgotten()) return void (await finish(FORGOTTEN, sessions, said.tokens, seen));
		await store.answered({ thing, id, answer }, ctx);
	}
	const { edit, tokens, read: seen } = answer;
	const applied = (await held.memoryChanges({}, ctx)).some((change) => change.id === id);
	if (!applied) {
		if (await hasForgotten()) return void (await finish(FORGOTTEN, sessions, tokens, seen));
		const isHeldUp = await isPaused(bot, ctx);
		if (isHeldUp || !(await stillOpen(bot, sessions, ctx))) {
			// The next run reads all of it again, so this one left nothing out.
			await (await ctx.get(DreamNotesStore, {})).left({ thing, id, later: 0, cut: 0, shut: 0 }, ctx);
			return void (await finish(isHeldUp ? PAUSED : DROPPED, sessions, tokens));
		}
		const { entries, zone } = held.memory.value;
		const fits = stillFits(edit, entries, (entry) => isEnded(entry, Date.now(), zone));
		await held.changeMemory({ ...fits, id }, ctx);
	}
	const wasRead = (session: SessionId) => seen.some((one) => one.session === session);
	await finish("", sessions.filter(wasRead), tokens, seen);
}
