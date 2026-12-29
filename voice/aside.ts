// How Bots meets the plugin Voice, which does speech. Voice stays silent beside a Bots that lacks either of these, also once it
// has taken over: the page's own table, where Voice says so, and Bots' voice settings, for Voice to begin with the same.
import { arr, bool, method, obj, oneOf, Server, str, WorkspaceId } from "@earendil-works/pi-roam/v1";
import { LANGUAGES } from "../contract.ts";
import { botsPlugin } from "../plugin.ts";

/** What Voice tells: `yes` once it has taken over from Bots, and only then does it speech. */
export type Elsewhere = "yes" | "no";
export const VoiceElsewhere = botsPlugin.registry<Elsewhere, Elsewhere>("voice-elsewhere", { version: 1 });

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
