// The turns of the live mode, driven by pieces of sound: a tenth of a second each is its only clock.
import assert from "node:assert/strict";
import { beforeEach, it } from "node:test";
import { type Answer, CANCEL_MS, LiveMode, PAUSE_MS, PIECE_MS, type Ports, SILENCE_MS } from "../live-mode.ts";

const ANSWER = "The build is green. Two jobs run in the Shop project. One question waits for you about the cart.";
const PAUSE = PAUSE_MS / PIECE_MS;
const CANCEL = CANCEL_MS / PIECE_MS;

let mode: LiveMode;
let sent: string[];
let box: string[];
let heardBy: ("sound" | "silence")[];
let spoken: string[];
let stopped: number;
let ended: (string | undefined)[];
/** What the recognizer says at the next close; the words told last without one. */
let closes: (string | Promise<string>)[];
let words: string;
let closed: number;
let hex: (() => Promise<string | null>) | undefined;
let sendFails: boolean;
/** Ends the sentence that plays now. */
let playedOut: (() => void) | undefined;
let playedLevel: number;

const settle = async () => {
	for (let turn = 0; turn < 20; turn++) await Promise.resolve();
};
/** `count` pieces of one level. */
const pieces = async (count: number, level: number | (() => number)) => {
	for (let at = 0; at < count; at++) {
		mode.piece(new Float32Array(1_600).fill(typeof level === "number" ? level : level()));
		await settle();
	}
};
const quiet = (count: number) => pieces(count, 0.001);
const loud = (count: number) => pieces(count, 0.1);
const hears = (text: string) => {
	words = text;
	mode.heard({ turn: closed, text });
};
const says = async (text: string) => {
	await loud(5);
	hears(text);
	await loud(2);
};
const NEW: Answer = { id: 0, partial: undefined, done: undefined, busy: false };
const make = (over: Partial<ConstructorParameters<typeof LiveMode>[1]> = {}, before = NEW) => {
	const ports: Ports = {
		hear: (sound) => void heardBy.push(sound.some((sample) => sample !== 0) ? "sound" : "silence"),
		close: async () => {
			const text = await (closes.shift() ?? words);
			const turn = closed++;
			hears("");
			return { turn, text };
		},
		hex: () => hex!(),
		say: async (text) => {
			spoken.push(text);
			return new Uint8Array(1);
		},
		play: () =>
			new Promise<void>((resolve) => {
				playedOut = () => {
					playedOut = undefined;
					resolve();
				};
			}),
		playing: () => playedLevel,
		quiet: () => {
			stopped++;
			playedOut?.();
		},
		send: async (text) => {
			if (sendFails) throw new Error("refused");
			sent.push(text);
		},
		box: (text) => void box.push(text),
		changed: () => {},
		ended: (why) => void ended.push(why),
	};
	const made = new LiveMode(ports, { language: "en", speaks: true, hex: hex !== undefined, ...over });
	made.answer(before);
	return made;
};
beforeEach(() => {
	[sent, box, heardBy, spoken, ended, closes] = [[], [], [], [], [], []];
	closed = 0;
	[words, stopped, hex, sendFails, playedOut, playedLevel] = ["", 0, undefined, false, undefined, 0.1];
	mode = make();
});
/** Reads the answer aloud to its end while the microphone hears `level`. */
const readOut = async (text: string, level: number) => {
	mode.answer({ id: ++answers, partial: undefined, done: text, busy: false });
	await settle();
	for (let sentence = 0; sentence < 10; sentence++) {
		await quiet(1);
		if (playedOut === undefined) break;
		await pieces(12, level);
		playedOut?.();
		await settle();
	}
	await quiet(15);
};
let answers = 0;

it("shows the words, and sends them once after a pause and a second to cancel", async () => {
	await quiet(5);
	await says("Check the build");
	assert.deepEqual([mode.shown.live, mode.shown.words], ["listening", "Check the build"]);
	await quiet(PAUSE - 1);
	assert.equal(mode.shown.live, "listening");
	await quiet(1);
	assert.deepEqual([mode.shown.live, mode.shown.words], ["sending", "Check the build"]);
	await quiet(CANCEL - 1);
	assert.deepEqual(sent, []);
	await quiet(1);
	assert.deepEqual([sent, mode.shown.live, mode.shown.words], [["Check the build"], "thinking", ""]);
	await quiet(50);
	assert.deepEqual([sent, box], [["Check the build"], []]);
});

