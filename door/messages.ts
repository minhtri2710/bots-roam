// What the door says on the page.
import { botsPlugin } from "../plugin.ts";

const en = {};

export const messages = botsPlugin.messages<typeof en, "door">({ en }, "door");
