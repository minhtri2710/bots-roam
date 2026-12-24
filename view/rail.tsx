// The ways in from the coding app's rail: a button in its head, and an item in the menus of projects and sessions.
import { Button } from "@earendil-works/elanor-react";
import type { WorkspaceId } from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { SmartToyIcon, useLinks, useMessages } from "@earendil-works/pi-roam/v1/web";
import type { RailAction, RailRow } from "@earendil-works/pi-roam/v1/web/coding";
import { BotsApp } from "../contract.ts";
import { botsPlugin } from "../plugin.ts";
import { messages } from "./messages.ts";

export function BotsButton({ root }: { readonly root: WorkspaceId }) {
	const { t } = useMessages(messages);
	const links = useLinks();
	return (
		<Button
			hierarchy="tertiary"
			iconStart={<SmartToyIcon />}
			onClick={() => links.open({ kind: "workspace", workspace: root }, { kind: "app", app: BotsApp })}
		>
			{t("bots")}
		</Button>
	);
}

const present = (row: RailRow, kind: string) =>
	row.kind === "workspace" && row.workspaceKind === kind && row.presence.kind === "present";

export const RAIL_ACTIONS: readonly RailAction[] = [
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
		id: botsPlugin.id("set-role"),
		title: messages.message("specialThread"),
		order: 71,
		icon: SmartToyIcon,
		appliesTo: (row) => present(row, SessionWorkspace.name),
		run: async ({ workspace }, _ctx, links) =>
			links.open({ kind: "workspace", workspace }, { kind: "app", app: BotsApp, piece: ["~role"] }),
	},
];
