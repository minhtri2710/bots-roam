// What the side view of a session says.
import type { CatalogShape } from "@earendil-works/pi-roam/v1";
import { botsPlugin } from "../plugin.ts";

const en = {
	title: "Bot",
	open: (name: string) => `Show ${name} beside the chat`,
	projectBot: "This project's bot",
	nobody: "No bot or coordinator belongs to this session.",
};

const vi: CatalogShape<typeof en> = {
	title: "Bot",
	open: (name) => `Hiện ${name} bên cạnh khung chat`,
	projectBot: "Bot của dự án này",
	nobody: "Phiên này không có bot hay điều phối viên nào.",
};

export const messages = botsPlugin.messages<typeof en, "side">({ en, vi }, "side");
