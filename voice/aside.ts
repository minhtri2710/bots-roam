// How Bots meets the plugin Voice: it learns whether Voice does speech on this page, so that Bots doesn't, by the page's own
// table, known from its first draw; and it tells its voice settings, for Voice to begin with the same.
import { arr, bool, method, obj, oneOf, Server, str, WorkspaceId } from "@earendil-works/pi-roam/v1";
import { LANGUAGES } from "../contract.ts";
import { botsPlugin } from "../plugin.ts";

/**
 * What Voice tells: `asking` until it knows, `yes` once it has taken over from Bots. Its facet tells `asking` as it loads
 * and an object of it the rest; one that can't know has to tell `no`. While Voice is off or not there, nobody tells.
 */
export type Elsewhere = "asking" | "yes" | "no";
export const VoiceElsewhere = botsPlugin.registry<Elsewhere, Elsewhere>("voice-elsewhere", { version: 1 });

/** A plugin's facet comes before its objects in the table. */
export const elsewhere = (table: readonly { readonly value: Elsewhere }[]): Elsewhere => table.at(-1)?.value ?? "no";

const PlaceVoice = obj({
	workspace: WorkspaceId,
	name: str(),
	voice: obj({ listen: bool(), speak: bool(), language: oneOf(...LANGUAGES) }),
});
/** For Admins of this Pi. Changes nothing here. */
export const VoiceSettings = botsPlugin.remote("voice-settings", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	admission: obj({}),
	state: {},
	methods: {
		/** Each place where other settings begin than hold above it, from Pi down; where Bots' are disabled, voice is off. */
		places: method(obj({}), obj({ places: arr(PlaceVoice) })),
	},
});
