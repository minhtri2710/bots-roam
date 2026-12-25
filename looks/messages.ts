// What the looks' request says on the page.
import { botsPlugin } from "../plugin.ts";

const en = {
	why: "Why",
	matter: "About",
	answer: "Your answer",
	send: "Send",
	dismiss: "Dismiss",
	dismissLine: "Dismissed, it comes back only if the matter changes.",
};

export const messages = botsPlugin.messages<typeof en, "looks">({ en }, "looks");
