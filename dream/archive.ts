// The archiving of idle sessions. Never the newest of a bot, one with a role, one at work, one waiting for a person, or
// one with a program running in a terminal, one whose last run was stopped, one with an open job, or one Dream Mode is still to
// read; nothing is deleted. A restored session
// counts as used from then on: Pi Roam keeps no such time, so this follows the sessions that come back.
import {
	type EpochMs,
	epochNow,
	PI_WORKSPACE,
	SelectionList,
	type SessionId,
	sessionOf,
	until,
	Workspace,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { type BotId, BotKind, type Settings } from "../contract.ts";
import { sessionsAtWork } from "../jobs/store.ts";
import { botsPlugin } from "../plugin.ts";
import { DreamWork } from "./contract.ts";
import { isPaused } from "./dream.ts";
import { archiveOnceRead, isAwaited } from "./hold.ts";
import {
	AllSessions,
	anywhere,
	type Bot,
	botsNow,
	type Call,
	type Row,
	rowNow,
	sessionsOf,
	settingsAt,
} from "./places.ts";
import { SessionPrograms } from "./programs.ts";
import { DreamStore } from "./store.ts";

const isStill = ({ attention, summary }: Row) =>
	attention === "none" &&
	summary !== null &&
	summary.run !== "busy" &&
	summary.run !== "stopped" &&
	summary.busy === 0;

/** Stores when a session came back, until `ctx` ends. `known`: the sessions there at the last look, if there was one. */
export async function followRestored(known: { sessions?: ReadonlySet<string> }, ctx: Call): Promise<void> {
	const store = await ctx.get(DreamStore, {});
	const screen = botsPlugin.id("restored");
	const held = await ctx.get(SelectionList, { screen, selection: AllSessions.name, workspace: PI_WORKSPACE });
	const open = await held.list.watch(ctx);
	try {
		for (let now = open.value; ; now = await until(held.list, (next) => next !== now, ctx)) {
			if (now.moreAfter) {
				await held.more(ctx);
				continue;
			}
			const before = known.sessions;
			known.sessions = new Set(now.rows.map(({ row }) => row));
			if (before === undefined) continue;
			const at = epochNow();
			// One just made comes too: it was used right now.
			for (const { row, touchedAt } of now.rows)
				if (!before.has(row) && at - touchedAt > 1_000)
					await store.restored({ session: sessionOf(row as WorkspaceId), at }, ctx);
		}
	} finally {
		await open.stop();
	}
}

async function rolesOf({ thing, coordinator, workspace }: Bot, ctx: Call): Promise<SessionId[]> {
	if (coordinator) return [];
	const held = withTicks(await ctx.get(BotKind.contract, { workspace, thing: thing as unknown as BotId }), "read");
	if (held === undefined) throw new Error("the bot's roles can't be read");
	return held.roles.value.map(({ session }) => session);
}

/** Archives what is idle at `now`. `asked`: sessions that were found waiting, by their last activity then. */
export async function archiveIdle(now: number, asked: Map<SessionId, number>, ctx: Call): Promise<void> {
	if (!(await anywhere(({ archive }) => archive.on, ctx))) return;
	const store = await ctx.get(DreamStore, {});
	const programs = await ctx.get(SessionPrograms, {});
	const bots = await botsNow(ctx);
	const spared = await sessionsAtWork(ctx);
	const rows = new Map<SessionId, { row: Row; bots: Bot[] }>();
	for (const bot of bots) {
		const sessions = await sessionsOf(bot, ctx);
		const paused = await isPaused(bot, ctx);
		for (const session of await rolesOf(bot, ctx)) spared.add(session);
		if (sessions[0] !== undefined) spared.add(sessions[0].session);
		for (const row of sessions) {
			if (paused) spared.add(row.session);
			const known = rows.get(row.session);
			if (known === undefined) rows.set(row.session, { row, bots: [bot] });
			else known.bots.push(bot);
		}
	}
	const settings = new Map<WorkspaceId, Settings>();
	let running: SessionId[] | null = null;
	for (const { row, bots: its } of rows.values()) {
		const { session, parent, touchedAt } = row;
		if (!settings.has(parent)) settings.set(parent, await settingsAt(parent, ctx));
		const { on, idleHours } = settings.get(parent)!.archive;
		if (!on || spared.has(session) || !isStill(row) || now - touchedAt < idleHours * 3_600_000) continue;
		if (asked.get(session) === touchedAt) continue;
		const restoredAt = await store.restoredAt({ session }, ctx);
		if (now - restoredAt < idleHours * 3_600_000) continue;
		if (restoredAt === 0 && (await store.archivedAt({ session }, ctx)) >= touchedAt) {
			// Restored before this plugin kept the time of it.
			await store.restored({ session, at: epochNow() }, ctx);
			continue;
		}
		running ??= await programs.running({}, ctx);
		if (running === null) return;
		if (running.includes(session)) continue;
		if (await isAwaited(row, ctx)) continue;
		// Only its own worker knows whether it waits for a person: no answer, no archiving.
		if (!(await (await ctx.get(DreamWork, { session })).idle({}, ctx).catch(() => false))) {
			ctx.abortSignal?.throwIfAborted();
			asked.set(session, touchedAt);
			continue;
		}
		const again = await rowNow(session, ctx);
		if (again === undefined || again.touchedAt !== touchedAt || !isStill(again)) continue;
		let role = false;
		for (const bot of its) role ||= (await rolesOf(bot, ctx)).includes(session);
		if (role) continue;
		const above = withTicks(await ctx.get(Workspace, { workspace: parent }), "move");
		if (above === undefined) continue;
		// Again: the look above may be from before other sessions were archived.
		running = await programs.running({}, ctx);
		if (running === null) return;
		if (running.includes(session) || (await sessionsAtWork(ctx)).has(session)) continue;
		const archive = async (last: Row) => {
			if (last.touchedAt !== touchedAt || !isStill(last)) return false;
			await store.archiving({ session, touchedAt: touchedAt as EpochMs }, ctx);
			await above.archiveWorkspace({ workspace: session as unknown as WorkspaceId, archived: true }, ctx);
			return true;
		};
		await archiveOnceRead(session, archive, ctx);
	}
}
