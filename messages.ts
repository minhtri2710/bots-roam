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
	entryGone: "Someone removed this entry meanwhile. Nothing was saved.",
	entryChanged: "Someone changed this entry meanwhile. Nothing was saved. Look at it again.",
	memoryFull: (most: number) =>
		`Not saved: the memory would be larger than ${most.toLocaleString("en")} characters. Shorten or remove entries first.`,
	undoFull: (most: number) =>
		`Not undone: the memory would be larger than ${most.toLocaleString("en")} characters. Shorten or remove entries first, then undo this.`,
	changeGone: "This change is too old to undo.",
	changeUndone: "This change was already undone.",
	requestJob: "Open a job",
	requestProfile: "Change a bot's role or soul",
	requestCall: "Allow one call",
	requestAsk: "A coordinator asks you",
};

export const messages = botsPlugin.messages<typeof en>({ en });
