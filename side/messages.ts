// What the side view of a session says.
import { botsPlugin } from "../plugin.ts";

const en = {
	title: "Bot",
	open: (name: string) => `Show ${name} beside the chat`,
	projectBot: "This project's bot",
	nobody: "No bot or coordinator belongs to this session.",
};

export const messages = botsPlugin.messages<typeof en, "side">({ en }, "side");
