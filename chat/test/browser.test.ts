// A new coordinator in a real browser on a real server: its short form, and the chat that opens with its first line. At 1280
// and 380, in English and Vietnamese. Runs with PI_ROAM_BROWSER_TESTS=1 and CHROMIUM_BIN; screenshots go to PI_ROAM_SHOTS:
// node --import @earendil-works/pi-roam/v1/testing/register --test chat/test/browser.test.ts
import assert from "node:assert/strict";
import { join } from "node:path";
import { it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	type PiRoamPrincipal,
	until,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { OneThing, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionDefaultsKind } from "@earendil-works/pi-roam/v1/sessions";
import {
	DESKTOP,
	ids,
	openPage,
	owner,
	PHONE,
	TEST_MODEL_PROVIDER,
	testModelProvider,
} from "@earendil-works/pi-roam/v1/testing";
import { CoordinatorKind } from "../../contract.ts";
import { AllBots, rowsOf } from "../../dream/places.ts";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const SHOTS = process.env.PI_ROAM_SHOTS ?? "/tmp/pi-roam-shots/";
const skip =
	process.env.PI_ROAM_BROWSER_TESTS === "1" && process.env.CHROMIUM_BIN !== undefined
		? false
		: "needs PI_ROAM_BROWSER_TESTS=1 and CHROMIUM_BIN";
const VIEWPORTS = [
	["1280", { ...DESKTOP, width: 1280 }],
	["380", { ...PHONE, width: 380 }],
] as const;
const LINES = {
	en: (name: string) => `I'm ${name}. What should I take care of?`,
	vi: (name: string) => `Tôi là ${name}. Bạn muốn giao cho tôi việc gì?`,
};
const FORM = "[role=dialog] form";
const SAVE = `${FORM} button[type=submit]`;
const FOLD = `${FORM} button[aria-expanded]`;

it("makes a coordinator with a short form and opens its chat with one line", { skip, timeout: 170_000 }, async () => {
	const p = await openPage({ plugins: [ROOT, TEST_MODEL_PROVIDER], as: owner, viewport: VIEWPORTS[0][1] }, context);
	const { browser: b, server } = p;
	const asServer = <A>(act: (ctx: Ctx<PiRoamPrincipal>) => Promise<A>) => server.host.root(act, context);
	const pi = await asServer(async (ctx) => (await ctx.get(Things, {})).pi({}, ctx));
	const provider = await testModelProvider(server, { workspace: pi, by: p.as, script: ["Noted."] }, context);
	await asServer(async (ctx) => {
		const { thing } = await ctx.get(OneThing, { kind: SessionDefaultsKind.name });
		const id = await until(thing, (one) => one !== "", ctx);
		const held = await ctx.get(SessionDefaultsKind.contract, { workspace: pi, thing: id as never });
		const model = { provider, model: ids.model("faux-1"), thinking: "off" } as never;
		await withTicks(held, "edit")!.setFields({ model }, ctx);
	});
	const coordinators = async () =>
		(await asServer((ctx) => rowsOf(AllBots.name, pi, ctx))).filter(({ kind }) => kind === CoordinatorKind.name)
			.length;
	const shot = (name: string) => b.screenshot(join(SHOTS, `first-chat-${name}.png`));
	const mouse = (x: number, y: number, clickCount: number) =>
		(["mousePressed", "mouseReleased"] as const).reduce<Promise<unknown>>(
			(before, type) =>
				before.then(() =>
					b.call("Input.dispatchMouseEvent", { type, x, y, button: "left", buttons: 1, clickCount }),
				),
			Promise.resolve(),
		);
	/** `between`: what to wait for before the second click. */
	const twice = async (selector: string, between?: () => Promise<void>) => {
		await b.settled(selector);
		const { x, y, width, height } = await b.box(selector);
		const at = [x + width / 2, y + height / 2] as const;
		await mouse(...at, 1);
		await between?.();
		await mouse(...at, 2);
	};
	const fits = async () =>
		assert.equal(await b.evaluate("document.documentElement.scrollWidth <= innerWidth"), true, "nothing is wider");
	try {
		let made = 0;
		for (const [size, viewport] of VIEWPORTS)
			for (const language of ["en", "vi"] as const) {
				const { identifier } = (await b.call("Page.addScriptToEvaluateOnNewDocument", {
					source: `Object.defineProperty(navigator, "languages", { get: () => ["${language}"] });`,
				})) as { identifier: string };
				await b.call("Page.navigate", { url: "about:blank" });
				await b.wait("location.href === 'about:blank'");
				const before = b.errors.length;
				await b.size(viewport);
				await p.open(`/at/w/${pi}?app=beowulf.bots.app`);
				const NEW = `[...document.querySelectorAll("button")].find((e) => e.textContent.trim() === "New coordinator")`;
				await b.wait(`${NEW} !== undefined`);
				await b.evaluate(`${NEW}.setAttribute("data-new", "")`);
				await b.click("[data-new]");
				// The face in it never stops moving.
				await b.settled(`${FORM} input`);
				assert.equal(await b.evaluate(`document.querySelectorAll("${FORM} textarea, ${FORM} fieldset").length`), 0);
				const name = `Goat ${++made}`;
				await b.type(`${FORM} input`, name);
				await fits();
				await shot(`form-${size}-${language}`);
				await b.click(FOLD);
				await b.wait(`document.querySelectorAll("${FORM} fieldset").length === 4`);
				await fits();
				await shot(`form-open-${size}-${language}`);
				await b.click(FOLD);
				await b.wait(`document.querySelectorAll("${FORM} fieldset").length === 0`);
				// Once at once, once when the chat is there under the pointer.
				const isThere = () => b.wait("document.querySelector('[data-coding-session]') !== null");
				await twice(SAVE, language === "en" ? undefined : isThere);
				const line = LINES[language](name);
				await b.wait(`document.querySelector("[data-bots-greeting]")?.textContent === ${JSON.stringify(line)}`);
				await b.wait(`document.querySelector("${FORM}") === null`);
				await fits();
				await shot(`chat-${size}-${language}`);
				assert.equal(await coordinators(), made, "one for each form");
				assert.equal(await b.evaluate("document.body.textContent.includes('Noted.')"), false, "no run started");
				const chat = await b.evaluate<string>("location.href");
				await b.type("[data-coding-session] [data-composer-field] [contenteditable=true]", "Hello");
				await b.click("[data-coding-session] [data-composer-send]");
				await b.wait("document.body.textContent.includes('Noted.')");
				await b.reload();
				await b.wait("document.body.textContent.includes('Noted.')");
				assert.equal(await b.evaluate("document.querySelectorAll('[data-bots-greeting]').length"), 1);
				assert.equal(await b.evaluate("location.href"), chat);
				await shot(`answered-${size}-${language}`);
				await b.call("Page.removeScriptToEvaluateOnNewDocument", { identifier });
				// In Vietnamese the page reports each word of Pi's and of the rest of Bots that has none.
				const missing = language === "vi" ? /kind: messages/ : /^$/;
				assert.deepEqual(
					b.errors.slice(before).filter((error) => !missing.test(String(error))),
					[],
				);
			}
	} finally {
		await p.close(context);
	}
});
