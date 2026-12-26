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
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { type ComponentPage, componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { SessionFrame } from "@earendil-works/pi-roam/v1/web/coding";
import { waitFor } from "@testing-library/dom";
import { newCoordinator, newSession } from "../../test/world.node.ts";
import { Voice, type VoiceState } from "../contract.ts";
import { messages } from "../messages.ts";
import { VoicePart } from "../voice.tsx";
import { isWav, RATE, wavOf } from "../wav.ts";

const READY: VoiceState = { language: "vi", listen: "ready", speak: "off", detail: "", canDownload: false };
const ANSWER = wavOf(new Float32Array(RATE * 60));

type Called = { method: string; args: Record<string, unknown> };
let calls: Called[];
let texts: string[];
let tracks: { stopped: number; opened: number };
let played: string[];
/** What the server says, and whether the browser gives a microphone: a case may change them before it draws again. */
let now: VoiceState;
let transcript: string | Error;
let allowed: boolean;

const put = (target: object, name: string, value: unknown) =>
	Object.defineProperty(target, name, { value, configurable: true, writable: true });

function browser({ playable }: { playable: boolean }) {
	put(navigator.mediaDevices, "getUserMedia", async () => {
		if (!allowed) throw new DOMException("Permission denied", "NotAllowedError");
		tracks.opened++;
		const sound = new AudioContext();
		const heard = sound.createMediaStreamDestination();
		const tone = sound.createOscillator();
		tone.connect(heard);
		tone.start();
		const { stream } = heard;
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
		check: logged("check", () => now),
		transcribe: logged("transcribe", () => {
			if (transcript instanceof Error) throw transcript;
			return { text: transcript };
		}),
		speak: logged("speak", () => ANSWER),
		download: logged("download", () => {
			now = { ...now, listen: "downloading" };
			return null;
		}),
	};
	const hold = host.hold.bind(host) as (...args: unknown[]) => object;
	Object.assign(host, {
		hold: (Type: { name: string }, ...more: unknown[]) => {
			const reference = hold(Type, ...more);
			return Type.name !== Voice.name
				? reference
				: new Proxy(reference, { get: (target, name) => methods[name] ?? Reflect.get(target, name, target) });
		},
	});
}

type Opened = ComponentPage & { session: SessionId; draw: (state?: Partial<VoiceState>) => Promise<void> };

async function opened(state: Partial<VoiceState>, { playable = true } = {}): Promise<Opened> {
	[texts, played, tracks] = [[], [], { stopped: 0, opened: 0 }];
	[transcript, allowed] = ["Chào Goat", true];
	const page = await componentPage();
	const session = await newSession(page.team, "Goat");
	answered(page);
	browser({ playable });
	const draw = async (state: Partial<VoiceState> = {}) => {
		now = { ...READY, ...state };
		calls = [];
		page.render(null);
		await page.loaded();
		page.render(<VoicePart onText={(text) => texts.push(text)} session={session} />);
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
const recorded = (on: ComponentPage) => on.screen.findByText(/^Recording.*0:01/);
/** A short press, however slow this machine is: a long one is a hold. */
const tap = async (on: ComponentPage) => {
	const button = await talk(on);
	const { now } = Date;
	const at = now();
	Date.now = () => at;
	try {
		await on.user.click(button);
	} finally {
		Date.now = now;
	}
};
const stop = async (on: ComponentPage) => {
	await recorded(on);
	return on.screen.findByRole("button", { name: "Stop and write it down" });
};

it("puts what was said into the message box and does nothing else with it", async () => {
	const on = await opened({});
	await talk(on);
	assert.ok(on.screen.getByText(/is then deleted.*model provider/));
	await tap(on);
	await on.user.click(await stop(on));
	await waitFor(() => assert.deepEqual(texts, ["Chào Goat"]));
	await on.screen.findByText(/Nothing is sent until you press Send/);
	const [{ args }] = made("transcribe") as [Called];
	assert.equal(args.session, on.session);
	assert.equal(isWav(args.audio as Uint8Array), true);
	assert.deepEqual([...new Set(calls.map(({ method }) => method))], ["check", "transcribe"]);
	assert.deepEqual(tracks, { opened: 1, stopped: 1 });
	// The contract itself has nothing that could send, approve or answer.
	assert.deepEqual([...memberNames(Voice).methods].sort(), ["check", "download", "speak", "transcribe"]);
});

it("no longer says that nothing is sent once a run started", async () => {
	const on = await opened({});
	await tap(on);
	await on.user.click(await stop(on));
	await on.screen.findByText(/Nothing is sent until you press Send/);
	await answers(on, 100, "busy");
	await on.screen.findByText(/^Hold to talk/);
	assert.ok(on.screen.queryByText(/Nothing is sent/) === null);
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

it("says so when no words were heard, no microphone is allowed or writing down fails", async () => {
	const on = await opened({});
	const said = async (what: RegExp) => {
		await on.draw();
		await tap(on);
		if (allowed) await on.user.click(await stop(on));
		await on.screen.findByText(what);
		assert.deepEqual(texts, []);
	};
	transcript = "";
	await said(/No words were heard/);
	allowed = false;
	await said(/didn't let this page use a microphone/);
	allowed = true;
	transcript = invalid("args", "bots: busy", { message: messages.message("busy") });
	await said(/Too much is being transcribed/);
});

it("offers no microphone where there is none, and says why", async () => {
	const on = await opened({});
	const why = async (state: Partial<VoiceState>, what: RegExp) => {
		await on.draw(state);
		await on.screen.findByText(what);
		assert.ok(on.screen.queryByRole("button", { name: "Talk" }) === null);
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

it("offers to play an answer the browser wouldn't play by itself", async () => {
	const on = await opened({ listen: "off", speak: "ready" }, { playable: false });
	await on.screen.findByRole("region", { name: "Voice" });
	await answers(on, 200);
	await on.screen.findByRole("button", { name: "Play the answer" });
});

/** The coding app's own view of a session, whose composer has the voice where a coordinator has the session. */
async function composer(state: Partial<VoiceState>, taken: boolean) {
	[texts, played, tracks, calls] = [[], [], { stopped: 0, opened: 0 }, []];
	[transcript, allowed, now] = ["Chào Goat", true, { ...READY, ...state }];
	const page = await componentPage();
	const session = await newSession(page.team, "Goat");
	await newCoordinator(page.team, "Goat", taken ? [session] : []);
	answered(page);
	browser({ playable: true });
	page.render(<SessionFrame session={session} />);
	await waitFor(() => assert.ok(document.querySelector("[data-composer-field] [contenteditable=true]") !== null));
	await page.loaded();
	return { ...page, session };
}
const voices = () => document.querySelectorAll("[data-voice]").length;

it("writes what was said into the draft of a coordinator's own session, unsent", async () => {
	const on = await composer({}, true);
	await on.screen.findByText(/is then deleted.*model provider/);
	await tap(on);
	await on.user.click(await stop(on));
	const field = document.querySelector("[data-composer-field] [contenteditable=true]")!;
	await waitFor(() => assert.match(field.textContent!, /Chào Goat/));
	await on.screen.findByText(/Nothing is sent until you press Send/);
	assert.deepEqual(
		[...new Set(on.calls.log.map(({ method }) => method))].filter((name) => /send/i.test(name)),
		[],
	);
});

it("has no voice at the composer of a session no coordinator has", async () => {
	await composer({}, false);
	assert.equal(voices(), 0);
	assert.deepEqual(calls, []);
});

it("records and reads aloud in one place while the door's sheet is open too", async () => {
	const on = await composer({ speak: "ready" }, true);
	await talk(on);
	await answers(on, 100);
	await tap(on);
	await recorded(on);
	const mod = /^Mac/.test(navigator.platform) ? "Meta" : "Control";
	await on.user.keyboard(`{${mod}>}{Shift>}j{/Shift}{/${mod}}`);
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
