// One dream: what was said in a bot's sessions since the last one, read within the budget, put to a model once, and its
// answer applied to the memory under the run's id. Each step finds what the one before stored, so a run cut off anywhere
// goes on: the model is asked again only when its answer was not stored, and the memory takes a run's id only once.
import type { EpochMs, SessionId } from "@earendil-works/pi-roam/v1";
import { withTicks } from "@earendil-works/pi-roam/v1";
import type { EntryRecord } from "@earendil-works/pi-roam/v1/server";
import { AgentConversation } from "@earendil-works/pi-roam/v1/sessions";
import { isPersonal } from "../about/server.ts";
import { type Entry, PERSONAL } from "../contract.ts";
import { isVoid } from "../src/memory.ts";
import { openTo } from "../src/place.ts";
import { inForce, isEnded } from "../src/until.ts";
import { DreamWork } from "./contract.ts";
import { type Bot, botsNow, type Call, dreamAt, heldBot, piOf, type Row, sessionsOf, settingsAt } from "./places.ts";
import { dreamSessionOn, isOfferedAt } from "./session.ts";
import { type Bookmark, type DreamRow, DreamStore, type OpenRun } from "./store.ts";
import { bytesFor, bytesOf, editOf, lineOf, promptOf, SYSTEM, stillFits, type Told } from "./text.ts";

/** The most sessions one run reads; the others wait for the next. */
const SESSIONS_MAX = 8;
const PAGE = 100;
const PAGES_MAX = 20;
/** A run begun this often without an end is given up; the next one reads the same again. */
export const TRIES_MAX = 4;
const PAUSED = "the bot is paused";
const LEFT = "a session it read was made private, moved, archived or personal meanwhile, so";
const DROPPED = `${LEFT} its answer was dropped`;
const UNASKED = `${LEFT} the model was not asked`;
const FORGOTTEN = "a text was forgotten for good meanwhile, so its answer was dropped";

const isFresh = (read: readonly Bookmark[], { session, touchedAt, summary }: Row) =>
	(summary?.answeredAt ?? 0) > 0 && touchedAt > (read.find((one) => one.session === session)?.at ?? 0);

export async function isPaused(bot: Bot, ctx: Call): Promise<boolean> {
	return (await heldBot(bot, ctx)).paused.value || (await settingsAt(bot.workspace, ctx)).paused;
}

