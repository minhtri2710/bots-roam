// What the voice part says on the page.
import { botsPlugin } from "../plugin.ts";

/** Why macOS can't turn speech into text, also where Hex was to do it. */
const macos = {
	"old-macos": "macOS can't turn speech into text here: it needs macOS 26 or later on the machine Pi runs on.",
	"no-tools":
		"macOS can't turn speech into text here yet: the Mac Pi runs on needs Apple's Command Line Tools, once (run xcode-select --install there).",
	"no-model": "macOS has no speech model for this language yet.",
	unsupported: "macOS on the machine Pi runs on can't transcribe this language.",
};

const en = {
	...macos,
	voice: "Voice",
	talk: "Talk",
	talkHint: "Hold to talk, or tap to start and tap again to stop.",
	stopTalking: "Stop and write it down",
	starting: "Waiting for the microphone…",
	recording: (seconds: number) => `Recording, ${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`,
	discard: "Discard",
	writing: "Writing it down…",
	written: "Written into the message box. Nothing is sent until you press Send.",
	nothingHeard: "No words were heard.",
	noMicrophone: "The browser didn't let this page use a microphone. Allow it in the browser's settings for this page.",
	speaking: "Speaking the answer",
	stopSpeaking: "Stop",
	play: "Play the answer",
	privacy:
		"The recording goes to the Mac Pi runs on, is turned into text there and is then deleted. The text you send goes to the coordinator's model provider.",
	privacyHex:
		"The recording goes to the Mac Pi runs on, is turned into text there by Hex, or by macOS if Hex can't, and is then deleted. The text you send goes to the coordinator's model provider.",
	hexFailed: "Hex couldn't do it this time, so macOS turned it into text.",
	hearing: "Speech to text by",
	hearingLine:
		"For this whole Pi. Hex is a program on the Mac Pi runs on: the recording stays on that Mac with either. When Hex is missing, slow or fails, macOS does it and the page says so.",
	macos: "macOS",
	hex: "Hex",
	hexMissing: "Hex isn't in the Applications folder of the Mac Pi runs on, so macOS does it.",
	hexBroken: "Hex is on the Mac Pi runs on but doesn't start, so macOS does it.",
	/** `why`: the state macOS is in. */
	neither: (why: string) =>
		`Hex couldn't do it this time, and neither could macOS. ${macos[why as keyof typeof macos] ?? ""}`.trim(),
	adminOnly: "Only an Admin of this Pi can change this.",
	insecure:
		"There is no microphone at this address: browsers allow it only over https, or on the machine Pi runs on itself.",
	"not-macos": "There is no voice here: it needs macOS on the machine Pi runs on.",
	"no-voice": "Answers aren't spoken: this voice isn't installed on the Mac Pi runs on.",
	downloading: "macOS is getting the speech model. This can take some minutes.",
	failed: "Voice doesn't work on the machine Pi runs on.",
	download: "Download",
	downloadLine: "macOS gets the model from Apple and keeps it for the whole Mac.",
	askAdmin: "An Admin of this Pi can download it here.",
	voiceOff: "Voice is off in the settings.",
	busy: "Too much is being transcribed or spoken right now. Try again in a moment.",
	badRecording: "This isn't a recording from this page, or it is too long.",
	notWritten: "The recording couldn't be turned into text.",
	notSpoken: "The answer couldn't be spoken.",
};

export const messages = botsPlugin.messages<typeof en, "voice">({ en }, "voice");
