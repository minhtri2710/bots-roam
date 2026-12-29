// Talking live on a page of a real browser. The microphone is a stand-in with a tone that is loud or silent, and so are the
// answers of `LiveVoice`, `Voice` and the conversation (./live-server.test.ts and ./live-browser.test.ts prove those).
import assert from "node:assert/strict";
import { it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	type EpochMs,
	type SessionId,
	until,
	Workspace,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { AgentConversation, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	type ComponentPage,
	type ComponentPageOptions,
	componentPage,
} from "@earendil-works/pi-roam/v1/testing/component";
import { usePageSlot } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import { useEffect } from "react";
import { SettingsKind } from "../../contract.ts";
import { newSession, setHex, setSettings } from "../../test/world.node.ts";
import { ofBots } from "../../view/stray.tsx";
import { Voice, type VoiceState } from "../contract.ts";
import { LiveVoice } from "../live-contract.ts";
import { piecesOf } from "../live-sound.ts";
import { Told, VoicePart } from "../voice.tsx";
import { RATE, wavOf } from "../wav.ts";

const READY: VoiceState = {
	language: "en",
	listen: "ready",
	speak: "ready",
	detail: "",
	canDownload: false,
	hex: false,
};
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const SPOKEN = wavOf(Float32Array.from({ length: RATE * 4 }, (_, at) => Math.sin(at / 5) * 0.2));

/** A value of the server's that a case changes. */
function cell<T>(first: T) {
	let value = first;
	const rings = new Set<() => void>();
	return {
		get value() {
			return value;
		},
		watch: async () => ({
			value,
			start: (tell: (call: unknown) => Promise<void>) => void rings.add(() => void tell({ kind: "value", value })),
			stop: async () => ({ kind: "stopped" }),
			closed: new Promise(() => {}),
		}),
		set: (next: T) => {
			value = next;
			for (const ring of rings) ring();
		},
	};
}

type Called = { readonly method: string; readonly args: Record<string, unknown> };
type Opened = ComponentPage & { readonly session: SessionId };
let calls: Called[];
let texts: string[];
let given: MediaStreamTrack[];
/** How loud the microphone's tone is. */
let loud: (on: boolean) => void;
let words: ReturnType<typeof cell<{ turn: number; text: string }>>;
let ended: ReturnType<typeof cell<string | null>>;
/** The reader talks live on this page or another. */
let talking: ReturnType<typeof cell<boolean>>;
let view: ReturnType<typeof cell<unknown>>;
let refuses: string | undefined;
/** What this Mac can do, whether it can talk live, and what the reader may do in the session. */
let now: VoiceState;
let can: boolean;
let rights: ReturnType<typeof cell<{ kind: "live" }>> & { granted: ReadonlySet<string> };
/** Whether the page still has `LiveVoice`. */
let link: ReturnType<typeof cell<{ kind: "live" } | { kind: "failed"; cause: { kind: "broken"; error: Error } }>>;
/** While set, the helper isn't ready. */
let readying: Promise<null> | undefined;
/** While set, the browser asks whether the page may listen. */
let asking: Promise<void> | undefined;

const made = (method: string) => calls.filter((call) => call.method === method).map(({ args }) => args);

function answered({ host }: ComponentPage, readable: boolean) {
	const logged =
		<A,>(method: string, answer: () => A) =>
		async (args: Called["args"]) => {
			calls.push({ method, args });
			if (refuses === method) throw new Error("refused on purpose");
			return answer();
		};
	const nothing = (method: string) => logged(method, () => null);
	const own: Readonly<Record<string, Readonly<Record<PropertyKey, unknown>>>> = {
		[Voice.name]: { check: async () => now, speak: logged("speak", () => SPOKEN) },
		...(readable ? {} : { [SettingsKind.contract.name]: { state: cell({ kind: "loading" }) } }),
		[LiveVoice.name]: {
			get state() {
				return link;
			},
			get words() {
				return words;
			},
			get ended() {
				return ended;
			},
			get talking() {
				return talking;
			},
			can: async () => can,
			begin: logged("begin", () => readying ?? null),
			hear: nothing("hear"),
			close: logged("close", () => {
				const closed = words.value;
				words.set({ turn: closed.turn + 1, text: "" });
				return closed;
			}),
			hex: nothing("hex"),
			say: logged("say", () => SPOKEN),
			quiet: nothing("quiet"),
			end: nothing("end"),
		},
		[AgentConversation.name]: {
			get state() {
				return rights;
			},
			get granted() {
				return rights.granted;
			},
			get view() {
				return view;
			},
			submit: nothing("submit"),
		},
	};
	const hold = host.hold.bind(host) as (...args: unknown[]) => object;
	Object.assign(host, {
		hold: (Type: { name: string }, ...more: unknown[]) => {
			const reference = hold(Type, ...more);
			const mine = own[Type.name];
			if (mine === undefined) return reference;
			return new Proxy(reference, {
				get: (target, name) => (name in mine ? mine[name] : Reflect.get(target, name, target)),
			});
		},
	});
}

function microphone(allowed: boolean) {
	given = [];
	Object.defineProperty(navigator.mediaDevices, "getUserMedia", {
		configurable: true,
		value: async () => {
			await asking;
			if (!allowed) throw new DOMException("Permission denied", "NotAllowedError");
			const sound = new AudioContext();
			const heard = sound.createMediaStreamDestination();
			const volume = sound.createGain();
			volume.gain.value = 0;
			loud = (on) => {
				volume.gain.value = on ? 0.5 : 0;
			};
			const tone = sound.createOscillator();
			tone.connect(volume).connect(heard);
			tone.start();
			await sound.resume();
			given.push(...heard.stream.getTracks());
			return heard.stream;
		},
	});
}

function Tell({ hears }: { readonly hears: string }) {
	const [, setTold] = usePageSlot(Told);
	useEffect(() => setTold(hears), [hears, setTold]);
	return null;
}

/** The session's last answer is of `answeredAt` and its run is `run`, and the page knows. */
async function finished(on: Opened, answeredAt: number, run: "idle" | "busy" | "stopped" | "failed" = "idle") {
	const row = on.session as unknown as WorkspaceId;
	const summary = { run, busy: run === "busy" ? 1 : 0, answeredAt: answeredAt as EpochMs, main: "1" };
	await on.things.setFacts({ row, kind: SessionWorkspace.name, attention: "none", summary });
	const { activity } = await on.host.get(Workspace, { workspace: row }, context);
	const isIt = (now: { summary?: unknown } | undefined) => {
		const its = now?.summary as typeof summary | null | undefined;
		return its?.answeredAt === answeredAt && its.run === run;
	};
	await until(activity as never, isIt as never, context);
	await on.loaded();
}

async function opened({
	told = "live-macos",
	allowed = true,
	readable = true,
	options = {} as ComponentPageOptions,
} = {}): Promise<Opened> {
	[calls, texts, refuses, readying, asking] = [[], [], undefined, undefined, undefined];
	[words, ended, view] = [cell({ turn: 0, text: "" }), cell<string | null>(null), cell<unknown>(conversation())];
	[now, can, talking] = [READY, true, cell(false)];
	link = cell<typeof link.value>({ kind: "live" });
	rights = Object.assign(cell({ kind: "live" as const }), { granted: new Set(["read", "send"]) });
	const page = await componentPage(options);
	await setSettings({ voice: { listen: true, speak: true, language: "en" } });
	const on = { ...page, session: await newSession(page.team, "Goat") };
	answered(page, readable);
	microphone(allowed);
	await finished(on, 100);
	page.render(<Tell hears={told} />);
	await page.loaded();
	page.render(
		<div style={{ marginTop: 300, position: "relative" }}>
			<VoicePart onText={(text) => texts.push(text)} session={on.session} />
		</div>,
	);
	await page.loaded();
	return on;
}

/** The conversation as its view has it: finished answers, and the one being written. */
const conversation = (done: readonly string[] = [], partial?: string) => {
	const message = (text: string) => ({ role: "assistant", content: [{ type: "text", text }] });
	return {
		entries: done.map((text, at) => ({ id: at + 1, model: [message(text)] })),
		docs: { "pi.live": partial === undefined ? {} : { run: {}, generation: { message: message(partial) } } },
	};
};
/** The button while it is on: its name also tells the state. */
const END = /^End talking\./;
const button = (on: ComponentPage, name: string | RegExp) => on.screen.findByRole("button", { name });
const press = async (on: ComponentPage, name: string | RegExp) => on.user.click(await button(on, name));
/** A press sooner than this after the one that ended it is the second of a double click. */
const DOUBLE_CLICK = 700;
const state = () => document.querySelector<HTMLElement>("[data-live]")?.dataset.live;
const inState = (name: string | undefined) => waitFor(() => assert.equal(state(), name), { timeout: 8_000 });
const panel = () => document.querySelector("[data-live]")?.textContent ?? "";
/** Nothing to read or press but the button; a screen reader is told the state. */
const isBare = () => {
	const part = document.querySelector("[data-voice]")!;
	assert.deepEqual([part.textContent, part.querySelectorAll("button").length], [panel(), 1]);
};
const details = () => document.querySelector("[data-voice-details]")?.textContent ?? "";
/** A right click on the button. */
const about = async (on: ComponentPage) => on.user.click(document.querySelector("[data-talk]")!, "right");
const open = () => given.filter(({ readyState }) => readyState === "live").length;
const start = async (on: ComponentPage) => {
	await press(on, "Talk live");
	await inState("listening");
	assert.equal(open(), 1);
};
/** He goes on speaking, and `text` was heard. */
const speaks = async (text: string) => {
	loud(true);
	words.set({ turn: words.value.turn, text });
	await sleep(300);
};
/** He says `text`, and is silent again. */
const says = async (text: string) => {
	await speaks(text);
	loud(false);
};

it("says first that a pause sends, and opens the microphone only after Start talking", async () => {
	const on = await opened({ told: "macos" });
	await press(on, "Talk live");
	await waitFor(() =>
		assert.match(
			document.querySelector("[data-voice-details]")?.textContent ?? "",
			/When you pause, what you said is sent.*goes to the Mac Pi runs on.*model provider/,
		),
	);
	await on.user.keyboard("{Escape}");
	await waitFor(() => assert.equal(document.querySelector("[data-voice-details]"), null));
	assert.deepEqual([given.length, calls.length], [0, 0]);
	await press(on, "Talk live");
	await press(on, "Start talking");
	await inState("listening");
	assert.match(panel(), /Microphone on/);
	assert.equal((await button(on, END)).getAttribute("aria-pressed"), "true");
	await press(on, END);
	await inState(undefined);
	assert.deepEqual([open(), made("begin").length, made("end").length], [0, 1, 1]);
	await sleep(DOUBLE_CLICK);
	await start(on);
});

it("presses nothing of the page by the second click on Start talking or on End talking of the bar", async () => {
	const on = await opened({ told: "macos" });
	const Voices = ofBots(VoicePart);
	let behind = 0;
	on.render(
		<>
			<button data-behind="" onClick={() => behind++} style={{ position: "fixed", inset: 0 }} type="button">
				Decline
			</button>
			<div style={{ marginTop: 300, position: "relative" }}>
				<Voices onText={(text) => texts.push(text)} session={on.session} />
			</div>
		</>,
	);
	await on.loaded();
	const twice = async (first: Element) => {
		await sleep(700);
		const at = { bubbles: true, cancelable: true, button: 0, clientX: 200, clientY: 200, pointerType: "mouse" };
		for (const [one, detail] of [
			[first, 1],
			[document.querySelector("[data-behind]")!, 2],
		] as const) {
			one.dispatchEvent(new PointerEvent("pointerdown", { ...at, isPrimary: true }));
			one.dispatchEvent(new PointerEvent("click", { ...at, detail }));
		}
	};
	await press(on, "Talk live");
	await twice(await button(on, "Start talking"));
	await inState("listening");
	document.querySelector<HTMLElement>("[data-voice]")!.style.translate = "0 200vh";
	const bar = await waitFor(() => {
		const found = document.querySelector("[data-live-bar] button");
		assert.ok(found !== null);
		return found;
	});
	await twice(bar);
	await inState(undefined);
	assert.deepEqual([open(), behind], [0, 0]);
});

it("says that the microphone is still off until the helper is ready, and can be ended meanwhile", async () => {
	const on = await opened();
	const { promise, resolve } = Promise.withResolvers<null>();
	readying = promise;
	await press(on, "Talk live");
	await inState("starting");
	assert.equal(panel(), "Getting ready, the microphone is still off");
	assert.equal(given.length, 0);
	resolve(null);
	await inState("listening");
	assert.equal(panel(), "Microphone on, listening");
	await press(on, END);
	await inState(undefined);
	await sleep(DOUBLE_CLICK);
	const late = Promise.withResolvers<null>();
	readying = late.promise;
	await press(on, "Talk live");
	await inState("starting");
	await press(on, END);
	await inState(undefined);
	late.resolve(null);
	await on.loaded();
	assert.deepEqual([state(), open(), given.length], [undefined, 0, 1]);
});

it("doesn't say that the microphone is on while the browser still asks", async () => {
	const on = await opened();
	const { promise, resolve } = Promise.withResolvers<void>();
	asking = promise;
	await press(on, "Talk live");
	await waitFor(() => assert.equal(made("begin").length, 1));
	await on.loaded();
	view.set(conversation([], "The build"));
	await on.loaded();
	assert.equal(state(), "starting");
	assert.match(panel(), /the microphone is still off/);
	resolve();
	await waitFor(() => assert.match(panel(), /^Microphone on/));
	assert.equal(open(), 1);
});

it("sends what was said after a pause and shows no words for it, but says what couldn't be sent", async () => {
	const on = await opened();
	await start(on);
	isBare();
	await says("Check the build");
	isBare();
	await inState("sending");
	isBare();
	assert.match(
		document.querySelector<HTMLElement>("[data-talk]")!.title,
		/^End talking\. Microphone on, about to send\n/,
	);
	await inState("thinking");
	isBare();
	const [{ requestId, ...sent }] = made("submit") as [Record<string, unknown>];
	assert.deepEqual(sent, { parts: ["Check the build"], whenBusy: "steer", to: "agent" });
	assert.equal(typeof requestId, "string");
	assert.deepEqual(texts, []);
	refuses = "submit";
	words.set({ turn: words.value.turn, text: "" });
	await says("And the cart");
	await on.screen.findByRole("button", { name: "Not sent, it is in the message box" }, { timeout: 8_000 });
	assert.deepEqual([texts, open()], [["And the cart"], 1]);
});

/** What brings it into each state, once it listens. */
const STATES: Readonly<Record<string, (on: Opened) => Promise<void>>> = {
	listening: async () => speaks("Check the shop"),
	sending: async () => says("Check the shop"),
	thinking: async () => says("Check the shop"),
	speaking: async () => view.set(conversation([], "The build is green. Two jobs")),
};
for (const [name, comes] of Object.entries(STATES))
	it(`ends by one press while it is ${name}, and drops what wasn't sent`, async () => {
		const on = await opened();
		await start(on);
		await comes(on);
		await inState(name);
		await press(on, END);
		await inState(undefined);
		const [heard, sent] = [made("hear").length, made("submit").length];
		await sleep(2_000);
		assert.deepEqual([open(), texts, made("hear").length, made("submit").length], [0, [], heard, sent]);
		assert.equal(sent, name === "thinking" ? 1 : 0, "what went out can't be taken back");
		assert.equal(made("quiet").length, name === "speaking" ? 1 : 0);
		assert.equal(document.querySelector("[data-voice]")!.textContent, "", "he ended it: nothing to say");
	});

it("doesn't read an answer aloud that still came when he ended it, but the next one", async () => {
	const on = await opened();
	await start(on);
	view.set(conversation([], "The build is"));
	await inState("thinking");
	await press(on, END);
	await inState(undefined);
	await finished(on, 200);
	await sleep(500);
	assert.equal(made("speak").length, 0);
	await finished(on, 300);
	await waitFor(() => assert.equal(made("speak").length, 1));
});

for (const run of ["stopped", "failed"] as const)
	it(`reads the next answer aloud where the one he ended it during never came, its run ${run}`, async () => {
		const on = await opened();
		await start(on);
		await finished(on, 100, "busy");
		view.set(conversation([], "The build is"));
		await inState("thinking");
		await press(on, END);
		await inState(undefined);
		await finished(on, 100, run);
		await sleep(500);
		assert.equal(made("speak").length, 0);
		await finished(on, 100, "busy");
		await finished(on, 200);
		await waitFor(() => assert.equal(made("speak").length, 1));
	});

it("doesn't read the answer he ended it before, where the run before that one was stopped", async () => {
	const on = await opened();
	await finished(on, 100, "stopped");
	await start(on);
	await says("Check the shop.");
	await inState("thinking");
	// The answer from before the talk is read only where the page knew the session before it came.
	const before = made("speak").length;
	await press(on, END);
	await inState(undefined);
	await finished(on, 100, "busy");
	await finished(on, 200);
	await sleep(500);
	assert.equal(made("speak").length, before);
	await finished(on, 300);
	await waitFor(() => assert.equal(made("speak").length, before + 1));
});

it("reads the answer while it is being written, once", async () => {
	const on = await opened();
	await start(on);
	view.set(conversation([], "The build is green. Two jobs"));
	await inState("speaking");
	assert.deepEqual(made("say"), [{ text: "The build is green." }]);
	assert.equal(panel(), "Microphone on, reading the answer, not listening now");
	assert.equal(open(), 1);
	isBare();
	view.set(conversation([], "The build is green. Two jobs are at work. Nothing else"));
	view.set(conversation(["The build is green. Two jobs are at work. Nothing else."]));
	const all = () =>
		made("say")
			.map(({ text }) => text)
			.join(" ");
	await waitFor(() => assert.equal(all(), "The build is green. Two jobs are at work. Nothing else."), {
		timeout: 8_000,
	});
	// Each of the three sentences takes four seconds.
	await waitFor(() => assert.equal(state(), "listening"), { timeout: 15_000 });
	await finished(on, 200);
	assert.deepEqual([all().length, made("speak").length], [55, 0]);
	await press(on, END);
	await inState(undefined);
	await finished(on, 300);
	await waitFor(() => assert.equal(made("speak").length, 1, "read as before once the mode is over"));
});

it("tells that he can talk over it once a whole answer was read and nothing of it came back", async () => {
	const on = await opened();
	await start(on);
	// It has to know how loud the room is.
	await waitFor(() => assert.ok(made("hear").length > 0));
	view.set(conversation(["The build is green."]));
	await inState("speaking");
	assert.match(panel(), /not listening now/);
	await inState("listening");
	view.set(conversation(["The build is green.", "Two jobs are at work."]));
	await inState("speaking");
	assert.equal(panel(), "Microphone on, reading the answer, you can talk over it");
});

it("says why it ended for some seconds only, or until the next press", async () => {
	const on = await opened();
	const why = "Ended, as no sound arrived";
	const said = () => on.screen.queryByRole("button", { name: why });
	await start(on);
	ended.set("lost");
	await button(on, why);
	ended.set(null);
	await start(on);
	assert.equal(said(), null);
	ended.set("lost");
	await button(on, why);
	await sleep(5_000);
	assert.notEqual(said(), null);
	await waitFor(() => assert.equal(said(), null), { timeout: 6_000 });
	await button(on, "Talk live");
});

it("says why it ended, with the microphone off, and records where it can't talk live", async () => {
	const on = await opened();
	await start(on);
	await speaks("Check the");
	ended.set("lost");
	await button(on, "Ended, as no sound arrived");
	assert.deepEqual([open(), state(), texts, made("submit")], [0, undefined, ["Check the"], []]);
	ended.set(null);
	refuses = "begin";
	await press(on, "Talk live");
	await button(on, "Talking live failed. The button records now.");
	assert.equal(open(), 0);
	await button(on, "Talk");
	const tells = async () => {
		await about(on);
		await waitFor(() =>
			assert.match(
				document.querySelector("[data-voice-details]")?.textContent ?? "",
				/the button records for now. Opening the chat again checks once more/,
			),
		);
		await on.user.keyboard("{Escape}");
		await waitFor(() => assert.equal(document.querySelector("[data-voice-details]"), null));
	};
	await tells();
	// Also after a recording, which clears the line beside the button.
	await press(on, "Talk");
	await press(on, "Discard");
	await button(on, "Talk");
	await tells();
});

it("says that it failed when the page has lost its hold of the live mode, and records until it is back", async () => {
	const on = await opened();
	await button(on, "Talk live");
	link.set({ kind: "failed", cause: { kind: "broken", error: new Error("broken on purpose") } });
	await on.loaded();
	await press(on, "Talk live");
	await button(on, "Talking live failed. The button records now.");
	await button(on, "Talk");
	assert.deepEqual([state(), open(), made("begin")], [undefined, 0, []]);
	link.set({ kind: "live" });
	await button(on, "Talk live");
	await button(on, "Talking live failed.");
	assert.doesNotMatch(document.querySelector("[data-voice]")?.textContent ?? "", /records/);
	await start(on);
});

it("doesn't say that the button records once it talks live again on the way back to the chat", async () => {
	const on = await opened();
	refuses = "begin";
	await press(on, "Talk live");
	await button(on, "Talking live failed. The button records now.");
	refuses = undefined;
	on.render(<p>Elsewhere</p>);
	await on.loaded();
	on.render(
		<div style={{ marginTop: 300, position: "relative" }}>
			<VoicePart onText={(text) => texts.push(text)} session={on.session} />
		</div>,
	);
	await button(on, "Talk live");
	await button(on, "Talking live failed.");
	assert.doesNotMatch(document.querySelector("[data-voice]")?.textContent ?? "", /records/);
	await start(on);
});

it("says that it failed when the browser gives no sound", async () => {
	const on = await opened();
	const { AudioContext } = globalThis;
	globalThis.AudioContext = class {
		constructor() {
			throw new DOMException("No sound here", "NotSupportedError");
		}
	} as unknown as typeof AudioContext;
	try {
		await press(on, "Talk live");
		await button(on, "Talking live failed. The button records now.");
		await button(on, "Talk");
		assert.deepEqual([state(), open(), made("begin")], [undefined, 0, []]);
	} finally {
		globalThis.AudioContext = AudioContext;
	}
});

it("still says why it ended once its place is back on the page, for that session alone", async () => {
	const on = await opened();
	const other = await newSession(on.team, "Sheep");
	const why = "Ended, as something here changed";
	const part = (session: SessionId) => (
		<div style={{ marginTop: 300, position: "relative" }}>
			<VoicePart onText={(text) => texts.push(text)} session={session} />
		</div>
	);
	await start(on);
	on.render(<p>Elsewhere</p>);
	await waitFor(() => assert.equal(open(), 0));
	on.render(part(other));
	await button(on, "Talk");
	assert.equal(on.screen.queryByRole("button", { name: why }), null);
	on.render(part(on.session));
	await button(on, why);
	await start(on);
	await press(on, END);
	await button(on, "Talk live");
	assert.equal(on.screen.queryByRole("button", { name: why }), null);
});

it("doesn't say again why it ended on the way back to the chat while listening and speaking are off", async () => {
	const on = await opened();
	await start(on);
	now = { ...READY, listen: "off", speak: "off" };
	await setSettings({ voice: { listen: false, speak: false } });
	await on.screen.findByText("Ended, as something here changed");
	on.render(<p>Elsewhere</p>);
	await on.loaded();
	on.render(<VoicePart onText={(text) => texts.push(text)} session={on.session} />);
	await on.loaded();
	assert.equal(document.querySelector("[data-voice]"), null);
});

it("warns of nothing when it is left before the settings are read", async () => {
	const on = await opened({ readable: false });
	await button(on, "Talk live");
	on.render(<p>Elsewhere</p>);
	await on.loaded();
});

const UNSEEN: Readonly<Record<string, (on: Opened) => Promise<void> | void>> = {
	"listening is turned off": async () => {
		now = { ...READY, listen: "off" };
		await setSettings({ voice: { listen: false } });
	},
	"listening and speaking are turned off": async () => {
		now = { ...READY, listen: "off", speak: "off" };
		await setSettings({ voice: { listen: false, speak: false } });
	},
	"the language has no model": async () => {
		now = { ...READY, language: "vi", listen: "no-model" };
		await setSettings({ voice: { language: "vi" } });
	},
	"this Mac can't talk live in the new language": async () => {
		now = { ...READY, language: "vi" };
		can = false;
		await setSettings({ voice: { language: "vi" } });
	},
	"the reader may not send any more": () => {
		rights.granted = new Set(["read"]);
		rights.set({ kind: "live" });
	},
	"its place on the page is hidden": () => {
		document.querySelector<HTMLElement>("[data-voice]")!.parentElement!.style.display = "none";
	},
};
for (const [why, happens] of Object.entries(UNSEEN))
	it(`ends at once, unsent, when ${why}`, async () => {
		const on = await opened();
		await start(on);
		await says("Check the shop.");
		await inState("sending");
		await happens(on);
		await waitFor(() => assert.equal(open(), 0), { timeout: 900 });
		const heard = made("hear").length;
		// The microphone goes off first, and the page is drawn again just after.
		await waitFor(
			() => {
				assert.equal(state(), undefined);
				assert.match(document.querySelector("[data-voice]")?.textContent ?? "", /Ended, as something here changed/);
			},
			{ timeout: 500 },
		);
		await sleep(1_500);
		assert.deepEqual([made("hear").length, made("submit"), texts], [heard, [], ["Check the shop."]]);
	});

it("ends at once, unsent, when the reader changes the spoken language beside the microphone", async () => {
	const on = await opened({ options: { as: "owner" } });
	await start(on);
	await says("Check the shop.");
	await inState("sending");
	await about(on);
	await on.screen.findByText("For everyone in Global. A change ends talking live.");
	now = { ...READY, language: "vi" };
	await press(on, "Vietnamese");
	await waitFor(() => assert.equal(open(), 0), { timeout: 2_000 });
	await inState(undefined);
	await waitFor(async () => assert.equal((await button(on, "Vietnamese")).ariaPressed, "true"));
	await sleep(1_500);
	assert.deepEqual([made("submit"), texts], [[], ["Check the shop."]]);
});

it("puts the words into the message box when another page takes over, also those that come with the end", async () => {
	const on = await opened();
	await start(on);
	await speaks("Check the");
	words.set({ turn: 0, text: "Check the shop" });
	ended.set("taken");
	await button(on, "Ended, as you started it elsewhere");
	assert.deepEqual([open(), texts, made("submit")], [0, ["Check the shop"], []]);
});

it("reads nothing aloud while the reader talks live on another page, and stops what it was reading", async () => {
	const on = await opened();
	const reads = () => document.querySelector("[data-speaking]") !== null;
	await finished(on, 200);
	await waitFor(() => assert.ok(reads()));
	talking.set(true);
	await waitFor(() => assert.ok(!reads()));
	assert.equal(made("speak").length, 1);
	await finished(on, 300);
	await sleep(300);
	assert.deepEqual([made("speak").length, reads()], [1, false]);
	talking.set(false);
	await finished(on, 400);
	await waitFor(() => assert.equal(made("speak").length, 2));
});

const bar = () => document.querySelector<HTMLElement>("[data-live-bar]");
const OUT_OF_VIEW: Readonly<Record<string, () => () => void>> = {
	"the page is scrolled": () => {
		document.body.style.paddingBottom = "3000px";
		window.scrollTo(0, 2_000);
		return () => window.scrollTo(0, 0);
	},
	"an on-screen keyboard covers it and the page keeps its size": () => {
		const seen = { offsetLeft: 0, offsetTop: 40, width: innerWidth, height: 120 };
		Object.defineProperty(window, "visualViewport", { configurable: true, value: seen });
		return () => Reflect.deleteProperty(window, "visualViewport");
	},
	"a small window leaves no room for it": () => {
		const { style } = document.querySelector<HTMLElement>("[data-voice]")!.parentElement!;
		Object.assign(style, { height: "0", overflow: "hidden" });
		return () => Object.assign(style, { height: "", overflow: "" });
	},
};
for (const [why, happens] of Object.entries(OUT_OF_VIEW))
	it(`goes on when ${why}, with a bar that shows the microphone and ends it`, async () => {
		const on = await opened();
		await start(on);
		assert.equal(bar(), null);
		const back = happens();
		await waitFor(() => assert.match(bar()?.textContent ?? "", /Microphone on/));
		const { offsetTop, height } = visualViewport!;
		await waitFor(() => {
			const { top, bottom } = bar()!.getBoundingClientRect();
			assert.ok(top >= offsetTop && bottom <= offsetTop + height, "in what is seen of the window");
		});
		await sleep(800);
		assert.deepEqual([open(), state()], [1, "listening"]);
		back();
		await waitFor(() => assert.equal(bar(), null));
		assert.equal(open(), 1);
		happens();
		await waitFor(() => assert.notEqual(bar(), null));
		await on.user.click(bar()!.querySelector("button")!);
		await waitFor(() => assert.deepEqual([open(), state()], [0, undefined]));
	});

it("tells its details by a right click also while it is on, and names Hex only for a talk that began with it", async () => {
	const on = await opened();
	await about(on);
	await waitFor(() => assert.match(details(), /Press to talk freely/));
	await on.user.keyboard("{Escape}");
	await waitFor(() => assert.equal(details(), ""));
	await start(on);
	await about(on);
	await waitFor(() => assert.match(details(), /Press to talk freely.*It isn't kept/));
	now = { ...READY, hex: true };
	await setHex(true);
	await sleep(1_500);
	assert.match(details(), /Press to talk freely.*It isn't kept/);
	assert.doesNotMatch(details(), /Hex|Start talking/);
	await on.user.keyboard("{Escape}");
	assert.deepEqual([open(), state()], [1, "listening"]);
	await press(on, END);
	await waitFor(() => assert.deepEqual([open(), state()], [0, undefined]));
	// The next one has it, and says so first.
	await about(on);
	await waitFor(() => assert.match(details(), /so does Hex.*Start talking/));
	await setHex(false);
});

it("tells its details by the up arrow, and by a held finger only while it is off", async () => {
	const on = await opened();
	const closed = async () => {
		await on.user.keyboard("{Escape}");
		await waitFor(() => assert.equal(details(), ""));
	};
	const talk = () => document.querySelector<HTMLElement>("[data-talk]")!;
	/** A finger on the button for `ms`, and the click a browser makes of it. */
	const finger = async (ms: number) => {
		const at = { bubbles: true, cancelable: true, button: 0, isPrimary: true, pointerType: "touch" };
		talk().dispatchEvent(new PointerEvent("pointerdown", at));
		await sleep(ms);
		talk().dispatchEvent(new PointerEvent("pointerup", at));
		talk().dispatchEvent(new PointerEvent("click", { ...at, detail: 1 }));
	};
	talk().focus();
	await on.user.keyboard("{ArrowUp}");
	await waitFor(() => assert.match(details(), /Press to talk freely/));
	await closed();
	await finger(700);
	await waitFor(() => assert.match(details(), /Press to talk freely/));
	await closed();
	assert.deepEqual([given.length, state()], [0, undefined]);
	// A key after it is a press like any other.
	talk().focus();
	await on.user.keyboard("{Enter}");
	await inState("listening");
	await finger(700);
	await inState(undefined);
	assert.deepEqual([open(), details()], [0, ""]);
});

for (const reduced of [false, true])
	it(`${reduced ? "stands still where motion is reduced" : "moves with how loud the microphone is"}, in a shape of its own for each state`, async (test) => {
		const media = window.matchMedia;
		test.after(() => {
			window.matchMedia = media;
		});
		window.matchMedia = (query) =>
			query.includes("reduced-motion") ? ({ matches: reduced } as MediaQueryList) : media.call(window, query);
		let ready = () => {};
		const on = await opened();
		readying = new Promise((go) => {
			ready = () => go(null);
		});
		const bars = () =>
			[...document.querySelectorAll<SVGLineElement>("[data-wave] line")].map((bar) => bar.style.transform);
		const middle = () => Number(/scaleY\((.+)\)/.exec(bars()[2]!)![1]);
		const shapes = new Set<string>();
		const seen = async (name: string) => {
			assert.equal(document.querySelector<HTMLElement>("[data-wave]")?.dataset.wave, name);
			// Drawn just after the state is told.
			await sleep(50);
			const before = bars().join();
			shapes.add(before);
			await sleep(150);
			// What was read or sent may be over by then.
			if (state() === name) assert.equal(bars().join() === before, reduced, name);
		};
		await press(on, "Talk live");
		await inState("starting");
		await seen("starting");
		ready();
		await inState("listening");
		await seen("listening");
		const low = middle();
		loud(true);
		if (reduced) await sleep(500);
		else await waitFor(() => assert.ok(middle() > low + 0.2, `${low} ${middle()}`));
		if (reduced) assert.equal(middle(), low);
		loud(false);
		if (!reduced) await waitFor(() => assert.ok(middle() < low + 0.15, `${low} ${middle()}`));
		await says("Check the shop.");
		await inState("sending");
		await seen("sending");
		await inState("thinking");
		await seen("thinking");
		view.set(conversation(["The build is green."]));
		await inState("speaking");
		await seen("speaking");
		assert.equal(shapes.size, 5);
		await press(on, END);
	});

it("stays ended after a double click, and starts again with a later press", async () => {
	const on = await opened();
	await start(on);
	const talk = document.querySelector<HTMLElement>("[data-talk]")!;
	await on.user.click(talk);
	await on.user.click(talk);
	await sleep(DOUBLE_CLICK);
	assert.deepEqual([state(), open()], [undefined, 0]);
	await start(on);
	await press(on, END);
});

it("ends when a dialog covers the page, so that nothing there could end it", async () => {
	const on = await opened();
	await start(on);
	const dialog = document.body.appendChild(document.createElement("dialog"));
	dialog.showModal();
	await waitFor(() => assert.deepEqual([open(), state()], [0, undefined]), { timeout: 2_000 });
	dialog.remove();
});

it("ends at once, unsent, when the session is left", async () => {
	const on = await opened();
	await start(on);
	await says("Check the shop.");
	await inState("sending");
	on.render(<p>Elsewhere</p>);
	await waitFor(() => assert.equal(open(), 0), { timeout: 900 });
	const heard = made("hear").length;
	await sleep(1_500);
	assert.deepEqual([made("hear").length, made("submit")], [heard, []]);
});

it("doesn't open the microphone when listening is turned off while it gets ready", async () => {
	const on = await opened();
	const ready = Promise.withResolvers<null>();
	readying = ready.promise;
	await press(on, "Talk live");
	await inState("starting");
	now = { ...READY, listen: "off" };
	await setSettings({ voice: { listen: false } });
	await inState(undefined);
	ready.resolve(null);
	await sleep(300);
	assert.deepEqual([open(), made("hear")], [0, []]);
});

it("says that the microphone isn't allowed", async () => {
	const on = await opened({ allowed: false });
	await press(on, "Talk live");
	await button(on, "Microphone not allowed");
	assert.deepEqual([state(), made("end").length], [undefined, 1]);
	await button(on, "Talk live");
});

it("speaks Vietnamese", async () => {
	const on = await opened({
		options: { language: "vi", expectErrors: "most texts here have no Vietnamese, and each is told" },
	});
	await press(on, "Nói chuyện trực tiếp");
	await inState("listening");
	assert.equal(panel(), "Micro đang bật, đang nghe");
	view.set(conversation(["Bản dựng ổn."]));
	await inState("speaking");
	assert.equal(panel(), "Micro đang bật, đang đọc câu trả lời, tạm không nghe");
	await press(on, /^Kết thúc nói chuyện\. Micro đang bật/);
	await inState(undefined);
});

it("makes even pieces of a tenth of a second of whatever the browser gives", () => {
	for (const rate of [16_000, 44_100, 48_000]) {
		const pieces: Float32Array[] = [];
		const hear = piecesOf(rate, (piece) => pieces.push(piece));
		for (let at = 0; at < rate; at += 2_048) hear(new Float32Array(Math.min(2_048, rate - at)).fill(0.25));
		assert.equal(pieces.length, 10, String(rate));
		assert.ok(pieces.every((piece) => piece.length === RATE / 10 && piece.every((one) => one === 0.25)));
	}
});
