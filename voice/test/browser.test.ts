// Voice in a real browser whose fake microphone says a sentence made with `say`: it lands in the composer, unsent, and
// the answer to it plays. Runs when asked, on a Mac:
// PI_ROAM_BROWSER_TESTS=1 CHROMIUM=<chromium> CHROMIUM_BIN=voice/test/chromium.sh node --test voice/test/browser.test.ts
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { cp, mkdir, mkdtemp, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, join, relative } from "node:path";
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
import { makeWorkspace, OneThing, Things } from "@earendil-works/pi-roam/v1/server";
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
import { SettingsKind } from "../../contract.ts";
import { firstTalk } from "../../test/talk.ts";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const FAKE = process.env.CHROMIUM_BIN?.endsWith("voice/test/chromium.sh") && process.env.CHROMIUM !== undefined;
const SKIP =
	BROWSER_SKIP ||
	(process.platform !== "darwin" ? "needs macOS" : FAKE ? false : "CHROMIUM_BIN isn't voice/test/chromium.sh");
/** The voice part beside a real composer, on every page, in the place of the door. */
const STAGE = `import type { SessionId } from "@earendil-works/pi-roam/v1";
import { SessionComposer, type SessionComposerHandle } from "@earendil-works/pi-roam/v1/web/transcript";
import { useRef } from "react";
import { VoicePart } from "../voice/voice.tsx";
export const OpenDoor = { id: "beowulf.bots.open-door", title: "Open" } as never;
export function Door() {
	const composer = useRef<SessionComposerHandle>(null);
	const session = localStorage.getItem("stage") as SessionId | null;
	return session === null ? null : (
		<div data-stage style={{ position: "fixed", inset: "auto 0 0 0", zIndex: 9, padding: 16, background: "Canvas" }}>
			<VoicePart onText={(text) => composer.current?.insert(text)} session={session} />
			<SessionComposer conversation={"1" as never} ref={composer} session={session} />
		</div>
	);
}
`;

let folder: string;
let p: OpenedPage;
let session: SessionId;
const asServer = <A>(act: (ctx: Ctx<PiRoamPrincipal>) => Promise<A>) => p.server.host.root(act, context);
const answers = () =>
	asServer(async (ctx) => (await (await ctx.get(SessionControl, { session })).answer({ entries: 20 }, ctx)).answers);

before(async () => {
	if (SKIP) return;
	folder = await realpath(await mkdtemp(join(tmpdir(), "bots-voice-page-")));
	const plugin = join(folder, "bots");
	await cp(ROOT, plugin, {
		recursive: true,
		filter: (path) => !/^(node_modules|\.git|test)$/.test(basename(path)) && !relative(ROOT, path).startsWith(".pi"),
	});
	await symlink(join(ROOT, "node_modules"), join(plugin, "node_modules"));
	await writeFile(join(plugin, "door", "door.tsx"), STAGE);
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
	p = await openPage({ plugins: [plugin, TEST_MODEL_PROVIDER], as: owner, viewport: DESKTOP }, context);
	const by = { kind: "person", person: p.as.person } as const;
	const pi = await asServer(async (ctx) => (await ctx.get(Things, {})).pi({}, ctx));
	const script = ["The build is green. Nothing else needs you."];
	const provider = await testModelProvider(p.server, { workspace: pi, by: p.as, script }, context);
	session = await asServer(async (ctx) => {
		const input = { model: { provider, model: ids.model("faux-1"), thinking: "off" } } as const;
		const args = { workspace: pi, name: "Goat", input, by };
		return sessionOf((await makeWorkspace(await ctx.get(Things, {}), SessionWorkspace, args, ctx)).workspace);
	});
	const thing = await asServer(async (ctx) =>
		until((await ctx.get(OneThing, { kind: SettingsKind.name })).thing, (id) => id !== "", within("settings", ctx)),
	);
	await (await p.server.client(p.as, context)).root(async (ctx) => {
		const held = await ctx.get(SettingsKind.contract, { workspace: pi, thing: thing as never });
		await withTicks(held, "edit")!.set({ voice: { listen: true, speak: true, language: "en" } }, ctx);
	}, context);
	await p.open("/");
	await p.browser.evaluate(`localStorage.setItem("stage", ${JSON.stringify(session)})`);
	await mkdir(dirname(join(SHOTS, "x")), { recursive: true });
});
after(async () => {
	await p?.close(context);
	if (folder !== undefined) await rm(folder, { recursive: true, force: true });
});

it("writes down what is said into the draft, unsent, and speaks the answer", { skip: SKIP }, async () => {
	const { browser: b } = p;
	// What plays, as the page's own player tells it.
	await b.call("Page.addScriptToEvaluateOnNewDocument", {
		source: `globalThis.heard = []; const play = HTMLMediaElement.prototype.play; HTMLMediaElement.prototype.play = function () {
			this.addEventListener("timeupdate", () => { heard.push([this.duration, this.currentTime]); });
			this.addEventListener("error", () => { heard.push(this.error.message); });
			return play.call(this);
		};`,
	});
	await p.open("/");
	await b.wait("document.querySelector('[data-voice]') !== null");
	const state = await b.evaluate<string>("document.querySelector('[data-voice]').dataset.voice");
	const text = "document.querySelector('[data-stage] [contenteditable=true], [data-stage] textarea')";
	const draft = `(${text}.value ?? ${text}.innerText).trim()`;
	if (state === "ready") {
		await firstTalk(b, "[data-talk]");
		// Held with the mouse as long as the sentence takes.
		const at = await b.evaluate<{ x: number; y: number }>(
			"(() => { const r = document.querySelector('[data-talk]').getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()",
		);
		const mouse = (type: string) =>
			b.call("Input.dispatchMouseEvent", { type, ...at, button: "left", buttons: 1, clickCount: 1 });
		await mouse("mousePressed");
		await b.wait("document.querySelector('[data-talk]').dataset.talk === 'recording'");
		// From the third second on: a busy page can skip one.
		await b.wait("Number(/0:(\\d\\d)/.exec(document.querySelector('[role=timer]')?.textContent)?.[1]) >= 3");
		await b.screenshot(join(SHOTS, "voice-recording.png"));
		await mouse("mouseReleased");
		await b.wait(`${draft} !== ""`);
		assert.match(await b.evaluate<string>(draft), /check the build of the shop/i);
		await b.screenshot(join(SHOTS, "voice-draft.png"));
	} else await b.type("[data-stage] [contenteditable=true], [data-stage] textarea", "Check the build.");
	assert.deepEqual(await answers(), [], "nothing was sent");
	await b.evaluate(`${text}.focus()`);
	await b.enter();
	await b.wait("document.querySelector('[data-speaking=playing]') !== null");
	await b.wait("heard.some((one) => one[1] > 0.3)");
	const [duration] = await b.evaluate<[number, number]>("heard.at(-1)");
	assert.ok(duration > 1.5 && duration < 10, `${duration} s of speech`);
	await b.screenshot(join(SHOTS, "voice-speaking.png"));
	await b.evaluate("[...document.querySelectorAll('[data-speaking] button')].at(-1).click()");
	await b.wait("document.querySelector('[data-speaking]') === null");
	await b.size(PHONE);
	await b.screenshot(join(SHOTS, "voice-phone.png"));
	assert.ok(await b.evaluate("document.documentElement.scrollWidth <= innerWidth"));
	assert.deepEqual(b.errors, []);
});