/** Starts a run for each bot whose Dream Mode is on, whose interval is over and whose sessions went on since. */
export async function startDue(now: number, ctx: Call): Promise<void> {
	if (!(await dreamAt(await piOf(ctx), ctx)).on) return;
	const store = await ctx.get(DreamStore, {});
	for (const bot of await botsNow(ctx)) {
		const dream = await dreamAt(bot.workspace, ctx);
		if (!dream.on || (await isPaused(bot, ctx))) continue;
		const row = (await store.rows.of.page({ thing: bot.thing }, 1, ctx)).items[0];
		if (row !== undefined && !isDue(row, dream.everyHours, now)) continue;
		for (const one of await sessionsOf(bot, ctx)) {
			if (!isFresh(row?.read ?? [], one) || !(await openTo(bot.workspace, one.session, ctx))) continue;
			await store.start({ thing: bot.thing, by: { kind: "plugin" } }, ctx);
			break;
		}
	}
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

/** What was said in `row`'s session after entry `after`, the newest that fits `budget` bytes, and the last entry seen. */
async function read(row: Row, after: number, budget: number, ctx: Call): Promise<{ told: Told; last: number }> {
	const told: Told = { name: row.name, lines: [], cut: false };
	let last = after;
	const conversation = row.summary!.main;
	const held = withTicks(await ctx.get(AgentConversation, { session: row.session, conversation }), "read");
	if (held === undefined) throw new Error("a session can't be read");
	let left = budget;
	let maxEntry: number | undefined;
	for (let page = 0; ; page++) {
		const bounds = { minEntry: after + 1, ...(maxEntry === undefined ? {} : { maxEntry }) };
		const { items, more } = await held.entries({ ...bounds, order: "descending", limit: PAGE } as never, ctx);
		const entries = (items as EntryRecord[]).toSorted((a, b) => b.id - a.id);
		for (const entry of entries) {
			last = Math.max(last, entry.id);
			const line = lineOf(entry);
			if (line === undefined) continue;
			left -= bytesOf(line);
			if (left < 0) return { told: { ...told, cut: true }, last };
			told.lines.unshift(line);
		}
		const first = entries.at(-1)?.id;
		if (!more || first === undefined || first <= after + 1) return { told, last };
		if (page + 1 >= PAGES_MAX) return { told: { ...told, cut: true }, last };
		maxEntry = first - 1;
	}
}

const notOffered = (model: string) =>
	`the model Dream Mode is set to, ${model}, can't be used: it is gone, only a project has it, or its provider isn't signed in`;
const notAllowed = (model: string) =>
	`the sessions here may not use ${model}, the model Dream Mode is set to, so nothing was sent to it`;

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
		const fresh: Row[] = [];
		let personal = false;
		for (const row of await sessionsOf(bot, ctx)) {
			if (fresh.length === SESSIONS_MAX) break;
			if (!isFresh(bookmarks, row) || !(await openTo(bot.workspace, row.session, ctx))) continue;
			if (await isPersonal(row.session, ctx)) personal = true;
			else fresh.push(row);
		}
		let budget = bytesFor((await dreamAt(bot.workspace, ctx)).maxTokens);
		const seen: Bookmark[] = [];
		const told: { row: Row; told: Told }[] = [];
		for (const [at, row] of fresh.entries()) {
			const after = bookmarks.find(({ session }) => session === row.session)?.entry ?? 0;
			const part = await read(row, after, Math.floor(budget / (fresh.length - at)), ctx);
			seen.push({ session: row.session, entry: part.last, at: row.touchedAt as EpochMs });
			if (part.told.lines.length === 0) continue;
			budget -= part.told.lines.reduce((sum, line) => sum + bytesOf(line), 0);
			told.push({ row, told: part.told });
		}
		const [first] = told;
		if (first === undefined) return void (await finish(personal ? PERSONAL : "", [], 0, seen));
		sessions = told.map(({ row }) => row.session);
		// The run keeps to this one, also when another is picked while the model is at work.
		const { model } = await dreamAt(bot.workspace, ctx);
		// A bot's place may be closed to a provider that Pi has: what was said there doesn't go to it either.
		if (model !== null && !(await isOfferedAt(bot.workspace, model, ctx))) {
			const why = (await isOfferedAt(await piOf(ctx), model, ctx)) ? notAllowed : notOffered;
			return void (await finish(why(model.model), sessions));
		}
		const on =
			model === null
				? { session: first.row.session, conversation: first.row.summary!.main }
				: await dreamSessionOn(model, ctx);
		if (on === null) return void (await finish(notOffered(model!.model), sessions));
		await store.reading({ thing, id, sessions }, ctx);
		const asked = Date.now();
		const entries = inForce(held.memory.value, asked);
		const sizeOf = (all: readonly Entry[]) => all.reduce((sum, { text }) => sum + text.length, 0);
		const work = await ctx.get(DreamWork, { session: on.session });
		// Asked again, as what was read may be newer than the first look. Where that can't be told it throws, and nothing is sent.
		if (!(await stillOpen(bot, sessions, ctx))) return void (await finish(UNASKED, sessions));
		const said = await work.ask(
			{
				conversation: on.conversation,
				model,
				system: SYSTEM,
				prompt: promptOf(
					bot.name,
					entries,
					told.map((one) => one.told),
					asked,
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
		// Not even stored then. What it read counts as read, or the next dream would learn the text from it again.
		if (await hasForgotten()) return void (await finish(FORGOTTEN, sessions, said.tokens, seen));
		await store.answered({ thing, id, answer }, ctx);
	}
	const { edit, tokens, read: seen } = answer;
	const applied = (await held.memoryChanges({}, ctx)).some((change) => change.id === id);
	if (!applied) {
		if (await hasForgotten()) return void (await finish(FORGOTTEN, sessions, tokens, seen));
		if (await isPaused(bot, ctx)) return void (await finish(PAUSED, sessions, tokens));
		if (!(await stillOpen(bot, sessions, ctx))) return void (await finish(DROPPED, sessions, tokens));
		const { entries, zone } = held.memory.value;
		const fits = stillFits(edit, entries, (entry) => isEnded(entry, Date.now(), zone));
		await held.changeMemory({ ...fits, id }, ctx);
	}
	await finish("", sessions, tokens, seen);
}
