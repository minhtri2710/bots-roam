// The voice part on page stand-ins: a stand-in microphone, server and player.
import assert from "node:assert/strict";
import { afterEach, it } from "node:test";
import {
	allow,
	constant,
	BACKGROUND_CONTEXT as context,
	invalid,
	memberNames,
	sessionOf,
} from "@earendil-works/pi-roam/v1";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { type PageStandIns, pageStandIns, type StandIn } from "@earendil-works/pi-roam/v1/testing/page";
import { fireEvent, waitFor } from "@testing-library/dom";
import web from "../../web.tsx";
import { Voice, type VoiceState } from "../contract.ts";
import { messages } from "../messages.ts";
import { VoicePart } from "../voice.tsx";
import { isWav } from "../wav.ts";

const pi = ids.workspace("pi");
const goat = ids.workspace("goat");
const session = sessionOf(goat);
const READY: VoiceState = { language: "vi", listen: "ready", speak: "off", detail: "", canDownload: false };

type Called = { method: string; args: Record<string, unknown> };
let page: PageStandIns | undefined;
let calls: Called[];
let texts: string[];
let tracks: { stopped: number; opened: number };
let played: string[];
let restore: (() => void)[] = [];
afterEach(async () => {
	await page?.close(context);
	page = undefined;
	for (const back of restore.reverse()) back();
	restore = [];
});

const put = (target: object, name: string, value: unknown) => {
	const had = Object.getOwnPropertyDescriptor(target, name);
	Object.defineProperty(target, name, { value, configurable: true, writable: true });
	restore.push(() => {
		if (had === undefined) delete (target as Record<string, unknown>)[name];
		else Object.defineProperty(target, name, had);
	});
};

/** What a browser has and jsdom hasn't. */
function browser({ secure, allowed, playable }: { secure: boolean; allowed: boolean; playable: boolean }) {
	put(globalThis, "isSecureContext", secure);
	put(navigator, "mediaDevices", {
		getUserMedia: async () => {
			if (!allowed) throw new Error("NotAllowedError");
			tracks.opened++;
			return { getTracks: () => [{ stop: () => tracks.stopped++ }] };
		},
	});
	class Recorder extends window.EventTarget {
		state = "inactive";
		mimeType = "audio/webm";
		start() {
			this.state = "recording";
		}
		stop() {
			this.state = "inactive";
			queueMicrotask(() => {
				this.dispatchEvent(Object.assign(new Event("dataavailable"), { data: new Blob(["sound"]) }));
				this.dispatchEvent(new Event("stop"));
			});
		}
	}
	put(globalThis, "MediaRecorder", Recorder);
	class Decoder {
		decodeAudioData = async () => ({ getChannelData: () => new Float32Array(1_600) });
	}
	put(globalThis, "OfflineAudioContext", Decoder);
	put(URL, "createObjectURL", () => "blob:answer");
	put(URL, "revokeObjectURL", () => played.push("released"));
	class Player extends window.EventTarget {
		src: string;
		constructor(src: string) {
			super();
			this.src = src;
		}
		play = async () => {
			if (!playable) throw new Error("NotAllowedError");
			played.push("play");
		};
		pause = () => played.push("pause");
	}
	put(globalThis, "Audio", Player);
}

const facts = (answeredAt: number, run = "idle") =>
	({
		attention: "none",
		touchedAt: 1,
		summary: { run, busy: 0, answeredAt, main: "1" },
	}) as never;

async function opened(
	state: Partial<VoiceState>,
	{
		transcript = "Chào Goat",
		secure = true,
		allowed = true,
		playable = true,
	}: { transcript?: string | Error; secure?: boolean; allowed?: boolean; playable?: boolean } = {},
) {
	calls = [];
	texts = [];
	played = [];
	tracks = { stopped: 0, opened: 0 };
	let now: VoiceState = { ...READY, ...state };
	const server: StandIn = {
		serve: (host) =>
			host.serve(
				Voice,
				() => {
					const logged =
						<A,>(method: string, answer: () => A) =>
						async (args: object) => {
							calls.push({ method, args: args as Called["args"] });
							return answer();
						};
					return {
						check: logged("check", () => now),
						transcribe: logged("transcribe", () => {
							if (transcript instanceof Error) throw transcript;
							return { text: transcript };
						}),
						speak: logged("speak", () => new Uint8Array([1, 2, 3])),
						download: logged("download", () => {
							now = { ...now, listen: "downloading" };
							return null;
						}),
					} as never;
				},
				{ admit: () => constant(allow({})) },
			),
	};
	page = await pageStandIns(
		{
			builtIns: ["things", "transcript", "mentions", "preferences", "sessions", "providers", "coding"],
			facets: [{ name: "beowulf.bots", facet: web }],
			tree: {
				workspace: pi,
				kind: ids.kind("pi.things.pi"),
				name: "Pi",
				children: [{ workspace: goat, kind: SessionWorkspace.name, name: "Goat", facts: facts(100) }],
			},
			serve: [server],
		} as Parameters<typeof pageStandIns>[0],
		context,
	);
	browser({ secure, allowed, playable });
	page.render(<VoicePart onText={(text) => texts.push(text)} session={session} />);
	await waitFor(() => assert.ok(calls.some(({ method }) => method === "check")));
	return page;
}
const made = (method: string) => calls.filter((call) => call.method === method);
const talk = (on: PageStandIns) => on.screen.findByRole("button", { name: "Talk" });

