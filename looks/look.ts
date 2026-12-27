// The looks of every coordinator, one step: each project looked at when it is due, and what changed gathered into one
// message. What is stored first and what after is chosen so that a server that stops anywhere neither loses a change nor
// tells one twice.
import { type EpochMs, reportError, type SessionId, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { SessionControl } from "@earendil-works/pi-roam/v1/sessions";
import { summaryFrom } from "../brief/store.ts";
import { type BotId, BotProjects, type CoordinatorId, type Settings } from "../contract.ts";
import { isPaused } from "../dream/dream.ts";
import { type Bot, botsNow, type Call, rowsOf, sessionsOf, settingsAt } from "../dream/places.ts";
import { botOf, holds, isSeen } from "../jobs/follow.ts";
import { allOf } from "../jobs/store.ts";
import { spentAt } from "./spent.ts";
import { LookStore, NO_ROUND, type Wake } from "./store.ts";
import { AUTHOR, newsText } from "./text.ts";
import { LookWork } from "./work.ts";

export const DAY_MS = 24 * 3_600_000;
/** How many projects are looked at at once. */
const AT_ONCE = 4;
const PAGE = 100;

/** Whether the server's clock is in the quiet hours. */
export function isQuiet(now: number, { quietFrom, quietTo }: Settings["looks"]): boolean {
	const hour = new Date(now).getHours();
	return quietFrom <= quietTo ? hour >= quietFrom && hour < quietTo : hour >= quietFrom || hour < quietTo;
}

/** The session that is woken: of those that took the coordinator on, the one last active. */
export async function listenerOf(bot: Bot, ctx: Call): Promise<SessionId | undefined> {
	const coordinator = bot.thing as unknown as CoordinatorId;
	for (const { session } of await sessionsOf(bot, ctx))
		if (await holds({ coordinator, asker: session }, ctx)) return session;
	return undefined;
}

type Projects = { project: WorkspaceId; name: string }[];
/** The projects below the coordinator's place that nothing Private hides from it. */
async function projectsOf(coordinator: CoordinatorId, home: WorkspaceId, ctx: Call): Promise<Projects> {
	const projects: Projects = [];
	for (const { row, name } of await rowsOf(BotProjects.name, home, ctx)) {
		const project = row as WorkspaceId;
		if (await isSeen({ coordinator, project, session: null }, ctx)) projects.push({ project, name });
	}
	return projects;
}

/** Whether neither the project's own settings nor its bot's pause keeps it from being looked at. */
export async function isOn(project: WorkspaceId, ctx: Call): Promise<boolean> {
	const { looks, paused } = await settingsAt(project, ctx);
	if (!looks.on || paused) return false;
	const bot = await botOf(project, ctx);
	return bot === undefined || !(await isPaused(botAt(bot, project), ctx));
}
const botAt = (bot: BotId, workspace: WorkspaceId) =>
	({ thing: bot, coordinator: false, workspace, name: "" }) as unknown as Bot;

/** Every coordinator's looks and wakes that are due at `now`. */
export async function look(now: number, ctx: Call): Promise<void> {
	const began = Date.now();
	const clock = () => now + Date.now() - began;
	for (const bot of await botsNow(ctx)) {
		if (!bot.coordinator) continue;
		try {
			await lookFor(bot, now as EpochMs, clock, ctx);
		} catch (error) {
			ctx.abortSignal?.throwIfAborted();
			reportError("bots: looking at a coordinator's projects", error, ctx);
		}
	}
}

/** `clock`: the time while it goes on, for a look may take minutes. */
async function lookFor(bot: Bot, now: EpochMs, clock: () => number, ctx: Call): Promise<void> {
	const coordinator = bot.thing as unknown as CoordinatorId;
	const store = await ctx.get(LookStore, {});
	let round = (await store.rounds.of.page({ coordinator }, 1, ctx)).items[0] ?? NO_ROUND;
	const put = async (next: typeof round) => {
		if (JSON.stringify(next) !== JSON.stringify(round)) await store.round({ coordinator, round: next }, ctx);
		round = next;
	};
	const standing = async () => {
		const { looks } = await settingsAt(bot.workspace, ctx);
		return { looks, session: looks.on && !(await isPaused(bot, ctx)) ? await listenerOf(bot, ctx) : undefined };
	};
	let { looks, session } = await standing();
	if (session === undefined) return put({ ...round, next: null });
	// A clock that was set back: wait for it.
	if (now < round.at) return;
	const everyMs = looks.everyMinutes * 60_000;
	const rowsNow = () => allOf((options) => store.looks.of.page({ coordinator }, PAGE, ctx, options));
	if (now >= round.at + everyMs) {
		const projects = await projectsOf(coordinator, bot.workspace, ctx);
		await store.keep({ coordinator, projects: projects.map(({ project }) => project) }, ctx);
		const rows = await rowsNow();
		const left = projects.filter(({ project }) => (rows.find((row) => row.project === project)?.due ?? 0) <= now);
		const worker = async () => {
			for (let one = left.shift(); one !== undefined; one = left.shift()) {
				if (!(await isOn(one.project, ctx))) continue;
				const { seen, broken } = await (await ctx.get(LookWork, {})).look({ project: one.project }, ctx);
				await store.saw({ coordinator, ...one, at: now, seen, broken, everyMs }, ctx);
			}
		};
		await Promise.all(Array.from({ length: AT_ONCE }, worker));
		await put({ ...round, at: now, summary: round.summary || now });
		// People may have changed them meanwhile.
		({ looks, session } = await standing());
		if (session === undefined) return put({ ...round, next: null });
	}
	await put({ ...round, next: (round.at + looks.everyMinutes * 60_000) as EpochMs });
	if (isQuiet(clock(), looks)) return;

	const wakes = await allOf((options) => store.wakes.of.page({ coordinator }, PAGE, ctx, options));
	// One that a server stopped before it was known to be sent.
	for (const wake of wakes) if (!wake.told && (await tell(wake, session, ctx))) return;
	if ((await spentAt(coordinator, now, ctx)) >= looks.wakesPerDay) return;
	// A brief takes the place of the daily summary.
	const all = now >= Math.max(round.summary, await summaryFrom(coordinator, ctx)) + DAY_MS;
	if (all) await put({ ...round, summary: now });
	const projects: WorkspaceId[] = [];
	for (const { project, muted, held } of await rowsNow())
		if (!muted && held.some(({ worth }) => all || worth) && (await isOn(project, ctx))) projects.push(project);
	if (projects.length === 0) return;
	const wake = await store.wake({ coordinator, at: now, session, projects, all }, ctx);
	if (wake !== null) await tell(wake, session, ctx);
}

/**
 * Sends a wake to its session, or to `other` if that one no longer has the coordinator, without what was muted or made
 * Private since it was put together. By its id it arrives once: so it waits whole, answering false, while one of its
 * projects is paused or off.
 */
async function tell({ coordinator, rev, news, session: first }: Wake, other: SessionId, ctx: Call): Promise<boolean> {
	const store = await ctx.get(LookStore, {});
	const rows = await allOf((options) => store.looks.of.page({ coordinator }, PAGE, ctx, options));
	const open: Wake["news"] = [];
	for (const one of news) {
		const { project } = one;
		if (rows.some((row) => row.project === project && row.muted)) continue;
		if (!(await isSeen({ coordinator, project, session: null }, ctx))) continue;
		if (!(await isOn(project, ctx))) return false;
		open.push(one);
	}
	if (open.length > 0) {
		const session = (await holds({ coordinator, asker: first }, ctx)) ? first : other;
		const requestId = `look:${coordinator}:${rev}`;
		const message = { text: newsText(open), author: AUTHOR, requestId, whenBusy: "followUp" } as const;
		await (await ctx.get(SessionControl, { session })).send(message, ctx);
	}
	await store.told({ coordinator, rev }, ctx);
	return true;
}
