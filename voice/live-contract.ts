// Talking with a session in real time: what the page and this Mac's server say to each other while the mode is on.
import {
	arr,
	bool,
	bytes,
	int,
	method,
	nul,
	obj,
	oneOf,
	Server,
	SessionId,
	str,
	union,
} from "@earendil-works/pi-roam/v1";
import { botsPlugin } from "../plugin.ts";
import { SPOKEN_MAX } from "./text.ts";
import { RATE } from "./wav.ts";

/** The most sound of one call: two seconds, 16-bit mono. The page sends a tenth of a second at a time. */
export const HEAR_BYTES = RATE * 2 * 2;
/** Without a sound or a word from the page for this long, its helper ends: the page is gone or asleep. */
export const LOST_MS = 10_000;
/**
 * `taken`: the same person started the mode elsewhere. `lost`: nothing came from the page. `failed`: the helper ended.
 * `off`: listening was turned off, the language changed, or the person may not send there any more.
 */
export const LIVE_ENDS = ["taken", "lost", "failed", "off"] as const;

/**
 * For people only, one per page (`tab`) and session. A helper runs from `begin` until `end`, the page's last reference,
 * or an end of its own (`ended`). Nothing here sends, approves or answers anything, and no sound or word is stored.
 */
export const LiveVoice = botsPlugin.remote("live-voice", {
	version: 1,
	params: { session: SessionId, tab: str({ min: 1, max: 100 }) },
	hostAddress: () => Server(),
	admission: obj({}),
	/** `words`: what was heard since the last `close`, still changing; `turn` counts the closes before it. */
	state: {
		words: obj({ turn: int({ min: 0 }), text: str() }),
		ended: union([oneOf(...LIVE_ENDS), nul()]),
		/** The person talks live now, on this page or another of theirs: no page of theirs reads aloud into it. */
		talking: bool(),
	},
	methods: {
		/** Whether macOS can do it here in the language of the settings. */
		can: method(obj({}), bool()),
		/** `names`: words to expect, such as the names the reader sees. */
		begin: method(obj({ names: arr(str({ max: 100 }), { max: 200 }) })),
		hear: method(obj({ audio: bytes({ max: HEAR_BYTES }) })),
		/** Ends what was said until here: its last text, and which turn that was. */
		close: method(obj({}), obj({ turn: int({ min: 0 }), text: str() })),
		/** What Hex hears in the turn closed last; null when it isn't chosen or can't. */
		hex: method(obj({}), union([str(), nul()])),
		/** A sentence as sound (a WAV); null once `quiet` stopped it. */
		say: method(obj({ text: str({ min: 1, max: SPOKEN_MAX }) }), union([bytes(), nul()])),
		quiet: method(),
		end: method(),
	},
});
