// The voice part on a page of a real browser with a real server. Recording, decoding and playing are the browser's own; the
// microphone is a stand-in with a tone, and so are the answers of `Voice`, which would run this machine's speech programs
// (./speech.test.ts and ./server.test.ts prove those).
import assert from "node:assert/strict";
import { it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	type EpochMs,
	invalid,
	memberNames,
	type SessionId,
	until,
	Workspace,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { MyPreferences } from "@earendil-works/pi-roam/v1/preferences";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	type ComponentPage,
	type ComponentPageOptions,
	componentPage,
} from "@earendil-works/pi-roam/v1/testing/component";
import { usePageSlot } from "@earendil-works/pi-roam/v1/web";
import { SessionFrame } from "@earendil-works/pi-roam/v1/web/coding";
import type { ComposerButtonProps } from "@earendil-works/pi-roam/v1/web/transcript";
import { waitFor } from "@testing-library/dom";
import { useEffect } from "react";
import { SettingsKind } from "../../contract.ts";
import { Picked } from "../../door/contract.ts";
import { ComposerVoice } from "../../side/side.tsx";
import { newCoordinator, newSession, setHex, setSettings } from "../../test/world.node.ts";
import { ofBots } from "../../view/stray.tsx";
import { Voice, type VoiceState } from "../contract.ts";
import { HearingRow } from "../hearing.tsx";
import { LiveVoice } from "../live-contract.ts";
import { messages } from "../messages.ts";
import { Told, VoicePart, type VoiceProps } from "../voice.tsx";
import { isWav, RATE, RECORDING_SECONDS, wavOf } from "../wav.ts";

const READY: VoiceState = { language: "vi", listen: "ready", speak: "off", detail: "", canDownload: false, hex: false };
const ANSWER = wavOf(new Float32Array(RATE * 60));

type Called = { method: string; args: Record<string, unknown> };
let calls: Called[];
let texts: string[];
let tracks: { stopped: number; opened: number };
/** Every track the browser gave: one that is live is a microphone that is on. */
let given: MediaStreamTrack[];
/** While set, the browser asks: each request waits here for its answer. */
let asks: { allow: () => void; refuse: () => void }[] | undefined;
/** Seconds of sound the microphone given last has made: by the sound itself, not by the page's clock. */
let soundOf: () => number;
let played: string[];
/** What the server says, and whether the browser gives a microphone: a case may change them before it draws again. */
let now: VoiceState;
/** While set, what the next look at the machine answers, however late. */
let looks: Promise<VoiceState> | undefined;
let transcript: string | Error | Promise<string>;
let sound: Uint8Array | Promise<Uint8Array>;
let allowed: boolean;
let hexFailed: boolean;
/** Who turns speech into text, and who may change it. */
let hearing: { hex: boolean; here: "ready" | "missing" | "broken"; mayChange: boolean };

const put = (target: object, name: string, value: unknown) =>
	Object.defineProperty(target, name, { value, configurable: true, writable: true });

function browser({ playable }: { playable: boolean }) {
	[given, asks, soundOf] = [[], undefined, () => 0];
	put(navigator.mediaDevices, "getUserMedia", async () => {
		if (asks !== undefined) {
			const { promise, resolve, reject } = Promise.withResolvers<void>();
			asks.push({ allow: resolve, refuse: () => reject(new DOMException("Denied", "NotAllowedError")) });
			await promise;
		}
		if (!allowed) throw new DOMException("Permission denied", "NotAllowedError");
		tracks.opened++;
		const sound = new AudioContext();
		const heard = sound.createMediaStreamDestination();
		const tone = sound.createOscillator();
		tone.connect(heard);
		tone.start();
		// Under load it may start late: until it runs, a recording has nothing in it.
		await sound.resume();
		const from = sound.currentTime;
		soundOf = () => sound.currentTime - from;
		const { stream } = heard;
		given.push(...stream.getTracks());
		for (const track of stream.getTracks()) {
			const stop = track.stop.bind(track);
			track.stop = () => {
				tracks.stopped++;
				stop();
			};
		}
		return stream;
	});
	const { play, pause } = HTMLMediaElement.prototype;
	put(HTMLMediaElement.prototype, "play", async function (this: HTMLMediaElement) {
		if (!playable) throw new DOMException("The user didn't interact first", "NotAllowedError");
		await play.call(this);
		played.push("play");
	});
	put(HTMLMediaElement.prototype, "pause", function (this: HTMLMediaElement) {
		played.push("pause");
		pause.call(this);
	});
	const revoke = URL.revokeObjectURL.bind(URL);
	put(URL, "revokeObjectURL", (url: string) => {
		played.push("released");
		revoke(url);
	});
}

/** `Voice` as the server holds it, its methods answered here. */
function answered({ host }: ComponentPage) {
	const logged =
		<A,>(method: string, answer: () => A) =>
		async (args: Called["args"]) => {
			calls.push({ method, args });
			return answer();
		};
	const methods: Readonly<Record<PropertyKey, unknown>> = {
		check: logged("check", () => {
			const late = looks;
			looks = undefined;
			return late ?? now;
		}),
		transcribe: logged("transcribe", async () => {
			if (transcript instanceof Error) throw transcript;
			return { text: await transcript, hexFailed };
		}),
		hearing: logged("hearing", () => hearing),
		setHearing: async (args: Called["args"]) => {
			calls.push({ method: "setHearing", args });
			hearing = { ...hearing, hex: args.hex as boolean };
			return null;
		},
		speak: logged("speak", () => sound),
		download: logged("download", () => {
			now = { ...now, listen: "downloading" };
			return null;
		}),
	};
	const hold = host.hold.bind(host) as (...args: unknown[]) => object;
	Object.assign(host, {
		hold: (Type: { name: string }, ...more: unknown[]) => {
			const reference = hold(Type, ...more);
			// This Mac can't talk live here: the button records (./live.test.tsx has the other).
			const own =
				Type.name === Voice.name ? methods : Type.name === LiveVoice.name ? { can: async () => false } : undefined;
			return own === undefined
				? reference
				: new Proxy(reference, {
						get: (target, name) => (own as typeof methods)[name] ?? Reflect.get(target, name, target),
					});
		},
	});
}

/** The reader was told before who hears them. */
function Tell({ hears }: { readonly hears: string }) {
	const [, setTold] = usePageSlot(Told);
	useEffect(() => setTold(hears), [hears, setTold]);
	return null;
}