it("sends nothing when he goes on in that second: his words join the same turn", async () => {
	await says("Check the build");
	await quiet(PAUSE + 5);
	assert.equal(mode.shown.live, "sending");
	await loud(2);
	assert.equal(mode.shown.live, "listening");
	hears("of the shop");
	assert.equal(mode.shown.words, "Check the build of the shop");
	await loud(3);
	await quiet(PAUSE + CANCEL);
	assert.deepEqual(sent, ["Check the build of the shop"]);
});

it("waits when he begins to speak at the very end of that second", async () => {
	await says("Check the build");
	await quiet(PAUSE + CANCEL - 1);
	await loud(1);
	assert.deepEqual([sent, mode.shown.live], [[], "sending"]);
	await loud(1);
	assert.deepEqual([sent, mode.shown.live], [[], "listening"]);
	await quiet(PAUSE + CANCEL);
	assert.deepEqual(sent, ["Check the build"], "and a cough alone only puts it off");
});

it("joins the turn also when macOS is late with the first part", async () => {
	const { promise, resolve } = Promise.withResolvers<string>();
	closes = [promise];
	await says("Check the bill");
	await quiet(PAUSE + CANCEL + 5);
	assert.deepEqual(sent, [], "nothing goes before its last text is there");
	await loud(3);
	resolve("Check the build");
	await settle();
	hears("of the shop");
	await quiet(PAUSE + CANCEL);
	assert.deepEqual(sent, ["Check the build of the shop"]);
});

it("drops what wasn't sent when the reader ends it, also a last text that comes late", async () => {
	await says("Check the build");
	await quiet(PAUSE + CANCEL - 1);
	assert.equal(mode.shown.live, "sending");
	mode.drop();
	await quiet(40);
	assert.deepEqual([sent, box, ended], [[], [], []]);
	mode = make();
	await says("Half a sen");
	mode.drop();
	mode.end();
	const { promise, resolve } = Promise.withResolvers<string>();
	closes = [promise];
	mode = make();
	await says("And the shop");
	await quiet(PAUSE + 1);
	mode.drop();
	resolve("And the shop");
	await settle();
	await quiet(40);
	assert.deepEqual([sent, box, ended], [[], [], []]);
});

it("can't take back what was sent when the reader ends it", async () => {
	await says("Check the build");
	await quiet(PAUSE + CANCEL);
	assert.deepEqual(sent, ["Check the build"]);
	mode.drop();
	assert.deepEqual([sent, box], [["Check the build"], []]);
});

it("stops the reading when the reader ends it, and reads no more", async () => {
	mode.answer({ id: 1, partial: undefined, done: ANSWER, busy: false });
	await quiet(1);
	assert.equal(mode.shown.live, "speaking");
	const before = spoken.length;
	mode.drop();
	await quiet(5);
	mode.answer({ id: 2, partial: undefined, done: "One more.", busy: false });
	await quiet(5);
	assert.deepEqual([stopped, spoken.length], [1, before]);
});

it("puts the text into the box when it can't be sent, or the mode ends before it is", async () => {
	sendFails = true;
	await says("Check the build");
	await quiet(PAUSE + CANCEL);
	assert.deepEqual([sent, box, mode.shown.note], [[], ["Check the build"], "notSent"]);
	await says("Half a sen");
	mode.end();
	mode.end();
	assert.deepEqual([box, ended], [["Check the build", "Half a sen"], [undefined]]);
	await loud(3);
	assert.equal(ended.length, 1);
});

it("takes Hex's text only within that second", async () => {
	hex = async () => "Check the build, Goat.";
	mode = make();
	await says("Check the build goat");
	await quiet(PAUSE);
	assert.equal(mode.shown.words, "Check the build, Goat.");
	await quiet(CANCEL);
	const late = Promise.withResolvers<string | null>();
	hex = () => late.promise;
	await says("And the shop");
	await quiet(PAUSE + CANCEL);
	late.resolve("And the Shop!");
	await settle();
	hex = async () => null;
	await says("Third");
	await quiet(PAUSE + CANCEL);
	assert.deepEqual(sent, ["Check the build, Goat.", "And the shop", "Third"]);
});

