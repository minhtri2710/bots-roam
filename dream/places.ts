// What dreams and the archiving read as the server: the bots, their sessions, and the settings that hold for a place.
import {
	type Ctx,
	idOf,
	PI_WORKSPACE,
	type PiRoamPrincipal,
	SelectionList,
	type SessionId,
	sessionOf,
	type ThingId,
	ThingsList,
	until,
	Workspace,
	type WorkspaceId,
	withAbortSignal,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { Things } from "@earendil-works/pi-roam/v1/server";
import { AgentKind, type SessionSummary, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	type BotId,
	BotKind,
	BotSessions,
	type CoordinatorId,
	CoordinatorKind,
	FIRST_SETTINGS,
	type Settings,
	SettingsKind,
} from "../contract.ts";
import { botsPlugin } from "../plugin.ts";
import { DreamStore } from "./store.ts";

export type Call = Ctx<PiRoamPrincipal>;

/** Every bot and coordinator, for this plugin's server. */
export const AllBots = botsPlugin.selection("all-bots", {
	kinds: [BotKind, CoordinatorKind],
	depth: "below",
	sort: [{ by: "name", dir: "asc" }],
});

/** Every settings thing: read alone, they say whether there is anything to do. */
export const AllSettings = botsPlugin.selection("all-settings", {
	kinds: [SettingsKind],
	depth: "below",
	sort: [{ by: "name", dir: "asc" }],
});

/** Those in sessions too. */
export const SettingsAnywhere = botsPlugin.selection("settings-anywhere", {
	kinds: [SettingsKind],
	depth: "everything",
	sort: [{ by: "name", dir: "asc" }],
});

/** Every session that isn't archived. */
export const AllSessions = botsPlugin.selection("all-sessions", {
	kinds: [SessionWorkspace],
	depth: "below",
	sort: [{ by: "madeAt", dir: "asc" }],
});

export type Bot = { thing: ThingId; coordinator: boolean; workspace: WorkspaceId; name: string };
export type Row = {
	session: SessionId;
	parent: WorkspaceId;
	name: string;
	touchedAt: number;
	attention: string;
	summary: SessionSummary | null;
};

const PAGE_MS = 10_000;

/** All rows of a Selection. Each round has more rows than the one before, or fails: a list that stays as it is ends it. */
export async function rowsOf(selection: string, workspace: WorkspaceId, ctx: Call) {
	const held = await ctx.get(SelectionList, { screen: botsPlugin.id("dreams"), selection, workspace });
	// Keeps the pages asked for: without a watch the list starts again at its first. Its own value stays the one it began
	// with, as it is never started, so each round reads the list anew.
	const open = await held.list.watch(ctx);
	try {
		let now = open.value;
		while (now.moreAfter) {
			const had = now.rows.length;
			const limit = AbortSignal.any([
				AbortSignal.timeout(PAGE_MS),
				...(ctx.abortSignal === undefined ? [] : [ctx.abortSignal]),
			]);
			await held.more(ctx);
			now = await until(
				held.list,
				({ rows, moreAfter }) => rows.length > had || !moreAfter,
				withAbortSignal(limit, ctx),
			);
		}
		return [...now.rows];
	} finally {
		await open.stop();
	}
}

/** Whether `isOn` holds for the settings of any place. */
export async function anywhere(isOn: (settings: Settings) => boolean, ctx: Call): Promise<boolean> {
	for (const { row, parent } of await rowsOf(AllSettings.name, PI_WORKSPACE, ctx)) {
		const held = await ctx.get(SettingsKind.contract, { workspace: parent, thing: row as never });
		const settings = withTicks(held, "read")?.settings.value;
		if (settings !== undefined && isOn(settings)) return true;
	}
	return false;
}

export async function botsNow(ctx: Call): Promise<Bot[]> {
	return (await rowsOf(AllBots.name, PI_WORKSPACE, ctx)).map(({ row, kind, name, parent }) => ({
		thing: row as ThingId,
		coordinator: kind === CoordinatorKind.name,
		workspace: parent,
		name,
	}));
}

export async function heldBot({ thing, coordinator, workspace }: Bot, ctx: Call) {
	const edit = coordinator
		? withTicks(
				await ctx.get(CoordinatorKind.contract, { workspace, thing: thing as unknown as CoordinatorId }),
				"edit",
			)
		: withTicks(await ctx.get(BotKind.contract, { workspace, thing: thing as unknown as BotId }), "edit");
	if (edit === undefined) throw new Error("the bot can't be changed");
	return edit;
}

/** A session as it is now; undefined for one that is archived or gone. */
export async function rowNow(session: SessionId, ctx: Call): Promise<Row | undefined> {
	try {
		const held = await ctx.get(Workspace, { workspace: session as unknown as WorkspaceId });
		if (held.activity === undefined) return undefined;
		const activity = await held.activity.watch(ctx);
		const { touchedAt, attention, summary } = activity.value;
		await activity.stop();
		const { name, parent } = held.info.value;
		return parent === null
			? undefined
			: { session, parent, name, touchedAt, attention, summary: summary as SessionSummary | null };
	} catch {
		ctx.abortSignal?.throwIfAborted();
		return undefined;
	}
}

/** The bot's sessions that aren't archived, the last active first. Never the Dream session, wherever a person moved it. */
export async function sessionsOf(bot: Bot, ctx: Call): Promise<Row[]> {
	const dreams = await (await ctx.get(DreamStore, {})).dreamSession({}, ctx);
	return (await itsSessions(bot, ctx)).filter(({ session }) => session !== dreams);
}

async function itsSessions(bot: Bot, ctx: Call): Promise<Row[]> {
	if (!bot.coordinator)
		return (await rowsOf(BotSessions.name, bot.workspace, ctx)).map(({ row, summary, ...rest }) => ({
			...rest,
			session: sessionOf(row as WorkspaceId),
			summary: summary as SessionSummary | null,
		}));
	const held = await ctx.get(CoordinatorKind.contract, {
		workspace: bot.workspace,
		thing: bot.thing as unknown as CoordinatorId,
	});
	const rows: Row[] = [];
	for (const session of withTicks(held, "read")?.sessions.value ?? []) {
		const row = await rowNow(session, ctx);
		if (row !== undefined) rows.push(row);
	}
	return rows.sort((a, b) => b.touchedAt - a.touchedAt);
}

/** The settings thing that holds at `workspace`; undefined: none, or it is disabled there. */
export async function settingsThingAt(workspace: WorkspaceId, ctx: Call) {
	const { list } = await ctx.get(ThingsList, { workspace, kind: SettingsKind.name, from: "" });
	const rows = await list.watch(ctx);
	const row = rows.value.rows.findLast(({ hidden }) => !hidden);
	await rows.stop();
	return row && idOf(SettingsKind, row);
}

export async function settingsAt(workspace: WorkspaceId, ctx: Call): Promise<Settings> {
	const thing = await settingsThingAt(workspace, ctx);
	if (thing === undefined) return FIRST_SETTINGS;
	const held = withTicks(await ctx.get(SettingsKind.contract, { workspace, thing }), "read");
	return held?.settings.value ?? FIRST_SETTINGS;
}

/** Pi itself, by its own id: only pages and Selections take `PI_WORKSPACE`. */
export const piOf = async (ctx: Call): Promise<WorkspaceId> => (await ctx.get(Things, {})).pi({}, ctx);

/**
 * Dream Mode at `workspace`: how often, how much and with which model is set in Pi alone, for every bot. A place's own
 * settings only switch it off there; what else older versions kept in them counts no more.
 */
export async function dreamAt(workspace: WorkspaceId, ctx: Call): Promise<Settings["dream"]> {
	const { dream } = await settingsAt(await piOf(ctx), ctx);
	return { ...dream, on: dream.on && (await settingsAt(workspace, ctx)).dream.on };
}

export async function agentOf(session: SessionId, ctx: Call) {
	const { list } = await ctx.get(ThingsList, { workspace: session, kind: AgentKind.name, from: "" });
	const rows = await list.watch(ctx);
	const thing = rows.value.rows.map((row) => idOf(AgentKind, row)).find((id) => id !== undefined);
	await rows.stop();
	return thing === undefined ? null : ctx.get(AgentKind.contract, { workspace: session, thing });
}

/** Where `session`'s main conversation works; null: nowhere. */
export const locationOf = async (session: SessionId, ctx: Call) =>
	(await agentOf(session, ctx))?.location.value ?? null;
