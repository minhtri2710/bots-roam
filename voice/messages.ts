// Why Bots doesn't tell its voice settings, and that it does no speech.
import { botsPlugin } from "../plugin.ts";

const en = {
	adminOnly: "Only an Admin of this Pi can do this.",
	moved: "Bots does no speech any more: the plugin Voice does.",
};

export const messages = botsPlugin.messages<typeof en, "voice">({ en }, "voice");
