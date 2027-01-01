// The ways in from the menus of projects and sessions in the coding app's rail.
import { CodingApp, Project } from "@earendil-works/pi-roam/v1/coding";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { FolderIcon, ForumIcon, SmartToyIcon } from "@earendil-works/pi-roam/v1/web";
import type { RailAction, RailRow } from "@earendil-works/pi-roam/v1/web/coding";
import { BotsApp } from "../contract.ts";
import { botsPlugin } from "../plugin.ts";
import { groupOfBots } from "../rail/menu.ts";
import { messages as railMessages } from "../rail/messages.ts";
import { SIDE_PIECE } from "../side/side.tsx";
import { messages } from "./messages.ts";

const present = (row: RailRow, kind: string) =>
	row.kind === "workspace" && row.workspaceKind === kind && row.presence.kind === "present";

const hasBot = (row: RailRow) => present(row, Project.name) && groupOfBots()?.has(row.workspace) === true;

export const RAIL_ACTIONS: readonly RailAction[] = [
	{
		id: botsPlugin.id("open-chat"),
		title: railMessages.message("chat"),
		order: 70,
		icon: ForumIcon,
		appliesTo: hasBot,
		run: async ({ workspace }, _ctx, links) => {
			const lead = await groupOfBots()?.chat(workspace);
			if (lead !== undefined) links.open({ kind: "workspace", workspace: lead.workspace }, lead.to);
		},
	},
	{
		id: botsPlugin.id("open-bot"),
		title: messages.message("bot"),
		order: 71,
		icon: SmartToyIcon,
		appliesTo: (row) => present(row, Project.name),
		run: async ({ workspace }, _ctx, links) =>
			links.open({ kind: "workspace", workspace }, { kind: "app", app: BotsApp }),
	},
	{
		id: botsPlugin.id("arrange-bot"),
		title: railMessages.message("arrange"),
		order: 72,
		icon: FolderIcon,
		appliesTo: hasBot,
		// Once the menu is gone: on a phone it is a sheet, and one that closes takes those above it along.
		run: async ({ workspace }) => void setTimeout(() => groupOfBots()?.arrange(workspace)),
	},
	{
		id: botsPlugin.id("set-role"),
		title: messages.message("specialThread"),
		order: 71,
		icon: SmartToyIcon,
		appliesTo: (row) => present(row, SessionWorkspace.name),
		run: async ({ workspace }, _ctx, links) =>
			links.open({ kind: "workspace", workspace }, { kind: "app", app: CodingApp, piece: SIDE_PIECE }),
	},
];
