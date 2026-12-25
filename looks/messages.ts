// What the looks' request and rows say on the page.
import { botsPlugin } from "../plugin.ts";

const en = {};

export const messages = botsPlugin.messages<typeof en, "looks">({ en }, "looks");
