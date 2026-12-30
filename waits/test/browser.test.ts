// What a coordinator waits for on its page, and the reminder on any page and in the door, in a real browser on a real server:
// at 1280 and 390, in English and Vietnamese. Runs with PI_ROAM_BROWSER_TESTS=1 and CHROMIUM_BIN; screenshots go to
// PI_ROAM_SHOTS.
// node --import @earendil-works/pi-roam/v1/testing/register --test waits/test/browser.test.ts
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	type EpochMs,
	type FolderPath,
	type PiRoamPrincipal,
	Question,
	sessionOf,
	until,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { makeThing, makeWorkspace, OneThing, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	agentAsks,
	DESKTOP,
	openPage,
	owner,
	PHONE,
	TEST_MODEL_PROVIDER,
	testModelProvider,
} from "@earendil-works/pi-roam/v1/testing";
import { BotsApp, CoordinatorKind, SettingsKind } from "../../contract.ts";
import { remindAll } from "../../remind/remind.ts";
import { WaitStore } from "../store.ts";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const SHOTS = process.env.PI_ROAM_SHOTS ?? "/tmp/pi-roam-shots/";
const skip =
	process.env.PI_ROAM_BROWSER_TESTS === "1" && process.env.CHROMIUM_BIN !== undefined
		? false
		: "needs PI_ROAM_BROWSER_TESTS=1 and CHROMIUM_BIN";
const VIEWPORTS = [
	["1280", { ...DESKTOP, width: 1280 }],
	["390", { ...PHONE, width: 390 }],
] as const;
const WORDS = {
	en: {
		waits: "Waits for",
		met: "It happened",
		held: "Not checked while",
		reminder: "Reminder",
		waited: "2 requests have waited",
	},
	vi: {
		waits: "Đang đợi",
		met: "Đã xảy ra",
		held: "Không kiểm tra khi",
		reminder: "Nhắc",
		waited: "Có 2 yêu cầu đang chờ",
	},
} as const;
const HOUR = 3_600_000;
const LONG =
	"Sửa cách tính tổng tiền của giỏ hàng khi khách dùng nhiều mã giảm giá cùng một lúc và đổi địa chỉ giao hàng";