it("reads the answer sentence by sentence while it is still being written, once", async () => {
	mode.answer({ id: 1, partial: "The build is gre", done: undefined, busy: true });
	await quiet(2);
	assert.deepEqual([spoken, mode.shown.live], [[], "thinking"]);
	mode.answer({ id: 1, partial: "The build is green. Two jobs", done: undefined, busy: true });
	await quiet(1);
	assert.deepEqual([spoken, mode.shown.live], [["The build is green."], "speaking"]);
	mode.answer({ id: 2, partial: undefined, done: "The build is green. Two jobs run.", busy: false });
	await quiet(1);
	playedOut!();
	await quiet(2);
	assert.deepEqual(spoken, ["The build is green.", "Two jobs run."]);
	playedOut!();
	await quiet(20);
	assert.deepEqual([spoken.length, mode.shown.live], [2, "listening"]);
});

it("doesn't listen while it reads as long as nothing shows that the echo is removed", async () => {
	mode.answer({ id: 1, partial: undefined, done: ANSWER, busy: false });
	await quiet(1);
	assert.equal(mode.shown.over, false);
	heardBy = [];
	await pieces(20, 0.05);
	assert.deepEqual([...new Set(heardBy)], ["silence"]);
	assert.equal(mode.shown.live, "speaking");
	mode.interrupt();
	assert.deepEqual([mode.shown.live, stopped], ["listening", 1]);
	await quiet(5);
	heardBy = [];
	await says("Shop");
	await quiet(PAUSE + CANCEL);
	assert.ok(heardBy.includes("sound"));
	assert.deepEqual([sent, spoken.length <= 2], [["Shop"], true], "a word of the answer is his once it is quiet");
});

it("lets him talk over it once a whole reading left the microphone quiet, and goes quiet then", async () => {
	await quiet(10);
	await readOut(ANSWER, 0.05);
	assert.equal(mode.shown.over, false, "it heard itself");
	await readOut(ANSWER, 0.0015);
	assert.equal(mode.shown.over, true);
	mode.answer({ id: ++answers, partial: undefined, done: ANSWER, busy: false });
	await quiet(10);
	heardBy = [];
	const before = stopped;
	let turn = 0;
	playedLevel = 0.1;
	await pieces(6, () => (turn++ % 3 === 0 ? 0.02 : 0.1));
	hears("Stop and open a new ticket");
	await loud(1);
	assert.deepEqual([stopped, mode.shown.live], [before + 1, "listening"]);
	assert.ok(heardBy.every((one) => one === "sound"));
	await quiet(PAUSE + CANCEL);
	assert.deepEqual([sent, box], [["Stop and open a new ticket"], []]);
});

it("lets him talk over it after two seconds read into a quiet microphone, also while the answer is still written", async () => {
	const reads = async (count: number) => {
		mode = make();
		await quiet(10);
		mode.answer({ id: 1, partial: "The build is green. Two jobs", done: undefined, busy: true });
		await quiet(1);
		await quiet(count);
		playedOut!();
		await quiet(2);
		return mode.shown.over;
	};
	assert.deepEqual([await reads(15), await reads(25)], [false, true]);
});

/** The microphone hears what is played, as loud and as quiet as it is. */
const echo = async () => {
	const levels = [0.1, 0.3, 0.02, 0.2, 0.01, 0.25, 0.15, 0.01, 0.3, 0.05];
	for (const level of [...levels, ...levels]) {
		playedLevel = level;
		await pieces(1, level * 0.3 + 0.001);
	}
};

