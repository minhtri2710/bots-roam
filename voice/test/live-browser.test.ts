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
	type WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { MyPreferences } from "@earendil-works/pi-roam/v1/preferences";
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
import { copyPlugin } from "./recording.ts";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const FAKE = process.env.CHROMIUM_BIN?.endsWith("voice/test/chromium.sh") && process.env.CHROMIUM !== undefined;
const SKIP =
	BROWSER_SKIP ||
	(process.platform !== "darwin" ? "needs macOS" : FAKE ? false : "CHROMIUM_BIN isn't voice/test/chromium.sh");
const ANSWER = "Everything there is green. Two jobs are still at work. Nothing else needs you today.";

/** A room in place of the microphone: `speak()` is he, and of what the page plays `echo` comes back, as if nothing removed it. */
const ROOM = `globalThis.echo = 0; const connect = AudioNode.prototype.connect; let room, back;
		AudioNode.prototype.connect = function (to, ...more) {
			if (to instanceof AudioDestinationNode && this instanceof AnalyserNode) {
				room = this.context.createMediaStreamDestination(); back = this.context.createGain(); back.gain.value = echo;
				connect.call(this, back); connect.call(back, room);
			}
			return connect.call(this, to, ...more);
		};
		MediaDevices.prototype.getUserMedia = async () => room.stream;
		globalThis.isOpen = () => room.stream.getTracks().some((one) => one.readyState === "live");
		globalThis.speak = async (sound) => {
			const source = room.context.createBufferSource();
			source.buffer = await room.context.decodeAudioData(Uint8Array.from(atob(sound), (one) => one.charCodeAt(0)).buffer);
			connect.call(source, room); source.start();
		};`;

let folder: string;
let p: OpenedPage;
let session: SessionId;
let path: string;
let other: string;
let pi: WorkspaceId;
const asServer = <A>(act: (ctx: Ctx<PiRoamPrincipal>) => Promise<A>) => p.server.host.root(act, context);
const answers = () =>
	asServer(async (ctx) => (await (await ctx.get(SessionControl, { session })).answer({ entries: 20 }, ctx)).answers);
/** The live helpers this test's server runs, in this process. */
const helpers = () =>
	execFileSync("/bin/ps", ["-axo", "ppid=,args="], { encoding: "utf8" })
		.split("\n")
		.filter((line) => /\/live-[0-9a-f]{16} /.test(line) && Number.parseInt(line, 10) === process.pid);

function record(voice: string, text: string, file: string) {
	const args = ["-v", voice, "-o", file, "--data-format=LEI16@48000", "--", text];
	// macOS's `say` now and then never ends; here it only makes the recording.
	for (let tries = 1; ; tries++)
		try {
			execFileSync("/usr/bin/say", args, { timeout: 10_000, killSignal: "SIGKILL" });
			break;
		} catch (error) {
			if ((error as { code?: string }).code !== "ETIMEDOUT" || tries === 5) throw error;
		}
}

/** Until the page says so, but no longer than the slowest start of a helper takes. */
async function wait(what: string) {
	const late = Promise.withResolvers<never>();
	const timer = setTimeout(() => late.reject(new Error(`not within 40 s: ${what}`)), 40_000);
	try {
		await Promise.race([p.browser.wait(what), late.promise]);
	} finally {
		clearTimeout(timer);
	}
}

