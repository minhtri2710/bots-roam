// Speech in and out, on the Mac this Pi runs on.
import { bytes, method, obj, oneOf, Server, type Static, str } from "@earendil-works/pi-roam/v1";
import { LANGUAGES } from "../contract.ts";
import { botsPlugin } from "../plugin.ts";

/** `off`: the settings say so. `no-model`: macOS has no speech model for the language yet. */
export const VOICE_STATES = ["ready", "off", "not-macos", "no-model", "downloading", "failed"] as const;
const Language = oneOf(...LANGUAGES);
export const VoiceState = obj({ listen: oneOf(...VOICE_STATES), speak: oneOf(...VOICE_STATES), detail: str() });
export type VoiceState = Static<typeof VoiceState>;

/** For people only. No method sends, approves or answers anything: a transcript is an answer to its caller. */
export const Voice = botsPlugin.remote("voice", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	admission: obj({}),
	methods: {
		check: method(obj({ language: Language }), VoiceState),
		transcribe: method(obj({ audio: bytes(), mime: str({ max: 100 }), language: Language }), obj({ text: str() })),
		say: method(obj({ text: str({ max: 20_000 }), language: Language }), obj({ audio: bytes(), mime: str() })),
		/** Gets macOS's speech model for the language: Admins only. */
		download: method(obj({ language: Language })),
	},
});
