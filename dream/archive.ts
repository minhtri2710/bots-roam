// The archiving of idle sessions. Never the newest of a bot, one with a role, one at work, one waiting for a person, or
// one with a program running in a terminal; nothing is deleted, and a person's Restore stands until the session went on.
import { type EpochMs, type SessionId, Workspace, type WorkspaceId, withTicks } from "@earendil-works/pi-roam/v1";
import { type BotId, BotKind, type Settings } from "../contract.ts";
import { DreamWork } from "./contract.ts";
import { isPaused } from "./dream.ts";
import { anywhere, type Bot, botsNow, type Call, type Row, rowNow, sessionsOf, settingsAt } from "./places.ts";
import { SessionPrograms } from "./programs.ts";
import { DreamStore } from "./store.ts";

const isStill = ({ attention, summary }: Row) =>
	attention === "none" && summary !== null && summary.run !== "busy" && summary.busy === 0;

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
	const spared = new Set<SessionId>();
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
		if (asked.get(session) === touchedAt || (await store.archivedAt({ session }, ctx)) >= touchedAt) continue;
		running ??= await programs.running({}, ctx);
		if (running === null) return;
		if (running.includes(session)) continue;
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
		if (running.includes(session)) continue;
		await store.archiving({ session, touchedAt: touchedAt as EpochMs }, ctx);
		await above.archiveWorkspace({ workspace: session as unknown as WorkspaceId, archived: true }, ctx);
	}
}
