// The calendar on a coordinator's page in a real browser on a real server, in English and Vietnamese. Runs with
// PI_ROAM_BROWSER_TESTS=1 and CHROMIUM_BIN; screenshots go to PI_ROAM_SHOTS:
// node --import @earendil-works/pi-roam/v1/testing/register --test calendar/test/browser.test.ts
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	type FolderPath,
	type PiRoamPrincipal,
	sessionOf,
	until,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { FileVaultKind } from "@earendil-works/pi-roam/v1/secrets";
import { makeThing, makeWorkspace, OneThing, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { DESKTOP, openPage, owner, PHONE } from "@earendil-works/pi-roam/v1/testing";
import { CoordinatorKind } from "../../contract.ts";
import { JobStore } from "../../jobs/store.ts";
import { CalendarStore } from "../store.ts";
import { event, google } from "./google.ts";
import { KEY, LINK } from "./link.ts";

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
	en: { part: "Google Calendar", connect: "Connect", test: "Test", remove: "Remove", replace: "Replace link" },
	vi: { part: "Google Lịch", connect: "Kết nối", test: "Kiểm tra", remove: "Gỡ bỏ", replace: "Thay liên kết" },
} as const;

it(
	"connects, tests and removes a calendar, at both widths, in both languages",
	{ skip, timeout: 170_000 },
	async () => {
		const calendar = await google();
		const p = await openPage({ plugins: [ROOT], as: owner, viewport: VIEWPORTS[0][1] }, context);
		const b = p.browser;
		const asServer = <A>(act: (ctx: Ctx<PiRoamPrincipal>) => Promise<A>) => p.server.host.root(act, context);
		try {
			const { pi, session, goat } = await asServer(async (ctx) => {
				const things = await ctx.get(Things, {});
				const pi = await things.pi({}, ctx);
				await until((await ctx.get(OneThing, { kind: FileVaultKind.name })).thing, (id) => id !== "", ctx);
				const by = { kind: "person", person: p.as.person } as const;
				const { thing: goat } = await makeThing(
					things,
					CoordinatorKind,
					{ workspace: pi, name: "Goat", input: {}, by },
					ctx,
				);
				const made = await makeWorkspace(
					things,
					SessionWorkspace,
					{ workspace: pi, name: "Goat's", input: {}, by },
					ctx,
				);
				const session = sessionOf(made.workspace);
				await withTicks(await ctx.get(CoordinatorKind.contract, { workspace: pi, thing: goat }), "edit")!.takeOn(
					{ session },
					ctx,
				);
				return { pi, session, goat };
			});
			await p.open(`/w/${pi}/${session}`);
			await b.wait("document.body.textContent.includes('Start of conversation')");
			// The page's own link to the coordinator, in the rail.
			await b.wait(`document.querySelector('a[href*="${goat}"]') !== null`);
			const page = await b.evaluate<string>(`document.querySelector('a[href*="${goat}"]').getAttribute("href")`);
			for (const [size, viewport] of VIEWPORTS)
				for (const [language, words] of Object.entries(WORDS)) {
					const { identifier } = (await b.call("Page.addScriptToEvaluateOnNewDocument", {
						source: `Object.defineProperty(navigator, "languages", { get: () => ["${language}"] });`,
					})) as { identifier: string };
					const shot = (name: string) => b.screenshot(join(SHOTS, `calendar-${size}-${language}-${name}.png`));
					const PART = `document.querySelector('section[aria-label="${words.part}"]')`;
					const SHEET = "document.querySelector('[role=dialog]')";
					const press = async (inside: string, name: string) => {
						const button = `[...(${inside}?.querySelectorAll("button") ?? [])].find((one) => one.textContent.trim() === "${name}" && !one.disabled)`;
						await b.wait(`${button} !== undefined`);
						await b.evaluate(`${button}.click()`);
					};
					const fits = async () =>
						assert.ok(
							await b.evaluate("document.documentElement.scrollWidth <= innerWidth"),
							"nothing scrolls sideways",
						);
					const drawn = async (name: string) => {
						await b.evaluate(`${PART}.scrollIntoView({ block: "center" })`);
						await fits();
						await shot(name);
					};
					const before = b.errors.length;
					await b.size(viewport);
					await p.open(page);
					await b.wait(`${PART} !== null`);
					await drawn("off");
					await press(PART, words.connect);
					await b.wait(`${SHEET}?.querySelector("input[type=password]") != null`);
					await b.settled("[role=dialog]");
					await fits();
					await shot("form");
					await b.type("[role=dialog] input[type=password]", LINK);
					calendar.has(...event("a", "Dentist", 0));
					await press(SHEET, words.connect);
					await b.wait(`${SHEET} === null && !${PART}.textContent.includes("${words.connect}.")`);
					await drawn("works");
					assert.ok(!(await b.evaluate<string>("document.documentElement.outerHTML")).includes(KEY));
					calendar.has(...event("a", "Odd", 0, "RRULE:FREQ=DAILY;BYHOUR=9"));
					await press(PART, words.test);
					await b.wait(`${PART}.textContent.includes(": 1.")`);
					calendar.answers((_request, response) => void response.writeHead(404).end());
					await press(PART, words.test);
					await b.wait(`${PART}.textContent.includes("${language === "en" ? "refused" : "từ chối"}")`);
					await drawn("refused");
					await press(PART, words.remove);
					await b.wait(`${SHEET} !== null`);
					await b.settled("[role=dialog]");
					await fits();
					await shot("remove");
					await press(SHEET, words.remove);
					await b.wait(`${SHEET} === null && ${PART}.textContent.includes("${words.connect}")`);
					await b.call("Page.removeScriptToEvaluateOnNewDocument", { identifier });
					// In Vietnamese the page reports each word of Pi's and of the rest of Bots that has none.
					const missing = language === "vi" ? /kind: messages/ : /^$/;
					const errors = b.errors.slice(before);
					assert.deepEqual(
						errors.filter((error) => !missing.test(String(error))),
						[],
					);
				}
		} finally {
			await p.close(context);
			await calendar.close();
		}
	},
);

