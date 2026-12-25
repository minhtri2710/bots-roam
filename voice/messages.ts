// What the voice part says on the page.
import { botsPlugin } from "../plugin.ts";

const en = {};

export const messages = botsPlugin.messages<typeof en, "voice">({ en }, "voice");
