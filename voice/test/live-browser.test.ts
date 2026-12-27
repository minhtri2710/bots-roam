// The live mode in a real browser whose fake microphone says a sentence made with `say`, heard and read by macOS on a real
// server, with a test model. Runs when asked, on a Mac:
// PI_ROAM_BROWSER_TESTS=1 CHROMIUM=<chromium> CHROMIUM_BIN=voice/test/chromium.sh node --test voice/test/live-browser.test.ts
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	type PiRoamPrincipal,
	type SessionId,
	sessionOf,
	until,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { makeThing, makeWorkspace, OneThing, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionControl, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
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

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const FAKE = process.env.CHROMIUM_BIN?.endsWith("voice/test/chromium.sh") && process.env.CHROMIUM !== undefined;
const SKIP =
	BROWSER_SKIP ||
	(process.platform !== "darwin" ? "needs macOS" : FAKE ? false : "CHROMIUM_BIN isn't voice/test/chromium.sh");
const ANSWER = "The build of the shop is green. Two jobs are still at work. Nothing else needs you today.";

let folder: string;
let p: OpenedPage;
let session: SessionId;
let path: string;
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
		{ workspace: pi, by: p.as, script: [ANSWER, ANSWER, ANSWER] },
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

async function gone(is: () => boolean) {
	for (let tries = 0; !is(); tries++) {
		assert.ok(tries < 100, "a helper is left");
		await new Promise((resolve) => setTimeout(resolve, 100));
	}
}
