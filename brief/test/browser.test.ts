// The brief in a real browser on a real server: turned on in the settings, shown there, and read in the session. Runs with
// PI_ROAM_BROWSER_TESTS=1 and CHROMIUM_BIN; screenshots go to PI_ROAM_SHOTS. With the server register, as the door's:
// node --import @earendil-works/pi-roam/v1/testing/register --test brief/test/browser.test.ts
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
	idOf,
	type PiRoamPrincipal,
	Question,
	sessionOf,
	ThingsList,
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
	ids,
	openPage,
	owner,
	PHONE,
	TEST_MODEL_PROVIDER,
	testModelProvider,
} from "@earendil-works/pi-roam/v1/testing";
import { BotKind, CoordinatorKind, SettingsKind } from "../../contract.ts";
import { JobStore, type Step } from "../../jobs/store.ts";
import { LookStore } from "../../looks/store.ts";
import { giveBriefs } from "../brief.ts";
import { storedOf } from "../store.ts";
import { wordsIn } from "../text.ts";
import { nextAt } from "../time.ts";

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

for (const language of ["vi", "en"] as const)
	it(`is turned on, shown and read in ${language}`, { skip, timeout: 110_000 }, async () => {
		const t = wordsIn(language);
		const p = await openPage({ plugins: [ROOT, TEST_MODEL_PROVIDER], as: owner, viewport: VIEWPORTS[0][1] }, context);
		const { browser: b, server } = p;
		const asServer = <A>(act: (ctx: Ctx<PiRoamPrincipal>) => Promise<A>) => server.host.root(act, context);
		try {
			const by = { kind: "person", person: p.as.person } as const;
			const folder = join(server.home, "shop");
			await mkdir(folder);
			const pi = await asServer(async (ctx) => (await ctx.get(Things, {})).pi({}, ctx));
			const provider = await testModelProvider(server, { workspace: pi, by: p.as, script: ["Noted."] }, context);
			const { coordinator, session, asking, settings } = await asServer(async (ctx) => {
				const things = await ctx.get(Things, {});
				const settings = await until(
					(await ctx.get(OneThing, { kind: SettingsKind.name })).thing,
					(id) => id !== "",
					ctx,
				);
				const machine = await until(
					(await ctx.get(OneThing, { kind: ThisDevice.name })).thing,
					(id) => id !== "",
					ctx,
				);
				const of = { machine, folder: folder as FolderPath } as never;
				const { workspace: project } = await makeWorkspace(
					things,
					Project,
					{ workspace: pi, name: "Shop", input: of, by },
					ctx,
				);
				const { list } = await ctx.get(ThingsList, { workspace: project, kind: BotKind.name, from: "" });
				const [bot] = (await until(list, (now) => now.rows.length > 0, ctx)).rows;
				const goat = { workspace: pi, name: "Goat", input: {}, by };
				const coordinator = (await makeThing(things, CoordinatorKind, goat, ctx)).thing;
				const input = { model: { provider, model: ids.model("faux-1"), thinking: "off" } } as const;
				const newSession = async (workspace: typeof pi, name: string) =>
					sessionOf(
						(await makeWorkspace(things, SessionWorkspace, { workspace, name, input, by }, ctx)).workspace,
					);
				const session = await newSession(pi, "Goat's");
				const held = await ctx.get(CoordinatorKind.contract, { workspace: pi, thing: coordinator });
				await withTicks(held, "edit")!.takeOn({ session }, ctx);
				const store = await ctx.get(JobStore, {});
				const add = async (title: string, to: Step) => {
					const job = {
						...{ bot: idOf(BotKind, bot!)!, coordinator, coordinatorName: "Goat", project, projectName: "Shop" },
						...{ asker: session, title, goal: "Make the cart right.", doneWhen: "The cart tests pass." },
					};
					const { id } = await store.ask({ job, state: "opening", max: 99 }, ctx);
					await store.step({ id, from: ["opening"], to }, ctx);
				};
				await add("Speed up the cart", { state: "failed", why: "run-failed" });
				await add("Fix the total", { state: "running" });
				await add("Update the prices", { state: "closed", closed: { outcome: "accepted", by, note: "" } });
				const rules = await ctx.get(SettingsKind.contract, { workspace: pi, thing: settings as never });
				await withTicks(rules, "edit")!.set({ looks: { on: true } }, ctx);
				const looks = await ctx.get(LookStore, {});
				const url = "https://github.com/acme/shop/pull/7";
				const says = { worth: false, text: 'Pull request #7 "Add a cart" was merged' };
				const of2 = { coordinator, project, name: "Shop", broken: "", everyMs: 60_000, at: Date.now() as EpochMs };
				await looks.saw({ ...of2, seen: [{ part: "git", seen: [] }] }, ctx);
				await looks.saw(
					{ ...of2, seen: [{ part: "git", seen: [{ item: "pull:7", print: "1", url, says }] }] },
					ctx,
				);
				return { coordinator, session, settings, asking: await newSession(project, "Fix the cart") };
			});
			const question = "Which cart should the new total count, the one of the guest or the one of the account?";
			await agentAsks(server.host, asking, Question, { input: { question }, why: "It has to know." }, context);
			if (language === "vi")
				await b.call("Page.addScriptToEvaluateOnNewDocument", {
					source: 'Object.defineProperty(navigator, "languages", { get: () => ["vi-VN"] });',
				});
			const shot = (name: string) => b.screenshot(join(SHOTS, `brief-${language}-${name}.png`));
			const text = (query: string) =>
				b.evaluate<string>(`document.querySelector(${JSON.stringify(query)}).innerText`);
			const press = async (label: string) => {
				const find = `[...document.querySelectorAll("${CARD} *")].filter((e) => (e.getAttribute("aria-label") ?? e.textContent).trim() === ${JSON.stringify(label)}).at(-1)`;
				await b.wait(`${find} !== undefined && ${find}.closest(":disabled, [aria-disabled=true]") === null`);
				await b.evaluate(
					`(() => { const e = ${find}; e.setAttribute("data-press", ""); e.scrollIntoView({ block: "center" }); })()`,
				);
				await b.click("[data-press]");
				await b.evaluate(`document.querySelector("[data-press]")?.removeAttribute("data-press")`);
			};
			const CARD = "[data-brief-of]";
			const says = [
				t.needs,
				question,
				t.state.failed,
				t.done,
				"Update the prices",
				t.working,
				"Fix the total",
				t.held,
			];
			const check = async (query: string) => {
				const said = await text(query);
				for (const one of says) assert.ok(said.includes(one), `${one} in ${said}`);
				assert.ok(await b.evaluate("document.documentElement.scrollWidth <= innerWidth"), "it fits");
				const wide = `(() => { const e = document.querySelector(${JSON.stringify(query)}); return e.scrollWidth <= e.clientWidth; })()`;
				assert.ok(await b.evaluate(wide), "the brief fits");
			};
			const rowNowOf = () => asServer((ctx) => storedOf(coordinator, ctx));
			for (const [size, viewport] of VIEWPORTS) {
				await b.size(viewport);
				await p.open(`/w/${pi}/t/${settings}/settings`);
				await b.wait(`document.querySelector("${CARD}") !== null`);
				if (size === "1280") {
					assert.equal(await rowNowOf(), undefined, "off at first");
					await press(t.from("Goat"));
					for (let tries = 0; tries < 100 && (await rowNowOf())?.on !== true; tries++)
						await new Promise((done) => setTimeout(done, 50));
				}
				const row = (await rowNowOf())!;
				assert.deepEqual([row.on, row.minute, row.language, row.last], [true, 480, language, null]);
				assert.equal(row.zone, Intl.DateTimeFormat().resolvedOptions().timeZone);
				await press(t.show);
				await b.wait(`document.querySelector("[data-brief-shown] [data-bots-brief]") !== null`);
				await check("[data-brief-shown] [data-bots-brief]");
				await b.evaluate(`document.querySelector("${CARD}").scrollIntoView({ block: "start" })`);
				await shot(`settings-${size}`);
				await b.evaluate(`document.querySelector("[data-brief-shown]").scrollIntoView({ block: "end" })`);
				await shot(`shown-${size}`);
			}
			await asServer(async (ctx) => {
				const row = (await storedOf(coordinator, ctx))!;
				await giveBriefs(nextAt(row, Date.now()), server.host, ctx);
			});
			for (const [size, viewport] of VIEWPORTS) {
				await b.size(viewport);
				await p.open(`/w/${pi}/${session}`);
				await b.wait(`document.querySelector("[data-bots-brief]") !== null`);
				await check("[data-bots-brief]");
				assert.equal(await b.evaluate('document.querySelectorAll("[data-bots-brief]").length'), 1);
				await shot(`session-${size}`);
			}
		} finally {
			await p.close(context);
		}
	});