it("puts what was said into the message box and does nothing else with it", async () => {
	const on = await opened({});
	const button = await talk(on);
	assert.ok(on.screen.getByText(/is then deleted.*model provider/));
	await on.user.click(button);
	await on.user.click(await on.screen.findByRole("button", { name: "Stop and write it down" }));
	await waitFor(() => assert.deepEqual(texts, ["Chào Goat"]));
	await on.screen.findByText(/Nothing is sent until you press Send/);
	const [{ args }] = made("transcribe") as [Called];
	assert.equal(args.session, session);
	assert.equal(isWav(args.audio as Uint8Array), true);
	assert.deepEqual([...new Set(calls.map(({ method }) => method))], ["check", "transcribe"]);
	assert.deepEqual(tracks, { opened: 1, stopped: 1 });
	// The contract itself has nothing that could send, approve or answer.
	assert.deepEqual([...memberNames(Voice).methods].sort(), ["check", "download", "speak", "transcribe"]);
});

it("no longer says that nothing is sent once a run started", async () => {
	const on = await opened({});
	await on.user.click(await talk(on));
	await on.user.click(await on.screen.findByRole("button", { name: "Stop and write it down" }));
	await on.screen.findByText(/Nothing is sent until you press Send/);
	on.behavior.setFacts(goat, facts(100, "busy"));
	await on.screen.findByText(/^Hold to talk/);
	assert.equal(on.screen.queryByText(/Nothing is sent/), null);
});

it("records while it is held, and by the keyboard", async () => {
	const on = await opened({});
	const button = await talk(on);
	fireEvent.pointerDown(button, { button: 0, pointerId: 1 });
	await on.screen.findByText(/^Recording/);
	await new Promise((done) => setTimeout(done, 450));
	fireEvent.pointerUp(button, { button: 0, pointerId: 1 });
	fireEvent.click(button, { detail: 1 });
	await waitFor(() => assert.equal(texts.length, 1));
	await talk(on);
	button.focus();
	await on.user.keyboard("{Enter}");
	await on.screen.findByText(/^Recording/);
	await on.user.keyboard("{Enter}");
	await waitFor(() => assert.equal(texts.length, 2));
	assert.deepEqual(tracks, { opened: 2, stopped: 2 });
});

it("sends nothing of a discarded recording, or of one the sheet was closed on", async () => {
	const on = await opened({});
	await on.user.click(await talk(on));
	await on.user.click(await on.screen.findByRole("button", { name: "Discard" }));
	await on.user.click(await talk(on));
	await on.screen.findByText(/^Recording/);
	on.render(null);
	await waitFor(() => assert.deepEqual(tracks, { opened: 2, stopped: 2 }));
	assert.deepEqual(made("transcribe"), []);
	assert.deepEqual(texts, []);
});

it("says so when no words were heard, no microphone is allowed or writing down fails", async () => {
	const said = async (options: Parameters<typeof opened>[1], what: RegExp) => {
		const on = await opened({}, options);
		await on.user.click(await talk(on));
		if (options?.allowed !== false)
			await on.user.click(await on.screen.findByRole("button", { name: "Stop and write it down" }));
		await on.screen.findByText(what);
		assert.deepEqual(texts, []);
		await on.close(context);
		page = undefined;
	};
	await said({ transcript: "" }, /No words were heard/);
	await said({ allowed: false }, /didn't let this page use a microphone/);
	const words = { message: messages.message("busy") };
	await said({ transcript: invalid("args", "bots: busy", words) }, /Too much is being transcribed/);
});

it("offers no microphone where there is none, and says why", async () => {
	const why = async (state: Partial<VoiceState>, what: RegExp, secure = true) => {
		const on = await opened(state, { secure });
		await on.screen.findByText(what);
		assert.equal(on.screen.queryByRole("button", { name: "Talk" }), null);
		await on.close(context);
		page = undefined;
	};
	await why({}, /only over https/, false);
	await why({ listen: "not-macos", speak: "not-macos" }, /needs macOS on the machine/);
	await why({ listen: "old-macos" }, /macOS 26/);
	await why({ listen: "no-tools" }, /Command Line Tools/);
	await why({ listen: "failed", detail: "no space left" }, /no space left/);
	await why({ listen: "no-model" }, /An Admin of this Pi/);
	const off = await opened({ listen: "off" });
	await new Promise((done) => setTimeout(done, 50));
	assert.equal(off.screen.queryByRole("region", { name: "Voice" }), null);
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
	await new Promise((done) => setTimeout(done, 50));
	assert.deepEqual(made("speak"), [], "not the answer that was there");
	on.behavior.setFacts(goat, facts(200));
	await on.screen.findByText("Speaking the answer");
	assert.deepEqual(
		made("speak").map(({ args }) => args),
		[{ session, after: 100 }],
	);
	await on.user.click(on.screen.getByRole("button", { name: "Stop" }));
	assert.deepEqual(played, ["play", "pause", "released"]);
	// Talking ends it, and no answer speaks into an open microphone.
	on.behavior.setFacts(goat, facts(300));
	await on.screen.findByText("Speaking the answer");
	await on.user.click(await talk(on));
	await waitFor(() => assert.equal(on.screen.queryByText("Speaking the answer"), null));
	on.behavior.setFacts(goat, facts(400));
	await new Promise((done) => setTimeout(done, 100));
	assert.equal(made("speak").length, 2);
});

it("offers to play an answer the browser wouldn't play by itself", async () => {
	const on = await opened({ listen: "off", speak: "ready" }, { playable: false });
	await on.screen.findByRole("region", { name: "Voice" });
	await new Promise((done) => setTimeout(done, 50));
	on.behavior.setFacts(goat, facts(200));
	await on.screen.findByRole("button", { name: "Play the answer" });
});
