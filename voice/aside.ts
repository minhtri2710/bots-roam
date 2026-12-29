// Whether the plugin Voice does speech on this page, so that Bots doesn't: the page's own table, known from its first draw.
import { botsPlugin } from "../plugin.ts";

/**
 * What Voice tells: `asking` until it knows, `yes` once it has taken over from Bots. Its facet tells `asking` as it loads
 * and an object of it the rest; one that can't know has to tell `no`. While Voice is off or not there, nobody tells.
 */
export type Elsewhere = "asking" | "yes" | "no";
export const VoiceElsewhere = botsPlugin.registry<Elsewhere, Elsewhere>("voice-elsewhere", { version: 1 });

/** A plugin's facet comes before its objects in the table. */
export const elsewhere = (table: readonly { readonly value: Elsewhere }[]): Elsewhere => table.at(-1)?.value ?? "no";