/** At the end of its row, as the message box has it: what it says grows away from the button. */
const InBox = (props: VoiceProps) => (
	<div style={{ display: "flex", justifyContent: "flex-end" }}>
		<VoicePart {...props} />
	</div>
);

type Opened = ComponentPage & { session: SessionId; draw: (state?: Partial<VoiceState>) => Promise<void> };

async function opened(
	state: Partial<VoiceState>,
	{ playable = true, ...options }: ComponentPageOptions & { playable?: boolean } = {},
): Promise<Opened> {
	[texts, played, tracks] = [[], [], { stopped: 0, opened: 0 }];
	[transcript, sound, allowed, hexFailed] = ["Chào Goat", ANSWER, true, false];
	const page = await componentPage(options);
	const session = await newSession(page.team, "Goat");
	answered(page);
	browser({ playable });
	const draw = async (state: Partial<VoiceState> = {}) => {
		now = { ...READY, ...state };
		calls = [];
		page.render(<Tell hears={now.hex ? "hex" : "macos"} />);
		await page.loaded();
		page.render(<InBox onText={(text) => texts.push(text)} session={session} />);
		await waitFor(() => assert.ok(calls.some(({ method }) => method === "check")));
		await page.loaded();
	};
	const on = { ...page, session, draw };
	await answers(on, 100);
	await draw(state);
	return on;
}
/** The session's last answer is of `answeredAt`, and the page knows. */
async function answers(on: Pick<Opened, "things" | "host" | "session" | "loaded">, answeredAt: number, run = "idle") {
	const row = on.session as unknown as WorkspaceId;
	const summary = { run, busy: 0, answeredAt: answeredAt as EpochMs, main: "1" };
	await on.things.setFacts({ row, kind: SessionWorkspace.name, attention: "none", summary });
	const { activity } = await on.host.get(Workspace, { workspace: row }, context);
	const isIt = (now: { summary?: unknown } | undefined) => {
		const told = now?.summary as typeof summary | null | undefined;
		return told?.answeredAt === answeredAt && told.run === run;
	};
	await until(activity as never, isIt as never, context);
	await on.loaded();
}
const made = (method: string) => calls.filter((call) => call.method === method);
const talk = (on: ComponentPage) => on.screen.findByRole("button", { name: "Talk" });
/** Once there is something in the recording: Chromium can't decode one that has just begun. */
const recorded = async (on: ComponentPage) => {
	// Any second from the first on: a busy page can skip one.
	await on.screen.findByText(/^Recording, (?!0:00)/);
	await waitFor(() => assert.ok(soundOf() >= 1, `${soundOf()} s of sound`));
};
/** A short press, however slow this machine is: a long one is a hold. */
const tap = async (on: ComponentPage) => {
	await on.user.mouse.move(await talk(on));
	// Together: a click waits for the page between the two.
	await Promise.all([on.user.mouse.down(), on.user.mouse.up()]);
};
const details = () => document.querySelector("[data-voice-details]");
const closeDetails = async (on: ComponentPage) => {
	await on.user.keyboard("{Escape}");
	await waitFor(() => assert.equal(details(), null));
};
/** The button's details say `what`. */
const tells = async (on: ComponentPage, what: RegExp) => {
	(await talk(on)).dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
	await waitFor(() => assert.match(details()?.textContent ?? "", what));
	await closeDetails(on);
};
/** Beside the button it says `line`, and with a press on that all of it. */
const says = async (on: ComponentPage, line: string, what: RegExp) => {
	await on.user.click(await on.screen.findByRole("button", { name: line }));
	await waitFor(() => assert.match(details()?.textContent ?? "", what));
	await closeDetails(on);
};
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const live = () => given.filter(({ readyState }) => readyState === "live").length;
/** All `count` streams were given, and none is on. */
const allOff = (count: number) =>
	waitFor(() => assert.deepEqual({ opened: tracks.opened, live: live() }, { opened: count, live: 0 }));
const phase = () => document.querySelector<HTMLElement>("[data-talk]")?.dataset.talk;
const inPhase = (name: string) => waitFor(() => assert.equal(phase(), name));
/** What the browser tells of a finger; only it can cancel one. */
const finger = (type: "pointerdown" | "pointerup" | "pointercancel") => {
	Element.prototype.setPointerCapture = () => {};
	const button = document.querySelector("[data-talk]")!;
	button.dispatchEvent(new PointerEvent(type, { bubbles: true, button: 0, pointerId: 7, pointerType: "touch" }));
};
const stop = async (on: ComponentPage) => {
	await recorded(on);
	return on.screen.findByRole("button", { name: "Stop and write it down" });
};

it("puts what was said into the message box and does nothing else with it", async () => {
	const on = await opened({});
	await talk(on);
	await tells(on, /is then deleted.*model provider/);
	await tap(on);
	await on.user.click(await stop(on));
	await waitFor(() => assert.deepEqual(texts, ["Chào Goat"]));
	await says(on, "Written, not sent", /Nothing is sent until you press Send/);
	const [{ args }] = made("transcribe") as [Called];
	assert.equal(args.session, on.session);
	assert.equal(isWav(args.audio as Uint8Array), true);
	assert.deepEqual([...new Set(calls.map(({ method }) => method))], ["check", "transcribe"]);
	assert.deepEqual(tracks, { opened: 1, stopped: 1 });
	// The contract itself has nothing that could send, approve or answer.
	assert.deepEqual([...memberNames(Voice).methods].sort(), [
		...["check", "download", "hearing", "setHearing", "speak", "transcribe"],
	]);
});

it("neither records nor ends a recording by the second click of a double click on what lay over the button", async () => {
	const on = await opened({});
	const box = (await talk(on)).getBoundingClientRect();
	const over = document.createElement("button");
	over.style.cssText = `position: fixed; left: ${box.left}px; top: ${box.top}px; width: ${box.width}px; height: ${box.height}px`;
	over.addEventListener("click", () => over.remove());
	const Voices = ofBots(InBox);
	on.render(<Voices onText={(text) => texts.push(text)} session={on.session} />);
	await talk(on);
	await on.loaded();
	// Together: apart, a busy page kept the button down for over 400 ms, which is a hold.
	const press = () => Promise.all([on.user.mouse.down(), on.user.mouse.up()]);
	const twice = async () => {
		document.body.append(over);
		await on.user.mouse.move(over);
		await press();
		await sleep(100);
		assert.ok(document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2)?.closest("[data-talk]"));
		await press();
		await sleep(700);
	};
	await twice();
	assert.deepEqual([tracks.opened, phase()], [0, "idle"]);
	await press();
	await inPhase("recording");
	assert.equal(tracks.opened, 1, "a press of its own");
	await recorded(on);
	await twice();
	assert.deepEqual([phase(), texts], ["recording", []], "it goes on");
	await on.user.click(await stop(on));
	await waitFor(() => assert.deepEqual(texts, ["Chào Goat"]));
});