it(
	"shows the waits and the reminder on a wide page and a phone, in both languages",
	{ skip, timeout: 170_000 },
	async () => {
		await mkdir(SHOTS, { recursive: true });
		const p = await openPage({ plugins: [ROOT, TEST_MODEL_PROVIDER], as: owner, viewport: VIEWPORTS[0][1] }, context);
		const { browser: b } = p;
		const asServer = <A>(act: (ctx: Ctx<PiRoamPrincipal>) => Promise<A>) => p.server.host.root(act, context);
		try {
			const by = { kind: "person", person: p.as.person } as const;
			const { pi, goat, session } = await asServer(async (ctx) => {
				const things = await ctx.get(Things, {});
				const pi = await things.pi({}, ctx);
				const one = async (kind: typeof ThisDevice.name) =>
					until((await ctx.get(OneThing, { kind })).thing, (id) => id !== "", ctx);
				const settings = { workspace: pi, thing: (await one(SettingsKind.name)) as never };
				const edit = withTicks(await ctx.get(SettingsKind.contract, settings), "edit")!;
				await edit.set({ looks: { quietFrom: 0, quietTo: 0 } }, ctx);
				const goat = (await makeThing(things, CoordinatorKind, { workspace: pi, name: "Goat", input: {}, by }, ctx))
					.thing;
				const own = { workspace: pi, name: "Goat's", input: {}, by };
				const session = sessionOf((await makeWorkspace(things, SessionWorkspace, own, ctx)).workspace);
				await withTicks(await ctx.get(CoordinatorKind.contract, { workspace: pi, thing: goat }), "edit")!.takeOn(
					{ session },
					ctx,
				);
				const folder = join(p.server.home, "shop");
				await mkdir(folder);
				const input = { machine: await one(ThisDevice.name), folder: folder as FolderPath } as never;
				const project = (await makeWorkspace(things, Project, { workspace: pi, name: "Shop", input, by }, ctx))
					.workspace;
				const store = await ctx.get(WaitStore, {});
				const madeAt = Date.now() as EpochMs;
				const add = async (what: "pull-request" | "run" | "job", ref: string, title: string) => {
					const until = (madeAt + 5 * HOUR) as EpochMs;
					const of = { coordinator: goat, asker: session, project, projectName: "Shop", what, ref, title };
					return (await store.add({ ...of, url: "", madeAt, until, due: until }, ctx)).id;
				};
				await add("job", "j1", "Speed up the cart");
				const run = await add("run", "987654321", "CI: Fix the cart");
				await store.checked(
					{ id: run, due: (madeAt + HOUR) as EpochMs, fails: 1, broken: "gh is not signed in" },
					ctx,
				);
				await add("pull-request", "12", LONG);
				// Told only by the server's loop, which a paused coordinator holds back.
				await withTicks(await ctx.get(CoordinatorKind.contract, { workspace: pi, thing: goat }), "edit")!.pause(
					{ paused: true },
					ctx,
				);
				await store.end(
					{ id: await add("pull-request", "11", "Describe the vouchers"), state: "met", how: "merged" },
					ctx,
				);
				return { pi, goat, session };
			});
			// Without one Pi's Home opens "Pick a model provider" by itself, over the door and under a press.
			await testModelProvider(p.server, { workspace: pi, by: p.as, script: [] }, context);
			const errors: unknown[] = [];
			const fits = async () => assert.ok(await b.evaluate("document.documentElement.scrollWidth <= innerWidth"));
			const shot = async (name: string) => {
				await b.wait("document.getAnimations().every((one) => one.effect?.getTiming().iterations === Infinity)");
				await fits();
				await b.screenshot(join(SHOTS, `${name}.png`));
			};
			const each = async (act: (words: (typeof WORDS)[keyof typeof WORDS], name: string) => Promise<void>) => {
				for (const [size, viewport] of VIEWPORTS)
					for (const [language, words] of Object.entries(WORDS)) {
						const { identifier } = (await b.call("Page.addScriptToEvaluateOnNewDocument", {
							source: `Object.defineProperty(navigator, "languages", { get: () => ["${language}"] });`,
						})) as { identifier: string };
						// The page before, in the other language, reports until it is gone.
						await b.call("Page.navigate", { url: "about:blank" });
						await b.wait("location.href === 'about:blank'");
						const before = b.errors.length;
						await b.size(viewport);
						await act(words, `${size}-${language}`);
						await b.call("Page.removeScriptToEvaluateOnNewDocument", { identifier });
						// In Vietnamese the page reports each word of Pi's and of the rest of Bots that has none.
						const missing = language === "vi" ? /kind: messages/ : /^$/;
						errors.push(...b.errors.slice(before).filter((error) => !missing.test(String(error))));
					}
			};
			const says = (inside: string, text: string) =>
				b.wait(`document.querySelector('${inside}')?.textContent.includes("${text}")`);

			await each(async (words, name) => {
				await p.open(`/at/w/${pi}/t/${goat}?app=${BotsApp}`);
				const part = `section[aria-label="${words.waits}"]`;
				await says(part, words.met);
				await says(part, words.held);
				await b.evaluate(`document.querySelector('${part}').scrollIntoView({ block: "center" })`);
				await shot(`waits-${name}`);
			});
			const rows = "document.querySelectorAll('[data-bot-wait]').length";
			assert.equal(await b.evaluate(rows), 4);
			await b.evaluate("document.querySelector('[data-bot-wait] button').click()");
			await b.wait(`${rows} === 3`);

			const why = "It has to know.";
			await agentAsks(
				p.server.host,
				session,
				Question,
				{ input: { question: "Which cart should I fix first?" }, why },
				context,
			);
			await agentAsks(p.server.host, session, Question, { input: { question: LONG }, why }, context);
			await each(async (words, name) => {
				await p.open("/");
				await b.wait("document.querySelector('[data-door-badge]') !== null");
				assert.equal(await b.evaluate("document.querySelector('[data-bot-reminder]')"), null);
				await b.click("[data-door]");
				// On a phone the lists are folded at first.
				if (name.startsWith("390")) await b.click("[data-door-sheet] h3 > button[aria-expanded=false]");
				const part = `[data-door-sheet] section[aria-label="${words.reminder}"]`;
				await b.wait(`document.querySelector('${part} button') !== null`);
				// Stop all work and each request move what is below them as they come, also from under a click.
				await b.wait("document.querySelector('[data-stop-all] button') !== null");
				for (const question of ["Which cart should I fix first?", LONG])
					await b.wait(
						`[...document.querySelectorAll('[data-door-sheet] button')].some((one) => one.textContent.includes("${question}"))`,
					);
				await b.settled("[data-sheet-frame]");
				await b.click(`${part} button`);
				await b.wait(`document.querySelector('${part} [role=combobox]') !== null`);
				await b.evaluate(`document.querySelector('${part}').scrollIntoView({ block: "center" })`);
				await shot(`reminder-set-${name}`);
			});
			await b.click("[role=combobox]");
			await b.wait("document.querySelectorAll('[role=option]').length > 1");
			await b.evaluate(
				"[...document.querySelectorAll('[role=option]')].find((one) => one.textContent.includes('4')).click()",
			);
			const store = () => asServer((ctx) => remindAll(Date.now() + 5 * HOUR, p.server.host, ctx));
			await b.wait("document.querySelector('[data-door-sheet] [role=combobox]').textContent.includes('4')");
			await store();
			await each(async (words, name) => {
				await p.open(`/w/${pi}/${session}`);
				await says("[data-bot-reminder]", words.waited);
				await shot(`reminder-${name}`);
			});
			await b.evaluate("[...document.querySelectorAll('[data-bot-reminder] button')].at(-1).click()");
			await b.wait("document.querySelector('[data-bot-reminder]') === null");
			await store();
			await p.open("/");
			await b.wait("document.querySelector('[data-door-badge]') !== null");
			assert.equal(await b.evaluate("document.querySelector('[data-bot-reminder]')"), null);
			assert.deepEqual(errors, []);
		} finally {
			await p.close(context);
		}
	},
);