it("never sends its own voice: what matches is dropped, what is in doubt stays in the box", async () => {
	await quiet(10);
	await readOut(ANSWER, 0.0015);
	assert.equal(mode.shown.over, true);
	mode.answer({ id: ++answers, partial: undefined, done: ANSWER, busy: false });
	await quiet(1);
	await echo();
	hears("the build is green");
	playedLevel = 0;
	await quiet(PAUSE + CANCEL + 5);
	assert.deepEqual([sent, box, mode.shown.over], [[], [], false], "and it stops listening while it reads");
	playedLevel = 0.1;
	mode = make();
	await quiet(10);
	await readOut(ANSWER, 0.0015);
	mode.answer({ id: ++answers, partial: undefined, done: ANSWER, busy: false });
	await quiet(1);
	await loud(10);
	hears("build is green stop please now go away");
	await quiet(PAUSE + CANCEL + 5);
	assert.deepEqual([sent, box], [[], ["build is green stop please now go away"]]);
	assert.equal(mode.shown.note, "unsure");
});

it("takes misheard words for its own when the microphone follows what is played", async () => {
	await quiet(10);
	await readOut(ANSWER, 0.0015);
	mode.answer({ id: ++answers, partial: undefined, done: ANSWER, busy: false });
	await quiet(1);
	await echo();
	hears("zoo and high high and high");
	await quiet(1);
	assert.equal(stopped, 0, "it isn't him");
	playedLevel = 0;
	await quiet(PAUSE + CANCEL + 5);
	assert.deepEqual([sent, mode.shown.over], [[], false]);
	assert.deepEqual(box, ["zoo and high high and high"]);
});

it("doesn't begin to read into his words", async () => {
	await says("Check the");
	mode.answer({ id: 1, partial: undefined, done: ANSWER, busy: false });
	await loud(3);
	assert.equal(playedOut, undefined);
	mode.answer({ id: 1, partial: undefined, done: ANSWER, busy: false });
	await quiet(PAUSE + CANCEL + 2);
	assert.deepEqual(sent, ["Check the"]);
	assert.notEqual(playedOut, undefined);
});

it("ends by itself after a long silence, but not while an answer is written or read", async () => {
	const long = SILENCE_MS / PIECE_MS;
	mode.answer({ id: 1, partial: "The", done: undefined, busy: true });
	await quiet(long + 5);
	assert.deepEqual(ended, []);
	mode.answer({ id: 1, partial: undefined, done: undefined, busy: false });
	await quiet(long);
	assert.deepEqual(ended, ["silence"]);
});

it("hears him over a steady noise", async () => {
	await pieces(40, 0.03);
	await pieces(5, 0.2);
	hears("Check the build");
	await pieces(PAUSE + CANCEL, 0.03);
	assert.deepEqual(sent, ["Check the build"]);
});

it("doesn't cut him off when he is already speaking as it starts", async () => {
	await loud(3);
	hears("Check");
	await loud(20);
	assert.deepEqual([mode.shown.live, sent], ["listening", []]);
	hears("Check the build");
	await quiet(PAUSE + CANCEL);
	assert.deepEqual(sent, ["Check the build"]);
});

it("doesn't take late news of a turn that is over for new words", async () => {
	await says("Check the build");
	await quiet(PAUSE + CANCEL);
	mode.heard({ turn: 0, text: "Check the build" });
	assert.equal(mode.shown.words, "");
	await quiet(PAUSE + CANCEL);
	assert.deepEqual([sent, mode.shown.words], [["Check the build"], ""]);
});

it("doesn't read an answer that was there before it started", async () => {
	mode = make({}, { id: 7, partial: undefined, done: ANSWER, busy: false });
	mode.answer({ id: 7, partial: undefined, done: ANSWER, busy: false });
	await quiet(3);
	assert.deepEqual(spoken, []);
	mode.answer({ id: 9, partial: undefined, done: "Yes.", busy: false });
	await quiet(3);
	assert.deepEqual(spoken, ["Yes."]);
});

it("keeps what he says in the answer's own words, where nothing came back of what was read", async () => {
	await quiet(10);
	await readOut(ANSWER, 0.0015);
	assert.equal(mode.shown.over, true);
	mode.answer({ id: ++answers, partial: undefined, done: ANSWER, busy: false });
	await quiet(1);
	await loud(10);
	hears("the build is green");
	await quiet(PAUSE + CANCEL + 5);
	assert.deepEqual([sent, box, mode.shown.note], [[], ["the build is green"], "unsure"]);
});
