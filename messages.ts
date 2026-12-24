import { botsPlugin } from "./plugin.ts";

const en = {
	bot: "Bot",
	coordinator: "Coordinator",
	settings: "Bots",
	tickRead: "Read",
	tickWork: "Remember",
	tickFollow: "Follow its jobs",
	tickEdit: "Edit",
	tickEditSettings: "Change the settings",
	requestJob: "Open a job",
	requestProfile: "Change a bot's role or soul",
};

export const messages = botsPlugin.messages<typeof en>({ en });