it("says on a job's request that other people's words may be in it", { skip, timeout: 110_000 }, async () => {
	const p = await openPage({ plugins: [ROOT], as: owner, viewport: VIEWPORTS[0][1] }, context);
	const b = p.browser;
	const asServer = <A>(act: (ctx: Ctx<PiRoamPrincipal>) => Promise<A>) => p.server.host.root(act, context);
	try {
		const folder = join(p.server.home, "shop");
		await mkdir(folder);
		const { pi, project, job } = await asServer(async (ctx) => {
			const things = await ctx.get(Things, {});
			const pi = await things.pi({}, ctx);
			const by = { kind: "person", person: p.as.person } as const;
			const machine = await until(
				(await ctx.get(OneThing, { kind: ThisDevice.name })).thing,
				(id) => id !== "",
				ctx,
			);
			const input = { machine, folder: folder as FolderPath } as never;
			const { workspace: project } = await makeWorkspace(
				things,
				Project,
				{ workspace: pi, name: "Shop", input, by },
				ctx,
			);
			const at = { workspace: pi, name: "Goat's", input: {}, by };
			const session = sessionOf((await makeWorkspace(things, SessionWorkspace, at, ctx)).workspace);
			const { thing: goat } = await makeThing(
				things,
				CoordinatorKind,
				{ workspace: pi, name: "Goat", input: {}, by },
				ctx,
			);
			const edit = withTicks(await ctx.get(CoordinatorKind.contract, { workspace: pi, thing: goat }), "edit")!;
			await edit.takeOn({ session }, ctx);
			await (await ctx.get(CalendarStore, {})).note({ session, mark: "full" }, ctx);
			const job = await p.server.host.root(
				async (own) => {
					const held = await own.get(CoordinatorKind.contract, { workspace: session as never, thing: goat });
					const said = { title: "Fix the cart", goal: "Make the total\u202e right.", doneWhen: "The tests pass." };
					return (await withTicks(held, "work")!.openJob({ project, ...said }, own)).job;
				},
				context,
				{ principal: { kind: "worker", session } },
			);
			return { pi, project, job };
		});
		let request: string | null = null;
		for (let tries = 0; request === null; tries++) {
			assert.ok(tries < 200, "nobody is asked");
			await new Promise((done) => setTimeout(done, 50));
			request = await asServer(
				async (ctx) => (await (await ctx.get(JobStore, {})).jobs.one.page({ id: job }, 1, ctx)).items[0]!.request,
			);
		}
		for (const [size, viewport] of VIEWPORTS) {
			await b.size(viewport);
			await p.open(`/w/${pi}/${project}/-/~inbox/${request}?app=pi.coding.app`);
			for (const words of [
				"words of other people may be in this text",
				"lời của người khác",
				"Make the total\\\\u{202e} right.",
			])
				await b.wait(`document.body.textContent.includes("${words}")`);
			assert.ok(await b.evaluate("document.documentElement.scrollWidth <= innerWidth"), "nothing scrolls sideways");
			await b.screenshot(join(SHOTS, `calendar-${size}-job-request.png`));
		}
		assert.deepEqual(b.errors, []);
	} finally {
		await p.close(context);
	}
});
