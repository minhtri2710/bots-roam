// Speech in and out, on the Mac this Pi runs on.
import {
	bool,
	bytes,
	EpochMs,
	method,
	nul,
	obj,
	oneOf,
	Server,
	SessionId,
	type Static,
	str,
	union,
} from "@earendil-works/pi-roam/v1";
import { LANGUAGES } from "../contract.ts";
import { botsPlugin } from "../plugin.ts";
import { RECORDING_BYTES } from "./wav.ts";

/**
 * `off`: the settings say so. `no-tools`: Apple's compiler isn't there. `no-model`: macOS has no speech model for the
 * language yet. `no-voice`: the voice isn't installed. `unsupported`: macOS knows no such language.
 */
export const VOICE_STATES = [
	"ready",
	"off",
	"not-macos",
	"old-macos",
	"no-tools",
	"no-model",
	"no-voice",
	"downloading",
	"unsupported",
	"failed",
] as const;
/** Whether Hex is on this Mac; `broken`: it is, but doesn't start. */
export const HEX_HERE = ["ready", "missing", "broken"] as const;
export const VoiceState = obj({
	language: oneOf(...LANGUAGES),
	listen: oneOf(...VOICE_STATES),
	speak: oneOf(...VOICE_STATES),
	/** What went wrong, in the machine's words. */
	detail: str(),
	/** The reader may get the model. */
	canDownload: bool(),
	/** Hex is asked first. */
	hex: bool(),
});
export type VoiceState = Static<typeof VoiceState>;

/**
 * For people only, each call about a session whose conversation they may read: the settings nearest to it hold, but for
 * Hex, a program on the machine, which is chosen for the whole Pi. No method sends, approves or answers anything: a
 * transcript is an answer to its caller.
 */
export const Voice = botsPlugin.remote("voice", {
	version: 3,
	params: {},
	hostAddress: () => Server(),
	admission: obj({}),
	/** Hex is chosen: a change asks an open page for another `check`. */
	state: { hex: bool() },
	methods: {
		check: method(obj({ session: SessionId }), VoiceState),
		/** `hexFailed`: Hex was asked and couldn't, so the text is macOS's. */
		transcribe: method(
			obj({ session: SessionId, audio: bytes({ max: RECORDING_BYTES }) }),
			obj({ text: str(), hexFailed: bool() }),
		),
		/** The newest finished answer after a time, spoken; null when there is none, or nothing in it to speak. */
		speak: method(obj({ session: SessionId, after: EpochMs }), union([bytes(), nul()])),
		/** Starts getting macOS's speech model for the language: for Admins of this Pi. `check` says how it goes. */
		download: method(obj({ session: SessionId })),
		/** Who turns speech into text, for the whole Pi. */
		hearing: method(obj({}), obj({ hex: bool(), here: oneOf(...HEX_HERE), mayChange: bool() })),
		/** For Admins of this Pi. */
		setHearing: method(obj({ hex: bool() })),
	},
});