it("says where the recording goes before the first one, and records nothing when that is closed", async () => {
	const on = await opened({});
	on.render(<Tell hears="" />);
	await on.loaded();
	on.render(<InBox onText={(text) => texts.push(text)} session={on.session} />);
	const asked = async () => {
		await on.user.click(await talk(on));
		await waitFor(() => assert.match(details()?.textContent ?? "", /goes to the Mac Pi runs on.*model provider/));
	};
	await asked();
	await closeDetails(on);
	await asked();
	await on.user.mouse.move(document.body);
	await on.user.mouse.down();
	await on.user.mouse.up();
	await waitFor(() => assert.equal(details(), null));
	await on.loaded();
	assert.deepEqual([tracks.opened, phase()], [0, "idle"]);
	await asked();
	await on.user.click(await on.screen.findByRole("button", { name: "Start talking" }));
	await on.user.click(await stop(on));
	await waitFor(() => assert.deepEqual(texts, ["Chào Goat"]));
	await tap(on);
	await on.user.click(await stop(on));
	await waitFor(() => assert.equal(texts.length, 2));
});

it("tells where a recording goes at any time, by mouse and by keyboard, and records nothing for that", async () => {
	const on = await opened({ speak: "no-voice" as never });
	const shows = () => waitFor(() => assert.match(details()?.textContent ?? "", /is then deleted.*model provider/));
	await on.user.click(await talk(on), "right");
	await shows();
	await closeDetails(on);
	(await talk(on)).focus();
	await on.user.keyboard("{ArrowUp}");
	await shows();
	await closeDetails(on);
	assert.deepEqual([tracks.opened, phase()], [0, "idle"]);
});

