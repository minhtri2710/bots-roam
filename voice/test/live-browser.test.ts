// The live mode in a real browser whose fake microphone says a sentence made with `say`, heard and read by macOS on a real
// server, with a test model. Runs when asked, on a Mac:
// PI_ROAM_BROWSER_TESTS=1 CHROMIUM=<chromium> CHROMIUM_BIN=voice/test/chromium.sh node --test voice/test/live-browser.test.ts
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, readFile, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	type PiRoamPrincipal,
	Question,
	type SessionId,
	sessionOf,
	until,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { makeThing, makeWorkspace, OneThing, RequestOutcomeOf, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionControl, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	agentAsks,
	BROWSER_SKIP,
	DESKTOP,
	ids,
	type OpenedPage,
	openPage,
	owner,
	PHONE,
	SHOTS,
	TEST_MODEL_PROVIDER,
	testModelProvider,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import { CoordinatorKind, SettingsKind } from "../../contract.ts";
import { LiveVoice } from "../live-contract.ts";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const FAKE = process.env.CHROMIUM_BIN?.endsWith("voice/test/chromium.sh") && process.env.CHROMIUM !== undefined;
const SKIP =
	BROWSER_SKIP ||
	(process.platform !== "darwin" ? "needs macOS" : FAKE ? false : "CHROMIUM_BIN isn't voice/test/chromium.sh");
const ANSWER = "Everything there is green. Two jobs are still at work. Nothing else needs you today.";

let folder: string;
let p: OpenedPage;
let session: SessionId;
let path: string;
let other: string;
const asServer = <A>(act: (ctx: Ctx<PiRoamPrincipal>) => Promise<A>) => p.server.host.root(act, context);
const answers = () =>
	asServer(async (ctx) => (await (await ctx.get(SessionControl, { session })).answer({ entries: 20 }, ctx)).answers);
/** The live helpers this test's server runs, in this process. */
const helpers = () =>
	execFileSync("/bin/ps", ["-axo", "ppid=,args="], { encoding: "utf8" })
		.split("\n")
		.filter((line) => /\/live-[0-9a-f]{16} /.test(line) && Number.parseInt(line, 10) === process.pid);

before(async () => {
	if (SKIP) return;
	folder = await realpath(await mkdtemp(join(tmpdir(), "bots-live-page-")));
	const said = join(folder, "said.wav");
	const args = [
		"-v",
		"Samantha",
		"-o",
		said,
		"--data-format=LEI16@48000",
		"--",
		"Please check the build of the shop.",
	];
	// macOS's `say` now and then never ends; here it only makes the recording.
	for (let tries = 1; ; tries++)
		try {
			execFileSync("/usr/bin/say", args, { timeout: 10_000, killSignal: "SIGKILL" });
			break;
		} catch (error) {
			if ((error as { code?: string }).code !== "ETIMEDOUT" || tries === 5) throw error;
		}
	process.env.SAID = said;
	p = await openPage({ plugins: [ROOT, TEST_MODEL_PROVIDER], as: owner, viewport: DESKTOP }, context);
	const by = { kind: "person", person: p.as.person } as const;
	const pi = await asServer(async (ctx) => (await ctx.get(Things, {})).pi({}, ctx));
	const provider = await testModelProvider(
		p.server,
		{ workspace: pi, by: p.as, script: Array.from({ length: 8 }, () => ANSWER) },
		context,
	);
	const goat = await asServer(async (ctx) => {
		const things = await ctx.get(Things, {});
		const input = { model: { provider, model: ids.model("faux-1"), thinking: "off" } } as const;
		const args = { workspace: pi, name: "Goat's", input, by };
		session = sessionOf((await makeWorkspace(things, SessionWorkspace, args, ctx)).workspace);
		return (await makeThing(things, CoordinatorKind, { workspace: pi, name: "Goat", input: {}, by }, ctx)).thing;
	});
	const settings = await asServer(async (ctx) =>
		until((await ctx.get(OneThing, { kind: SettingsKind.name })).thing, (id) => id !== "", within("settings", ctx)),
	);
	await (await p.server.client(p.as, context)).root(async (ctx) => {
		const held = await ctx.get(SettingsKind.contract, { workspace: pi, thing: settings as never });
		await withTicks(held, "edit")!.set({ voice: { listen: true, speak: true, language: "en" } }, ctx);
		const coordinator = await ctx.get(CoordinatorKind.contract, { workspace: pi, thing: goat });
		await withTicks(coordinator, "edit")!.takeOn({ session }, ctx);
	}, context);
	path = `/w/${pi}/${session}`;
	other = await asServer(async (ctx) => {
		const args = { workspace: pi, name: "Notes", input: {}, by };
		return `/w/${pi}/${sessionOf((await makeWorkspace(await ctx.get(Things, {}), SessionWorkspace, args, ctx)).workspace)}`;
	});
	await mkdir(SHOTS, { recursive: true });
});
after(async () => {
	await p?.close(context);
	if (folder !== undefined) await rm(folder, { recursive: true, force: true });
});

it(
	"hears, sends after a pause, reads the answer, and ends with the button",
	{ skip: SKIP, timeout: 110_000 },
	async () => {
		const { browser: b } = p;
		const shot = (name: string) => b.screenshot(join(SHOTS, `live-${name}.png`));
		const live = (state: string) => b.wait(`document.querySelector('[data-live="${state}"]') !== null`);
		const button = "document.querySelector('[data-talk]')";
		const press = async (what: string) => {
			const at = await b.evaluate<{ x: number; y: number }>(
				`(() => { const r = ${what}.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`,
			);
			for (const type of ["mousePressed", "mouseReleased"])
				await b.call("Input.dispatchMouseEvent", { type, ...at, button: "left", buttons: 1, clickCount: 1 });
		};
		const words = "document.querySelector('[data-live-words]')?.textContent ?? ''";
		const field = "document.querySelector('[data-composer-field] [contenteditable=true]').innerText.trim()";
		const named = (name: string) =>
			`[...document.querySelectorAll("button")].find((one) => one.textContent === "${name}")`;

		await p.open(path);
		await b.wait(`${button}?.ariaLabel === "Talk live"`);
		assert.deepEqual(helpers(), [], "nothing runs before the press");
		await press(button);
		await b.wait("document.querySelector('[data-voice-details]') !== null");
		assert.match(
			await b.evaluate("document.querySelector('[data-voice-details]').textContent"),
			/When you pause.*is sent/,
		);
		await shot("first-1280");
		assert.deepEqual(helpers(), []);
		await press(named("Start talking"));
		await live("listening");
		await shot("listening-1280");
		assert.equal(helpers().length, 1);
		await b.wait(`/check/i.test(${words})`);
		assert.deepEqual(await answers(), [], "not sent while he speaks");
		await shot("words-1280");
		await live("sending");
		await shot("sending-1280");
		await live("speaking");
		await shot("speaking-1280");
		await b.wait("document.querySelector('[data-live=\"listening\"]') !== null");
		assert.deepEqual(
			(await answers()).map(({ text }) => text),
			[ANSWER],
			"one turn, one answer: its own voice sent nothing",
		);
		assert.equal(await b.evaluate(field), "");
		await press(button);
		await b.wait("document.querySelector('[data-live]') === null");
		await gone(() => helpers().length === 0);

		// On a phone, cancelled in that second: the text is in the message box, unsent.
		await b.size({ ...PHONE, width: 390 });
		await b.wait(`${button}?.ariaLabel === "Talk live"`);
		await press(button);
		await live("listening");
		await b.wait(`/check/i.test(${words})`);
		await shot("words-390");
		await live("sending");
		await shot("sending-390");
		await press(named("Cancel"));
		await b.wait(`/build of the shop/i.test(${field})`);
		await shot("cancelled-390");
		assert.equal((await answers()).length, 1);
		assert.ok(await b.evaluate("document.documentElement.scrollWidth <= innerWidth"));
		// Another page, and the microphone and the helper are gone.
		await p.open("/");
		await gone(() => helpers().length === 0);
		assert.deepEqual(b.errors, []);
	},
);

it("ends, with the microphone off and no helper left, whatever ends it", { skip: SKIP, timeout: 140_000 }, async () => {
	const { browser: b } = p;
	await b.size(DESKTOP);
	await b.call("Page.addScriptToEvaluateOnNewDocument", {
		source: `globalThis.sockets = []; WebSocket = class extends WebSocket { constructor(...of) { super(...of); sockets.push(this); } };
		globalThis.tracks = []; const ask = MediaDevices.prototype.getUserMedia; MediaDevices.prototype.getUserMedia = async function (of) {
			const stream = await ask.call(this, of); tracks.push(...stream.getTracks()); return stream; };`,
	});
	await p.open(path);
	const button = "document.querySelector('[data-talk]')";
	const before = (await answers()).length;
	const open = "tracks.filter((one) => one.readyState === 'live').length";
	const start = async () => {
		await b.wait(`${button}?.ariaLabel === "Talk live"`);
		await b.evaluate(`${button}.click()`);
		// The first press on this device tells of it first.
		const box = "document.querySelector('[data-voice-details] button')";
		await b.wait(`document.querySelector('[data-live]') !== null || ${box} !== null`);
		await b.evaluate(`${box}?.click()`);
		await b.wait("document.querySelector('[data-live=listening]') !== null");
		await b.wait(`${open} === 1`);
		assert.equal(helpers().length, 1);
	};
	const over = async (why: string) => {
		await b.wait("document.querySelector('[data-live]') === null");
		await b.wait(`document.querySelector('[data-voice]')?.textContent.includes(${JSON.stringify(why)})`);
		assert.equal(await b.evaluate(open), 0, why);
		await gone(() => helpers().length === 0);
	};
	const visible = (state: string) =>
		b.evaluate(
			`Object.defineProperty(document, "visibilityState", { value: "${state}", configurable: true }); document.dispatchEvent(new Event("visibilitychange"))`,
		);

	await start();
	await visible("hidden");
	await over("Ended, as the page was hidden");
	await visible("visible");

	await start();
	await b.evaluate("for (const one of tracks) one.dispatchEvent(new Event('ended'))");
	await over("Ended, as the microphone was taken away");

	await start();
	await (await p.server.client(p.as, context)).root(async (ctx) => {
		const elsewhere = await ctx.get(LiveVoice, { session, tab: "elsewhere" });
		await elsewhere.begin({ names: [] }, ctx);
		await b.wait("document.querySelector('[data-live]') === null");
		assert.equal(helpers().length, 1, "one for a person");
		await elsewhere.end(ctx);
	}, context);
	await over("Ended, as you started it elsewhere");

	// To another session without loading the page again.
	await start();
	await b.evaluate(`document.querySelector('a[href*="${other.split("/").at(-1)}"]').click()`);
	await b.wait("document.querySelector('[data-live]') === null");
	await gone(() => helpers().length === 0);
	assert.equal(await b.evaluate(open), 0);
	await b.evaluate("history.back()");

	await start();
	await b.evaluate("for (const one of sockets) one.close()");
	await over("Ended, as the connection was lost");

	// A helper that crashes: the button records from then on.
	await start();
	process.kill(helperPid(), "SIGKILL");
	await over("Talking live failed");
	assert.equal(await b.evaluate(`${button}.ariaLabel`), "Talk");
	await b.screenshot(join(SHOTS, "live-failed-1280.png"));
	assert.equal((await answers()).length, before, "nothing was sent by an end");
	assert.deepEqual(b.errors, []);
});

it(
	"never answers its own voice, and lets him talk over it only where it doesn't hear itself",
	{
		skip: SKIP,
		timeout: 140_000,
	},
	async (test) => {
		const { browser: b } = p;
		await b.size(DESKTOP);
		// A room in place of the microphone: `speak()` is he, and of what the page plays `echo` comes back, as if nothing removed it.
		const room = await b.call("Page.addScriptToEvaluateOnNewDocument", {
			source: `globalThis.echo = 0; const connect = AudioNode.prototype.connect; let room, back;
		AudioNode.prototype.connect = function (to, ...more) {
			if (to instanceof AudioDestinationNode && this instanceof AnalyserNode) {
				room = this.context.createMediaStreamDestination(); back = this.context.createGain(); back.gain.value = echo;
				connect.call(this, back); connect.call(back, room);
			}
			return connect.call(this, to, ...more);
		};
		MediaDevices.prototype.getUserMedia = async () => room.stream;
		globalThis.speak = async (sound) => {
			const source = room.context.createBufferSource();
			source.buffer = await room.context.decodeAudioData(Uint8Array.from(atob(sound), (one) => one.charCodeAt(0)).buffer);
			connect.call(source, room); source.start();
		};`,
		});
		test.after(() => b.call("Page.removeScriptToEvaluateOnNewDocument", room as object));
		await p.open(path);
		const sound = (await readFile(process.env.SAID!)).toString("base64");
		const speak = () => b.evaluate(`speak("${sound}")`);
		const button = "document.querySelector('[data-talk]')";
		const live = (state: string) => b.wait(`document.querySelector('[data-live="${state}"]') !== null`);
		const panel = () => b.evaluate<string>("document.querySelector('[data-live]').textContent");
		const field = "document.querySelector('[data-composer-field] [contenteditable=true]').innerText.trim()";
		const start = async (echo: number) => {
			await b.wait(`${button}?.ariaLabel === "Talk live"`);
			await b.evaluate(`echo = ${echo}; ${button}.click()`);
			const box = "document.querySelector('[data-voice-details] button')";
			await b.wait(`document.querySelector('[data-live]') !== null || ${box} !== null`);
			await b.evaluate(`${box}?.click()`);
			await live("listening");
		};
		const before = (await answers()).length;
		const count = async () => (await answers()).length - before;

		await start(1);
		// The first case left a text of his there.
		const draft = await b.evaluate<string>(field);
		for (const turn of [1, 2]) {
			await speak();
			await live("speaking");
			await live("listening");
			// Longer than a pause and the second after it.
			await b.evaluate("new Promise((resolve) => setTimeout(resolve, 4000))");
			assert.equal(await count(), turn, "its own voice sent nothing");
			assert.match(await panel(), /It doesn't listen while it reads/);
		}
		assert.equal(await b.evaluate(field), draft);
		await b.evaluate(`${button}.click()`);

		await start(0);
		assert.match(await panel(), /It doesn't listen while it reads/, "not before it is shown");
		await speak();
		await live("speaking");
		await live("listening");
		assert.match(await panel(), /You can talk over the answer/);
		await speak();
		await live("speaking");
		await b.screenshot(join(SHOTS, "live-over-1280.png"));
		assert.equal(await count(), 4);
		await speak();
		await b.wait(
			"/check/i.test(document.querySelector('[data-live=listening] [data-live-words]')?.textContent ?? '')",
		);
		await live("speaking");
		assert.equal(await count(), 5, "what he said over it was sent");
		await b.evaluate(`${button}.click()`);
		await gone(() => helpers().length === 0);
		assert.deepEqual(b.errors, []);
	},
);

it(
	"answers no request by voice: what he says goes as a message, and the card stays open",
	{
		skip: SKIP,
		timeout: 100_000,
	},
	async () => {
		const { browser: b } = p;
		await p.open(path);
		const before = (await answers()).length;
		const input = { question: "Shall it go live?" };
		const request = await agentAsks(p.server.host, session, Question, { input, why: "It has to know." }, context);
		await b.wait('document.body.innerText.includes("Shall it go live?")');
		const button = "document.querySelector('[data-talk]')";
		await b.wait(`${button}?.ariaLabel === "Talk live"`);
		await b.evaluate(`${button}.click()`);
		const box = "document.querySelector('[data-voice-details] button')";
		await b.wait(`document.querySelector('[data-live]') !== null || ${box} !== null`);
		await b.evaluate(`${box}?.click()`);
		await b.wait("document.querySelector('[data-live=speaking]') !== null");
		await b.screenshot(join(SHOTS, "live-request-1280.png"));
		assert.equal((await answers()).length, before + 1);
		assert.equal(await b.evaluate('document.body.innerText.includes("Shall it go live?")'), true);
		const outcome = await asServer(async (ctx) => (await ctx.get(RequestOutcomeOf, { request })).outcome.value);
		assert.equal(outcome.kind, "open");
		await b.evaluate(`${button}.click()`);
		await gone(() => helpers().length === 0);
		assert.deepEqual(b.errors, []);
	},
);

const helperPid = () =>
	Number(
		execFileSync("/bin/ps", ["-axo", "pid=,ppid=,args="], { encoding: "utf8" })
			.split("\n")
			.map((line) => /^\s*(\d+)\s+(\d+) .*\/live-[0-9a-f]{16} /.exec(line))
			.find((found) => Number(found?.[2]) === process.pid)![1],
	);

async function gone(is: () => boolean) {
	for (let tries = 0; !is(); tries++) {
		assert.ok(tries < 100, "a helper is left");
		await new Promise((resolve) => setTimeout(resolve, 100));
	}
}
