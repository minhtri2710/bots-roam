import { botsPlugin } from "./plugin.ts";

const en = {
	bot: "Bot",
	coordinator: "Coordinator",
	settings: "Bots",
	tickRead: "Read",
	tickWork: "Remember",
	tickEdit: "Edit",
	tickEditSettings: "Change the settings",
};

export const messages = botsPlugin.messages<typeof en>({ en });