it("logs why a recording couldn't be read, by the error's name and message alone", async () => {
	const on = await opened({});
	const { error } = console;
	const { decodeAudioData } = OfflineAudioContext.prototype;
	const logged: unknown[][] = [];
	console.error = (...words: unknown[]) => void logged.push(words);
	put(OfflineAudioContext.prototype, "decodeAudioData", async () => {
		throw new DOMException("Unable to decode audio data", "EncodingError");
	});
	try {
		await tap(on);
		await on.user.click(await stop(on));
		await says(on, "Couldn't be written down", /The recording couldn't be turned into text\./);
	} finally {
		console.error = error;
		put(OfflineAudioContext.prototype, "decodeAudioData", decodeAudioData);
	}
	assert.deepEqual(logged, [["bots: reading the recording: EncodingError: Unable to decode audio data"]]);
	assert.deepEqual([texts, made("transcribe")], [[], []]);
});

it("says that Hex hears, and when macOS had to do it instead", async () => {
	const on = await opened({ hex: true });
	const instead = () => on.screen.queryByText("Written by macOS, not Hex");
	await tells(on, /there by Hex, or by macOS if Hex can't, and is then deleted.*model provider/);
	await tap(on);
	await on.user.click(await stop(on));
	await on.screen.findByText("Written, not sent");
	assert.equal(instead(), null);
	hexFailed = true;
	await tap(on);
	await waitFor(() => assert.equal(phase(), "recording"));
	await on.user.click(await stop(on));
	await says(on, "Written by macOS, not Hex", /so macOS turned it into text/);
	assert.deepEqual(texts, ["Chào Goat", "Chào Goat"]);
	await tap(on);
	await recorded(on);
	assert.equal(instead(), null, "the next recording is not that one");
	await on.draw({ hex: false });
	assert.equal(on.screen.queryByText(/Hex/), null);
});

it("tells who hears, and whether the microphone works, once Hex is turned on or off elsewhere", async () => {
	const on = await opened({ listen: "no-model" });
	assert.equal(phase(), "off");
	now = { ...READY, hex: true };
	await setHex(true);
	await waitFor(() => assert.equal(phase(), "idle"), { timeout: 15_000 });
	// Another program hears them now: told again before anything is recorded.
	await on.user.click(await talk(on));
	await on.user.click(await on.screen.findByRole("button", { name: "Start talking" }));
	await on.user.click(await stop(on));
	await inPhase("idle");
	await tells(on, /there by Hex, or by macOS if Hex can't/);
	now = { ...READY, listen: "no-model" };
	await setHex(false);
	await waitFor(() => assert.equal(phase(), "off"), { timeout: 15_000 });
	assert.equal(on.screen.queryByText(/by Hex/), null);
});

it("doesn't say of a refused microphone that Hex failed before", async () => {
	const on = await opened({ hex: true });
	hexFailed = true;
	await tap(on);
	await on.user.click(await stop(on));
	await on.screen.findByText("Written by macOS, not Hex");
	allowed = false;
	await tap(on);
	await on.user.click(await on.screen.findByRole("button", { name: "Microphone not allowed" }));
	await waitFor(() => assert.match(details()?.textContent ?? "", /didn't let this page use a microphone/));
	assert.doesNotMatch(details()!.textContent!, /so macOS turned it into text/);
});

it("says that neither Hex nor macOS could, and what macOS needs", async () => {
	const on = await opened({ hex: true });
	const said = async (macos: string, what: RegExp) => {
		await on.draw({ hex: true });
		transcript = invalid("args", "bots: neither", { message: messages.message("neither", macos) });
		await tap(on);
		await on.user.click(await stop(on));
		await says(on, "That didn't work", what);
	};
	await said("old-macos", /Hex couldn't do it this time, and neither could macOS\. .*needs macOS 26/);
	await said("failed", /Hex couldn't do it this time, and neither could macOS\.(?!.*needs)/);
	assert.deepEqual(texts, []);
});

it("lets an Admin of this Pi choose Hex in the settings, and others only see it", async () => {
	const on = await opened({});
	const drawn = async (next: typeof hearing) => {
		hearing = next;
		on.render(null);
		await on.loaded();
		on.render(<HearingRow />);
		await on.screen.findByText("Speech to text by");
	};
	await drawn({ hex: false, here: "ready", mayChange: false });
	await on.screen.findByText(/stays on that Mac with either.*Only an Admin/);
	await on.screen.findByText(/^Talk: .*is turned into text there and is then deleted/);
	await on.screen.findByText(/^Talk live: .*It isn't kept/);
	assert.equal(on.screen.queryByRole("combobox") ?? on.screen.queryByRole("button"), null);
	await drawn({ hex: false, here: "missing", mayChange: true });
	assert.equal(on.screen.queryByText(/isn't in the Applications/), null);
	await on.user.click(on.screen.queryByRole("combobox") ?? (await on.screen.findByRole("button")));
	await on.user.click(await on.screen.findByRole("menuitemradio", { name: "Hex" }));
	await waitFor(() =>
		assert.deepEqual(
			made("setHearing").map(({ args }) => args),
			[{ hex: true }],
		),
	);
	await on.screen.findByText(/isn't in the Applications/);
	await drawn({ hex: true, here: "broken", mayChange: true });
	await on.screen.findByText(/is on the Mac Pi runs on but doesn't start/);
	assert.equal(on.screen.queryByText(/isn't in the Applications/), null);
	await on.screen.findByText(/^Talk live: .*It isn't kept/);
	await drawn({ hex: true, here: "ready", mayChange: true });
	await on.screen.findByText(/^Talk: .*by Hex, or by macOS if Hex can't/);
	await on.screen.findByText(/^Talk live: .*so does Hex/);
	assert.equal(on.screen.queryByText(/so macOS does it\.$/), null);
});

/** The details of the microphone, open. */
const aboutIt = async (on: ComponentPage) => {
	await on.user.click(await talk(on), "right");
	await waitFor(() => assert.notEqual(details(), null));
	await on.loaded();
};
const language = (on: ComponentPage, name: string) => on.screen.findByRole("button", { name });
const languages = (on: ComponentPage) =>
	on.calls.log.filter(({ method }) => method === "set").flatMap(({ args }) => args as unknown[]);

it("changes the spoken language beside the microphone, and says for whom", async () => {
	const on = await opened({}, { as: "owner" });
	await setSettings({ voice: { listen: true, language: "vi" } });
	await on.loaded();
	await aboutIt(on);
	await on.screen.findByText("For everyone in Global. A change ends talking live.");
	assert.equal((await language(on, "Vietnamese")).ariaPressed, "true");
	await on.user.click(await language(on, "Vietnamese"));
	await on.user.click(await language(on, "English"));
	await waitFor(async () => assert.equal((await language(on, "English")).ariaPressed, "true"));
	assert.equal((await language(on, "Vietnamese")).ariaPressed, "false");
	assert.deepEqual(languages(on), [{ voice: { language: "en" } }], "nothing for the one it has, and no other setting");
	// Where this language can't be heard, the way back is there too.
	await closeDetails(on);
	await on.draw({ listen: "no-model" });
	await on.user.click(await talk(on));
	await on.user.click(await language(on, "Vietnamese"));
	await waitFor(async () => assert.equal((await language(on, "Vietnamese")).ariaPressed, "true"));
});

it("fills the chosen language alone, also while the other one has the focus", async () => {
	const on = await opened({}, { as: "owner" });
	const fill = async (name: string) => getComputedStyle(await language(on, name)).backgroundColor;
	const none = "rgba(0, 0, 0, 0)";
	for (const [chosen, other, code] of [
		["English", "Vietnamese", "en"],
		["Vietnamese", "English", "vi"],
	] as const) {
		await setSettings({ voice: { listen: true, language: code } });
		await on.loaded();
		await aboutIt(on);
		(await language(on, other)).focus();
		assert.notEqual(await fill(chosen), none, chosen);
		assert.equal(await fill(other), none, other);
		// By key, as a ring shows only then.
		await on.user.keyboard(chosen === "English" ? "{Tab}" : "{Shift>}{Tab}{/Shift}");
		const its = await language(on, chosen);
		assert.equal(document.activeElement, its);
		const { outlineStyle, outlineColor, borderColor } = getComputedStyle(its);
		assert.equal(outlineStyle, "solid");
		assert.notEqual(outlineColor, borderColor, "the focus shows on the chosen one too");
		await closeDetails(on);
	}
});

it("offers the spoken language only to who may change the settings that count", async () => {
	const on = await opened({}, { as: "admin" });
	await setSettings({ voice: { listen: true } });
	await on.loaded();
	await aboutIt(on);
	assert.equal(on.screen.queryByRole("button", { name: "English" }), null, "an Admin of Team, not of Global");
	await closeDetails(on);
	// Team's own settings count from now on, and those are the Admin's.
	await on.make(SettingsKind);
	await on.loaded();
	await aboutIt(on);
	await on.screen.findByText("For everyone in Team. A change ends talking live.");
	await on.user.click(await language(on, "Vietnamese"));
	await waitFor(async () => assert.equal((await language(on, "Vietnamese")).ariaPressed, "true"));
});

it("no longer says that nothing is sent once a run started", async () => {
	const on = await opened({});
	await tap(on);
	await on.user.click(await stop(on));
	await on.screen.findByText("Written, not sent");
	await answers(on, 100, "busy");
	await waitFor(() => assert.equal(on.screen.queryByText("Written, not sent"), null));
});

it("records while it is held, and by the keyboard", async () => {
	const on = await opened({});
	const button = await talk(on);
	await on.user.mouse.move(button);
	await on.user.mouse.down();
	await recorded(on);
	await on.user.mouse.up();
	await waitFor(() => assert.equal(texts.length, 1));
	(await talk(on)).focus();
	await on.user.keyboard("{Enter}");
	await recorded(on);
	await on.user.keyboard("{Enter}");
	await waitFor(() => assert.equal(texts.length, 2));
	assert.deepEqual(tracks, { opened: 2, stopped: 2 });
});

it("ends a recording by its button also when Hex is turned on meanwhile", async () => {
	const on = await opened({});
	const turn = async (hex: boolean) => {
		const before = calls.filter(({ method }) => method === "check").length;
		now = { ...READY, hex };
		await setHex(hex);
		await waitFor(() => assert.ok(calls.filter(({ method }) => method === "check").length > before), {
			timeout: 15_000,
		});
		await on.loaded();
	};
	await tap(on);
	const button = await stop(on);
	await turn(true);
	await on.user.click(button);
	await waitFor(() => assert.equal(texts.length, 1));
	assert.equal(details(), null);
	await inPhase("idle");
	await turn(false);
	await on.user.mouse.move(await talk(on));
	await on.user.mouse.down();
	await recorded(on);
	await turn(true);
	await on.user.mouse.up();
	await waitFor(() => assert.equal(texts.length, 2));
	assert.equal(details(), null);
	assert.deepEqual(tracks, { opened: 2, stopped: 2 });
});

for (const pointerType of ["mouse", "touch"])
	it(`tells a tap from a hold by when they were pressed and let go, not by when the page came to it: ${pointerType}`, async () => {
		const on = await opened({});
		Element.prototype.setPointerCapture = () => {};
		// The tone sounds only on a page somebody pressed something on.
		await on.user.click(document.body);
		const button = await talk(on);
		/** Its time is when it was made, however late the page hears of it. */
		const made = (type: string) =>
			new PointerEvent(type, { bubbles: true, button: 0, isPrimary: true, pointerId: 7, pointerType });
		const [down, up] = [made("pointerdown"), made("pointerup")];
		button.dispatchEvent(down);
		await recorded(on);
		button.dispatchEvent(up);
		await on.loaded();
		assert.deepEqual([phase(), texts], ["recording", []], "a tap, let go at once and heard late");
		await on.user.click(await stop(on));
		await waitFor(() => assert.equal(texts.length, 1));
		await inPhase("idle");
		const held = made("pointerdown");
		await sleep(600);
		button.dispatchEvent(held);
		await recorded(on);
		button.dispatchEvent(made("pointerup"));
		await waitFor(() => assert.equal(texts.length, 2, "a hold, whose press was heard late"));
		assert.deepEqual(tracks, { opened: 2, stopped: 2 });
	});

it("records while it is held also when the browser won't capture the pointer", async () => {
	const on = await opened({});
	put(Element.prototype, "setPointerCapture", () => {
		throw new DOMException("No active pointer", "NotFoundError");
	});
	await on.user.mouse.move(await talk(on));
	await on.user.mouse.down();
	await recorded(on);
	await on.user.mouse.up();
	await waitFor(() => assert.deepEqual(texts, ["Chào Goat"]));
	assert.deepEqual(tracks, { opened: 1, stopped: 1 });
});

it("sends nothing of a discarded recording, or of one the sheet was closed on", async () => {
	const on = await opened({});
	await tap(on);
	await on.user.click(await on.screen.findByRole("button", { name: "Discard" }));
	await tap(on);
	await on.screen.findByText(/^Recording/);
	on.render(null);
	await waitFor(() => assert.deepEqual(tracks, { opened: 2, stopped: 2 }));
	await on.loaded();
	assert.deepEqual(made("transcribe"), []);
	assert.deepEqual(texts, []);
});

it("takes Talk away, and the microphone with it, when voice is turned off while the page is open", async () => {
	const on = await opened({});
	await setSettings({ voice: { listen: true } });
	await on.loaded();
	await tap(on);
	await recorded(on);
	now = { ...now, listen: "off" };
	await setSettings({ voice: { listen: false } });
	await waitFor(() => assert.equal(voices(), 0), { timeout: 15_000 });
	await allOff(1);
	assert.deepEqual([made("transcribe"), texts], [[], []]);
	// Turned on again, the machine is slow to say what it can: voice is off again before that.
	const late = Promise.withResolvers<VoiceState>();
	looks = late.promise;
	const had = made("check").length;
	await setSettings({ voice: { listen: true } });
	await waitFor(() => assert.equal(made("check").length, had + 1));
	await setSettings({ voice: { listen: false } });
	await waitFor(() => assert.equal(made("check").length, had + 2));
	late.resolve(READY);
	await sleep(500);
	assert.equal(voices(), 0);
	now = { ...now, listen: "ready" };
	await setSettings({ voice: { listen: true } });
	await talk(on);
});

it("reads answers aloud again after a recording that ended because listening was turned off", async () => {
	const on = await opened({ speak: "ready" });
	await setSettings({ voice: { listen: true, speak: true } });
	await on.loaded();
	await tap(on);
	await recorded(on);
	now = { ...now, listen: "off" };
	await setSettings({ voice: { listen: false } });
	await waitFor(() => assert.equal(phase(), undefined), { timeout: 15_000 });
	await answers(on, 200);
	await waitFor(() => assert.equal(made("speak").length, 1), { timeout: 15_000 });
	await on.screen.findByText("Speaking the answer");
});

it("stops recording when the microphone is taken away, and writes down what there is", async () => {
	const on = await opened({});
	await tap(on);
	await recorded(on);
	for (const track of given) track.stop();
	// Soon: the longest recording ends by itself too, after a minute.
	await waitFor(() => assert.equal(phase(), "idle"), { timeout: 15_000 });
	assert.deepEqual(texts, ["Chào Goat"]);
	assert.equal(made("transcribe").length, 1);
	await tap(on);
	await on.user.click(await stop(on));
	await waitFor(() => assert.equal(texts.length, 2));
	assert.equal(made("transcribe").length, 2);
});

it("turns off a microphone that is allowed after its press was cancelled, and stops the one that replaced it", async () => {
	const on = await opened({});
	asks = [];
	finger("pointerdown");
	await inPhase("starting");
	finger("pointercancel");
	await inPhase("idle");
	await tap(on);
	await waitFor(() => assert.equal(asks!.length, 2));
	for (const { allow } of asks) allow();
	await inPhase("recording");
	await waitFor(() => assert.deepEqual([tracks.opened, live()], [2, 1]));
	await on.user.click(await stop(on));
	await waitFor(() => assert.deepEqual(texts, ["Chào Goat"]));
	await allOff(2);
});

it("goes on recording when the one discarded before tells late that it has stopped", async () => {
	const on = await opened({});
	const late = Promise.withResolvers<void>();
	const { addEventListener } = MediaRecorder.prototype;
	put(MediaRecorder.prototype, "addEventListener", function (this: MediaRecorder, type: string, heard: () => void) {
		const isFirst = type === "stop" && given.length === 1;
		addEventListener.call(this, type, isFirst ? () => void late.promise.then(heard) : heard);
	});
	await tap(on);
	await recorded(on);
	await on.user.click(await on.screen.findByRole("button", { name: "Discard" }));
	await inPhase("idle");
	await tap(on);
	await recorded(on);
	late.resolve();
	await sleep(500);
	assert.equal(phase(), "recording");
	assert.deepEqual(made("transcribe"), []);
});

it("turns off a microphone that is allowed after its press was cancelled, with no other press", async () => {
	const on = await opened({});
	asks = [];
	finger("pointerdown");
	await inPhase("starting");
	finger("pointercancel");
	await inPhase("idle");
	const phases: (string | undefined)[] = [];
	const watch = new MutationObserver(() => phases.push(phase()));
	watch.observe(document.body, { attributes: true, attributeFilter: ["data-talk"], subtree: true });
	asks[0]!.allow();
	// Soon: the longest recording would turn it off too, after a minute.
	await waitFor(() => assert.deepEqual({ opened: tracks.opened, live: live() }, { opened: 1, live: 0 }), {
		timeout: 2_000,
	});
	await on.loaded();
	watch.disconnect();
	assert.deepEqual([phase(), phases], ["idle", []]);
});

it("lets the answer to a cancelled request change nothing for the next one", async () => {
	const on = await opened({});
	asks = [];
	finger("pointerdown");
	await inPhase("starting");
	finger("pointercancel");
	await inPhase("idle");
	await tap(on);
	await waitFor(() => assert.equal(asks!.length, 2));
	asks[0]!.refuse();
	await on.loaded();
	assert.equal(phase(), "starting");
	asks[1]!.allow();
	await on.user.click(await stop(on));
	await waitFor(() => assert.deepEqual(texts, ["Chào Goat"]));
	await allOff(1);
});

it("turns off a microphone that is allowed after it was closed", async () => {
	const on = await opened({});
	asks = [];
	await tap(on);
	await inPhase("starting");
	on.render(null);
	await on.loaded();
	asks[0]!.allow();
	await allOff(1);
	assert.deepEqual(made("transcribe"), []);
});

it("turns the microphone off when the browser can't record from it", async () => {
	const on = await opened({});
	const real = MediaRecorder;
	const broken = {
		made: class {
			constructor() {
				throw new DOMException("No format", "NotSupportedError");
			}
		},
		started: class extends real {
			override start() {
				throw new DOMException("No start", "InvalidStateError");
			}
		},
	};
	let count = 0;
	for (const recorder of Object.values(broken)) {
		put(globalThis, "MediaRecorder", recorder);
		await tap(on);
		await allOff(++count);
		await says(on, "Microphone not allowed", /didn't let this page use a microphone/);
		assert.equal(phase(), "idle");
	}
	put(globalThis, "MediaRecorder", real);
});

it("ends at the limit with the microphone off, also when the finger on it is cancelled then", async () => {
	const on = await opened({});
	const written = Promise.withResolvers<string>();
	transcript = written.promise;
	// The tone sounds only on a page somebody pressed something on.
	await on.user.click(document.body);
	finger("pointerdown");
	await recorded(on);
	const { now } = Date;
	Date.now = () => now() + RECORDING_SECONDS * 1_000;
	await inPhase("writing");
	Date.now = now;
	await waitFor(() => assert.equal(made("transcribe").length, 1));
	await allOff(1);
	finger("pointercancel");
	await on.loaded();
	finger("pointerdown");
	finger("pointerup");
	await on.loaded();
	written.resolve("Chào Goat");
	await waitFor(() => assert.deepEqual(texts, ["Chào Goat"]));
	await inPhase("idle");
	await allOff(1);
});

it("says so when no words were heard, no microphone is allowed or writing down fails", async () => {
	const on = await opened({});
	const said = async (line: string, what: RegExp) => {
		await on.draw();
		await tap(on);
		if (allowed) await on.user.click(await stop(on));
		await says(on, line, what);
		assert.deepEqual(texts, []);
	};
	transcript = "";
	await said("No words heard", /No words were heard/);
	allowed = false;
	await said("Microphone not allowed", /didn't let this page use a microphone/);
	allowed = true;
	transcript = invalid("args", "bots: busy", { message: messages.message("busy") });
	await said("That didn't work", /Too much is being transcribed/);
});

it("offers no microphone where there is none, and says why", async () => {
	const on = await opened({});
	const why = async (state: Partial<VoiceState>, what: RegExp) => {
		await on.draw(state);
		await on.user.click(await talk(on));
		await waitFor(() => assert.match(details()?.textContent ?? "", what));
		assert.equal(phase(), "off");
		await closeDetails(on);
	};
	await why({ listen: "not-macos", speak: "not-macos" }, /needs macOS on the machine/);
	await why({ listen: "old-macos" }, /macOS 26/);
	await why({ listen: "no-tools" }, /Command Line Tools/);
	await why({ listen: "failed", detail: "no space left" }, /no space left/);
	await why({ listen: "no-model" }, /An Admin of this Pi/);
	put(globalThis, "isSecureContext", false);
	await why({}, /only over https/);
	await on.draw({ listen: "off" });
	assert.ok(on.screen.queryByRole("region", { name: "Voice" }) === null);
});

it("gets a missing model only when an Admin presses Download", async () => {
	const on = await opened({ listen: "no-model", canDownload: true });
	await on.user.click(await talk(on));
	const button = await on.screen.findByRole("button", { name: "Download" });
	assert.deepEqual(made("download"), []);
	await on.user.click(button);
	await on.screen.findByText(/is getting the speech model/);
	assert.equal(made("download").length, 1);
});

it("speaks an answer that finishes while it is open, and stops", async () => {
	const on = await opened({ speak: "ready" });
	await talk(on);
	assert.deepEqual(made("speak"), [], "not the answer that was there");
	// A browser plays nothing on a page nobody pressed anything on.
	await on.user.click(document.body);
	await answers(on, 200);
	await on.screen.findByText("Speaking the answer");
	assert.deepEqual(
		made("speak").map(({ args }) => args),
		[{ session: on.session, after: 100 }],
	);
	await on.user.click(on.screen.getByRole("button", { name: "Stop" }));
	assert.deepEqual(played, ["play", "pause", "released"]);
	// Talking ends it, and no answer speaks into an open microphone.
	await answers(on, 300);
	await on.screen.findByText("Speaking the answer");
	await tap(on);
	await waitFor(() => assert.ok(on.screen.queryByText("Speaking the answer") === null));
	await answers(on, 400);
	assert.equal(made("speak").length, 2);
});

it("doesn't speak an answer whose sound comes after the view was closed", async () => {
	const on = await opened({ speak: "ready" });
	await talk(on);
	await on.user.click(document.body);
	const late = Promise.withResolvers<Uint8Array>();
	sound = late.promise;
	await answers(on, 200);
	await waitFor(() => assert.equal(made("speak").length, 1));
	on.render(null);
	await on.loaded();
	late.resolve(ANSWER);
	await sleep(1_000);
	assert.deepEqual(played, []);
});

it("offers to play an answer the browser wouldn't play by itself", async () => {
	const on = await opened({ listen: "off", speak: "ready" }, { playable: false });
	await on.screen.findByRole("region", { name: "Voice" });
	await answers(on, 200);
	await on.screen.findByRole("button", { name: "Play the answer" });
});

/** The coding app's own view of a session, whose composer has the voice where a coordinator has the session. */
async function composer(
	state: Partial<VoiceState>,
	taken: boolean,
	prepare: (page: ComponentPage, session: SessionId) => unknown = () => {},
	options: ComponentPageOptions = {},
) {
	[texts, played, tracks, calls] = [[], [], { stopped: 0, opened: 0 }, []];
	[transcript, sound, allowed, now] = ["Chào Goat", ANSWER, true, { ...READY, ...state }];
	const page = await componentPage(options);
	const session = await newSession(page.team, "Goat");
	await newCoordinator(page.team, "Goat", taken ? [session] : []);
	answered(page);
	await prepare(page, session);
	browser({ playable: true });
	page.render(<Tell hears="macos" />);
	await page.loaded();
	page.render(<SessionFrame session={session} />);
	await waitFor(() => assert.ok(document.querySelector("[data-composer-field] [contenteditable=true]") !== null));
	await page.loaded();
	return { ...page, session };
}
const MOD = /^Mac/.test(navigator.platform) ? "Meta" : "Control";
/** The key that opens the door's sheet. */
const DOOR = `{${MOD}>}{Shift>}j{/Shift}{/${MOD}}`;
const voices = () => document.querySelectorAll("[data-voice]").length;

it("writes what was said into the draft of a coordinator's own session, unsent", async () => {
	const on = await composer({}, true);
	await tap(on);
	await on.user.click(await stop(on));
	const field = document.querySelector("[data-composer-field] [contenteditable=true]")!;
	await waitFor(() => assert.match(field.textContent!, /Chào Goat/));
	await on.screen.findByText("Written, not sent");
	assert.equal(field.textContent!.match(/Chào Goat/g)!.length, 1, "once");
	assert.deepEqual(
		[...new Set(on.calls.log.map(({ method }) => method))].filter((name) => /send/i.test(name)),
		[],
	);
});

for (const width of [1280, 390])
	it(`moves no button of the message box, whatever it says, at ${width}`, async () => {
		const on = await composer({}, true, () => {}, { viewport: { width, height: 844, phone: width === 390 } });
		await talk(on);
		await on.loaded();
		const places = () =>
			["Attach files", "Send"]
				.map((name) => document.querySelector(`button[aria-label="${name}"]`))
				.concat(document.querySelector("[data-talk]"))
				.map((one) => {
					const { x, y } = one!.getBoundingClientRect();
					return [x, y];
				});
		const before = places();
		asks = [];
		await tap(on);
		await on.screen.findByRole("button", { name: /^Waiting for the microphone/ });
		assert.deepEqual(places(), before);
		asks[0]!.allow();
		await inPhase("recording");
		await recorded(on);
		assert.deepEqual(places(), before);
		await on.user.click(await stop(on));
		await on.screen.findByText("Written, not sent");
		// What was said may make the field a line higher, not wider.
		assert.deepEqual(places(), before);
	});

it("has no voice at the composer of a session no coordinator has", async () => {
	await composer({}, false);
	assert.equal(voices(), 0);
	assert.deepEqual(calls, []);
});

it("turns off a microphone that is allowed after another session or the door's sheet was opened", async () => {
	const on = await composer({}, true);
	const other = await newSession(on.team, "Ann's");
	await newCoordinator(on.team, "Ann", [other]);
	asks = [];
	await tap(on);
	await inPhase("starting");
	on.render(<SessionFrame session={other} />);
	await inPhase("idle");
	asks[0]!.allow();
	await allOff(1);
	assert.equal(phase(), "idle");

	// The other session's button lies where the first press was: at once, this one would be the second of a double click.
	await sleep(700);
	await tap(on);
	await inPhase("starting");
	await on.user.keyboard(DOOR);
	const sheet = await on.screen.findByRole("dialog", { name: "Coordinator" });
	await waitFor(() => assert.ok(sheet.querySelector("[data-voice]") !== null));
	asks[1]!.allow();
	await allOff(2);
	await inPhase("idle");
	assert.deepEqual(made("transcribe"), []);
});

it("has no voice at the composer of a subagent", async () => {
	const on = await composer({}, true);
	await talk(on);
	const { activity } = await on.host.get(Workspace, { workspace: on.session as unknown as WorkspaceId }, context);
	type Told = { summary?: { main?: string } | null } | undefined;
	const told = await until(activity as never, ((now: Told) => now?.summary?.main !== undefined) as never, context);
	const main = (told as Told)!.summary!.main!;
	const at = (conversation: string) => {
		const props = { where: { session: on.session, conversation }, insert: () => {} } as unknown;
		return <ComposerVoice {...(props as ComposerButtonProps)} />;
	};
	on.render(
		<>
			<div id="subagent">{at(`${main}9`)}</div>
			<div id="main">{at(main)}</div>
		</>,
	);
	await waitFor(() => assert.ok(document.querySelector("#main [data-voice]") !== null));
	await on.loaded();
	assert.ok(document.querySelector("#subagent [data-voice]") === null);
});

it("doesn't speak into the microphone at the composer an answer the closed sheet asked for", async () => {
	const on = await composer({ speak: "ready" }, true);
	await talk(on);
	await answers(on, 100);
	await on.user.keyboard(DOOR);
	const sheet = await on.screen.findByRole("dialog", { name: "Coordinator" });
	await waitFor(() => assert.ok(sheet.querySelector("[data-voice]") !== null));
	await on.loaded();
	const late = Promise.withResolvers<Uint8Array>();
	sound = late.promise;
	calls = [];
	await answers(on, 200);
	await waitFor(() => assert.equal(made("speak").length, 1));
	await on.user.keyboard("{Escape}");
	await waitFor(() => assert.ok(on.screen.queryByRole("dialog") === null));
	await tap(on);
	await inPhase("recording");
	played = [];
	late.resolve(ANSWER);
	await sleep(1_000);
	assert.equal(live(), 1);
	assert.deepEqual(played, []);
});

it("records and reads aloud in one place while the door's sheet is open too", async () => {
	const on = await composer({ speak: "ready" }, true);
	await talk(on);
	await answers(on, 100);
	await tap(on);
	await recorded(on);
	await on.user.keyboard(DOOR);
	const sheet = await on.screen.findByRole("dialog", { name: "Coordinator" });
	await waitFor(() => assert.ok(sheet.querySelector("[data-voice]") !== null));
	await on.loaded();
	assert.equal(voices(), 1, "the sheet's alone");
	assert.deepEqual(tracks, { opened: 1, stopped: 1 }, "what was recorded at the composer is discarded");
	calls = [];
	await answers(on, 200);
	await on.screen.findByText("Speaking the answer");
	assert.equal(made("speak").length, 1);
	await on.user.keyboard("{Escape}");
	await waitFor(() => assert.ok(on.screen.queryByRole("dialog") === null));
	await talk(on);
	assert.equal(voices(), 1, "the composer's again");
	assert.deepEqual(made("transcribe"), []);
});

/** Lets a case say that what the page holds of the reader's preferences has failed by `cause`, and that it is back. */
function awayPreferences({ host }: ComponentPage, cause: "transient" | "broken"): (away: boolean) => void {
	type Tell = (call: unknown, ctx: unknown) => Promise<void>;
	type State = { value: unknown; watch(ctx: unknown): Promise<{ value: unknown; start(tell: Tell): void }> };
	const failed = { kind: "failed", cause: { kind: cause, error: new Error("away") } };
	let isAway = false;
	const rings = new Set<() => void>();
	const hold = host.hold.bind(host) as (...args: unknown[]) => { state: State };
	const stateOf = (real: State) => ({
		get value() {
			return isAway ? failed : real.value;
		},
		watch: async (ctx: unknown) => {
			const inner = await real.watch(ctx);
			const start = (tell: Tell) => {
				rings.add(() => void tell({ kind: "value", value: isAway ? failed : real.value }, ctx));
				inner.start(tell);
			};
			return new Proxy(inner, {
				get: (target, name) => {
					if (name === "start") return start;
					if (name === "value") return isAway ? failed : target.value;
					const own: unknown = Reflect.get(target, name, target);
					return typeof own === "function" ? own.bind(target) : own;
				},
			});
		},
	});
	Object.assign(host, {
		hold: (Type: { name: string }, ...more: unknown[]) => {
			const reference = hold(Type, ...more);
			if (Type.name !== MyPreferences.name) return reference;
			const state = stateOf(reference.state);
			return new Proxy(reference, {
				get: (target, name) => (name === "state" ? state : Reflect.get(target, name, target)),
			});
		},
	});
	return (away) => {
		isAway = away;
		for (const ring of rings) ring();
	};
}

for (const cause of ["transient", "broken"] as const)
	for (const isPicked of [false, true])
		it(`keeps a recording and a draft in the sheet while the pick is away: ${cause}, ${isPicked ? "" : "never "}picked`, async () => {
			let away!: (away: boolean) => void;
			const prepare = async (page: ComponentPage, session: SessionId) => {
				await newCoordinator(page.team, "Ann", isPicked ? [await newSession(page.team, "Ann's")] : []);
				if (isPicked) {
					const mine = await page.host.get(MyPreferences, { key: Picked.name }, context);
					await mine.set({ version: Picked.version, value: session }, context);
				} else {
					await newCoordinator(page.team, "Aaron", [session]);
				}
				away = awayPreferences(page, cause);
			};
			const on = await composer({}, true, prepare, { expectErrors: "the preferences are broken on purpose" });
			await on.user.keyboard(DOOR);
			const sheet = await on.screen.findByRole("dialog", { name: "Coordinator" });
			await waitFor(() => assert.ok(sheet.querySelector("[data-talk]") !== null));
			await on.loaded();
			const shown = () => sheet.querySelector('[aria-label^="Conversation with"]')?.getAttribute("aria-label");
			const field = () => sheet.querySelector("[data-composer-field] [contenteditable=true]")?.textContent ?? "";
			const before = shown();
			await on.user.click(sheet.querySelector("[data-composer-field] [contenteditable=true]")!);
			await on.user.keyboard("Is it right?");
			await tap(on);
			await recorded(on);
			for (const now of [true, false]) {
				away(now);
				await sleep(500);
				assert.deepEqual([shown(), phase(), live()], [before, "recording", 1]);
				assert.match(field(), /Is it right/);
			}
			await on.user.click(await on.screen.findByRole("button", { name: "Stop and write it down" }));
			await waitFor(() => assert.match(field(), /Is it right.*Chào Goat/s));
			assert.deepEqual(
				made("transcribe").map(({ args }) => args.session),
				[on.session],
			);
		});

it("stops the answer it reads when speaking is turned off, and doesn't begin it again", async () => {
	const on = await opened({ speak: "ready" });
	await setSettings({ voice: { listen: true, speak: true } });
	await on.loaded();
	await on.user.click(document.body);
	await answers(on, 200);
	await on.screen.findByText("Speaking the answer");
	now = { ...now, speak: "off" };
	await setSettings({ voice: { speak: false } });
	await waitFor(() => assert.deepEqual(played, ["play", "pause", "released"]), { timeout: 10_000 });
	now = { ...now, speak: "ready" };
	await setSettings({ voice: { speak: true } });
	await sleep(1_500);
	assert.equal(made("speak").length, 1);
});

it("plays no sound that comes after speaking was turned off", async () => {
	const on = await opened({ speak: "ready" });
	await setSettings({ voice: { listen: true, speak: true } });
	await on.loaded();
	await on.user.click(document.body);
	const late = Promise.withResolvers<Uint8Array>();
	sound = late.promise;
	await answers(on, 200);
	await waitFor(() => assert.equal(made("speak").length, 1));
	const had = made("check").length;
	now = { ...now, speak: "off" };
	await setSettings({ voice: { speak: false } });
	await waitFor(() => assert.ok(made("check").length > had));
	await sleep(500);
	late.resolve(ANSWER);
	await sleep(1_000);
	assert.deepEqual(played, []);
});