/** A page of a new server with `plugin`, and a coordinator's session. */
async function open(plugin: string) {
	p = await openPage({ plugins: [plugin, TEST_MODEL_PROVIDER], as: owner, viewport: DESKTOP }, context);
	const by = { kind: "person", person: p.as.person } as const;
	pi = await asServer(async (ctx) => (await ctx.get(Things, {})).pi({}, ctx));
	const provider = await testModelProvider(
		p.server,
		{ workspace: pi, by: p.as, script: Array.from({ length: 12 }, () => ANSWER) },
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
}

before(async () => {
	if (SKIP) return;
	folder = await realpath(await mkdtemp(join(tmpdir(), "bots-live-page-")));
	const said = join(folder, "said.wav");
	record("Samantha", "Please check the build of the shop.", said);
	process.env.SAID = said;
	await open(ROOT);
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
		const live = (state: string) => wait(`document.querySelector('[data-live="${state}"]') !== null`);
		const button = "document.querySelector('[data-talk]')";
		const press = async (what: string) => {
			const at = await b.evaluate<{ x: number; y: number }>(
				`(() => { const r = ${what}.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`,
			);
			for (const type of ["mousePressed", "mouseReleased"])
				await b.call("Input.dispatchMouseEvent", { type, ...at, button: "left", buttons: 1, clickCount: 1 });
		};
		const field = "document.querySelector('[data-composer-field] [contenteditable=true]').innerText.trim()";
		const named = (name: string) =>
			`[...document.querySelectorAll("button")].find((one) => one.textContent === "${name}")`;

		await p.open(path);
		await wait(`${button}?.ariaLabel === "Talk live"`);
		assert.deepEqual(helpers(), [], "nothing runs before the press");
		await press(button);
		await wait("document.querySelector('[data-voice-details]') !== null");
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
		await live("sending");
		assert.deepEqual(await answers(), [], "not sent before that second is over");
		await shot("sending-1280");
		await live("speaking");
		await shot("speaking-1280");
		await wait("document.querySelector('[data-live=\"listening\"]') !== null");
		assert.deepEqual(
			(await answers()).map(({ text }) => text),
			[ANSWER],
			"one turn, one answer: its own voice sent nothing",
		);
		assert.equal(await b.evaluate(field), "");
		await press(button);
		await wait("document.querySelector('[data-live]') === null");
		await gone(() => helpers().length === 0);

		// On a phone, ended in that second: nothing is sent, and nothing is kept.
		await b.size({ ...PHONE, width: 390 });
		await wait(`${button}?.ariaLabel === "Talk live"`);
		await press(button);
		await live("listening");
		await live("sending");
		await shot("sending-390");
		await press(button);
		await wait("document.querySelector('[data-live]') === null");
		await new Promise((resolve) => setTimeout(resolve, 2_000));
		assert.equal(await b.evaluate(field), "");
		await shot("ended-390");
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
		await wait(`${button}?.ariaLabel === "Talk live"`);
		await b.click("[data-talk]");
		// The first press on this device tells of it first.
		const box = "document.querySelector('[data-voice-details] button')";
		await wait(`document.querySelector('[data-live]') !== null || ${box} !== null`);
		if (await b.evaluate(`${box} !== null`)) await b.click("[data-voice-details] button");
		await wait("document.querySelector('[data-live=listening]') !== null");
		await wait(`${open} === 1`);
		assert.equal(helpers().length, 1);
	};
	const over = async (why: string) => {
		await wait("document.querySelector('[data-live]') === null");
		await wait(`document.querySelector('[data-voice]')?.textContent.includes(${JSON.stringify(why)})`);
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
	await over("Ended, as the microphone went away");

	await start();
	await (await p.server.client(p.as, context)).root(async (ctx) => {
		const elsewhere = await ctx.get(LiveVoice, { session, tab: "elsewhere" });
		await elsewhere.begin({ names: [] }, ctx);
		await wait("document.querySelector('[data-live]') === null");
		assert.equal(helpers().length, 1, "one for a person");
		await elsewhere.end(ctx);
	}, context);
	await over("Ended, as you started it elsewhere");

	// To another session without loading the page again.
	await start();
	await b.evaluate(`document.querySelector('a[href*="${other.split("/").at(-1)}"]').click()`);
	await wait("document.querySelector('[data-live]') === null");
	await gone(() => helpers().length === 0);
	assert.equal(await b.evaluate(open), 0);
	await b.evaluate("history.back()");
	// The button is a new one by then: pressed at the same spot within 0.6 s, it's a double click that landed elsewhere.
	await new Promise((resolve) => setTimeout(resolve, 1_000));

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
		const room = await b.call("Page.addScriptToEvaluateOnNewDocument", {
			source: ROOM,
		});
		test.after(() => b.call("Page.removeScriptToEvaluateOnNewDocument", room as object));
		await p.open(path);
		const sound = (await readFile(process.env.SAID!)).toString("base64");
		const speak = () => b.evaluate(`speak("${sound}")`);
		const button = "document.querySelector('[data-talk]')";
		const live = (state: string) => wait(`document.querySelector('[data-live="${state}"]') !== null`);
		const panel = () => b.evaluate<string>("document.querySelector('[data-live]').textContent");
		const field = "document.querySelector('[data-composer-field] [contenteditable=true]').innerText.trim()";
		const start = async (echo: number) => {
			await wait(`${button}?.ariaLabel === "Talk live"`);
			await b.evaluate(`echo = ${echo}`);
			await b.click("[data-talk]");
			const box = "document.querySelector('[data-voice-details] button')";
			await wait(`document.querySelector('[data-live]') !== null || ${box} !== null`);
			if (await b.evaluate(`${box} !== null`)) await b.click("[data-voice-details] button");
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
			assert.match(await panel(), /not listening now/);
			await live("listening");
			// Longer than a pause and the second after it.
			await b.evaluate("new Promise((resolve) => setTimeout(resolve, 4000))");
			assert.equal(await count(), turn, "its own voice sent nothing");
		}
		assert.equal(await b.evaluate(field), draft);
		await b.evaluate(`${button}.click()`);
		// Sooner it would be the second click of a double click.
		await new Promise((resolve) => setTimeout(resolve, 700));

		await start(0);
		await speak();
		await live("speaking");
		assert.match(await panel(), /not listening now/, "not before it is shown");
		await live("listening");
		await speak();
		await live("speaking");
		assert.match(await panel(), /you can talk over it/);
		await b.screenshot(join(SHOTS, "live-over-1280.png"));
		assert.equal(await count(), 4);
		await speak();
		await live("sending");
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
		await wait('document.body.innerText.includes("Shall it go live?")');
		const button = "document.querySelector('[data-talk]')";
		await wait(`${button}?.ariaLabel === "Talk live"`);
		await b.click("[data-talk]");
		const box = "document.querySelector('[data-voice-details] button')";
		await wait(`document.querySelector('[data-live]') !== null || ${box} !== null`);
		if (await b.evaluate(`${box} !== null`)) await b.click("[data-voice-details] button");
		await wait("document.querySelector('[data-live=speaking]') !== null");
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

it("talks in the coordinator's sheet too, and ends with it", { skip: SKIP, timeout: 100_000 }, async () => {
	const { browser: b } = p;
	const sheet = "document.querySelector('[data-door-sheet]')";
	const talk = `${sheet}?.querySelector('[data-talk]')`;
	for (const [size, viewport] of [
		["1280", DESKTOP],
		["390", { ...PHONE, width: 390 }],
	] as const) {
		await b.size(viewport);
		await p.open("/");
		const before = (await answers()).length;
		await b.click("[data-door]");
		await wait(`${talk}?.ariaLabel === "Talk live"`);
		await b.click("[data-door-sheet] [data-talk]");
		const box = "document.querySelector('[data-voice-details] button')";
		await wait(`document.querySelector('[data-live]') !== null || ${box} !== null`);
		if (await b.evaluate(`${box} !== null`)) await b.click("[data-voice-details] button");
		await wait(`${sheet}.querySelector('[data-live=speaking]') !== null`);
		await b.screenshot(join(SHOTS, `live-sheet-${size}.png`));
		assert.equal(await b.evaluate("document.querySelectorAll('[data-live]').length"), 1);
		assert.equal(helpers().length, 1);
		assert.equal((await answers()).length, before + 1);
		assert.ok(await b.evaluate("document.documentElement.scrollWidth <= innerWidth"));
		await b.escape();
		await wait(`${sheet} === null`);
		await gone(() => helpers().length === 0);
	}
	assert.deepEqual(b.errors, []);
});

it("hears, answers and speaks Vietnamese", { skip: SKIP, timeout: 100_000 }, async (test) => {
	const { browser: b } = p;
	await b.size(DESKTOP);
	const said = join(folder, "vi.wav");
	record("Linh", "Kiểm tra giúp mình bản dựng của cửa hàng.", said);
	const speaks = async (language: "en" | "vi") => {
		const thing = await asServer(async (ctx) =>
			until(
				(await ctx.get(OneThing, { kind: SettingsKind.name })).thing,
				(id) => id !== "",
				within("settings", ctx),
			),
		);
		await (await p.server.client(p.as, context)).root(async (ctx) => {
			await (await ctx.get(MyPreferences, { key: "pi.chrome.language" })).set({ version: 1, value: language }, ctx);
			const held = await ctx.get(SettingsKind.contract, { workspace: pi, thing: thing as never });
			await withTicks(held, "edit")!.set({ voice: { listen: true, speak: true, language } }, ctx);
		}, context);
	};
	const room = await b.call("Page.addScriptToEvaluateOnNewDocument", { source: ROOM });
	test.after(async () => {
		await b.call("Page.removeScriptToEvaluateOnNewDocument", room as object);
		await speaks("en");
	});
	await speaks("vi");
	await p.open(path);
	const button = "document.querySelector('[data-talk]')";
	await wait(`${button}?.ariaLabel === "Nói chuyện trực tiếp"`);
	await b.click("[data-talk]");
	const box = "document.querySelector('[data-voice-details] button')";
	await wait(`document.querySelector('[data-live]') !== null || ${box} !== null`);
	if (await b.evaluate(`${box} !== null`)) await b.click("[data-voice-details] button");
	await wait("document.querySelector('[data-live=listening]') !== null");
	assert.match(await b.evaluate("document.querySelector('[data-live]').textContent"), /Micro đang bật, đang nghe/);
	const before = (await answers()).length;
	await b.evaluate(`speak("${(await readFile(said)).toString("base64")}")`);
	await wait("document.querySelector('[data-live=sending]') !== null");
	await wait("document.querySelector('[data-live=speaking]') !== null");
	await b.screenshot(join(SHOTS, "live-vi-1280.png"));
	assert.equal((await answers()).length, before + 1);
	assert.ok(await b.evaluate("/kiểm tra giúp mình/i.test(document.body.innerText)"), "what he said was sent");
	await b.evaluate(`${button}.click()`);
	await gone(() => helpers().length === 0);
	// Pi reports each text that has no Vietnamese; nothing else may go wrong.
	const others = b.errors.filter((error) => !/^chord page: Object \{ kind: messages,/.test(String(error)));
	assert.deepEqual(others, []);
	b.errors.length = 0;
});

it(
	"shows a bar that ends it while the message box is out of the window",
	{ skip: SKIP, timeout: 100_000 },
	async (test) => {
		const { browser: b } = p;
		const room = await b.call("Page.addScriptToEvaluateOnNewDocument", { source: ROOM });
		test.after(() => b.call("Page.removeScriptToEvaluateOnNewDocument", room as object));
		const before = (await answers()).length;
		for (const [size, viewport] of [
			["1280", DESKTOP],
			["390", { ...PHONE, width: 390 }],
		] as const) {
			await b.size(viewport);
			await p.open(path);
			await wait("document.querySelector('[data-talk]')?.ariaLabel === 'Talk live'");
			await b.click("[data-talk]");
			const box = "document.querySelector('[data-voice-details] button')";
			await wait(`document.querySelector('[data-live]') !== null || ${box} !== null`);
			if (await b.evaluate(`${box} !== null`)) await b.click("[data-voice-details] button");
			await wait("document.querySelector('[data-live=listening]') !== null");
			assert.equal(await b.evaluate("document.querySelector('[data-live-bar]')"), null);
			// Its details may cover the button: something that says it is on and ends it is still in reach.
			await b.evaluate("document.querySelector('[data-talk]').focus()");
			await b.evaluate(
				"document.querySelector('[data-talk]').dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true }))",
			);
			await wait("document.querySelector('[data-voice-details]') !== null");
			await new Promise((resolve) => setTimeout(resolve, 1_000));
			await b.screenshot(join(SHOTS, `live-details-${size}.png`));
			assert.ok(
				await b.evaluate(`(() => {
				const isHit = (one) => {
					if (!one) return false;
					const r = one.getBoundingClientRect();
					return one.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
				};
				const find = (what) => document.querySelector(what);
				return isHit(find("[data-live-bar] button")) || isHit(find("[data-talk]"));
			})()`),
				size,
			);
			assert.equal(await b.evaluate("isOpen()"), true);
			await b.escape();
			await wait("document.querySelector('[data-voice-details]') === null");
			await wait("document.querySelector('[data-live-bar]') === null");
			await b.evaluate("void (document.querySelector('[data-live]').offsetParent.style.translate = '0 100vh')");
			await wait("document.querySelector('[data-live-bar]')?.textContent.includes('Microphone on')");
			await b.screenshot(join(SHOTS, `live-bar-${size}.png`));
			const at = await b.evaluate<{ left: number; top: number; right: number; bottom: number }>(
				"document.querySelector('[data-live-bar]').getBoundingClientRect().toJSON()",
			);
			assert.ok(at.left >= 0 && at.top >= 0 && at.right <= viewport.width && at.bottom <= viewport.height, size);
			assert.equal(await b.evaluate("isOpen()"), true);
			assert.equal(helpers().length, 1);
			await b.click("[data-live-bar] button");
			await wait("document.querySelector('[data-live]') === null");
			assert.equal(await b.evaluate("isOpen()"), false);
			await gone(() => helpers().length === 0);
		}
		assert.equal((await answers()).length, before);
		assert.deepEqual(b.errors, []);
	},
);

it("ends by itself after a long silence", { skip: SKIP, timeout: 100_000 }, async (test) => {
	await p.close(context);
	const plugin = join(folder, "short");
	await copyPlugin(plugin, "live-mode.ts", "SILENCE_MS = 120_000", "SILENCE_MS = 4_000");
	await open(plugin);
	const { browser: b } = p;
	const room = await b.call("Page.addScriptToEvaluateOnNewDocument", { source: ROOM });
	test.after(() => b.call("Page.removeScriptToEvaluateOnNewDocument", room as object));
	await p.open(path);
	const button = "document.querySelector('[data-talk]')";
	await wait(`${button}?.ariaLabel === "Talk live"`);
	await b.click("[data-talk]");
	await wait("document.querySelector('[data-voice-details] button') !== null");
	await b.click("[data-voice-details] button");
	await wait("document.querySelector('[data-live=listening]') !== null");
	assert.equal(await b.evaluate("isOpen()"), true);
	assert.equal(helpers().length, 1);
	await wait("document.querySelector('[data-voice]')?.textContent.includes('Ended after a long silence')");
	assert.equal(await b.evaluate("document.querySelector('[data-live]')"), null);
	assert.equal(await b.evaluate("isOpen()"), false);
	await gone(() => helpers().length === 0);
	assert.deepEqual(await answers(), []);
	assert.deepEqual(b.errors, []);
});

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
