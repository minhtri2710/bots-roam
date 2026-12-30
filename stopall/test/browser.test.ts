// "Stop all work" in a real browser on a real server, with a job whose agent doesn't end at once, and the request to open a
// job: at 1280 and 390, in English and Vietnamese. Runs with PI_ROAM_BROWSER_TESTS=1 and CHROMIUM_BIN; screenshots go to
// PI_ROAM_SHOTS.
// node --import @earendil-works/pi-roam/v1/testing/register --test stopall/test/browser.test.ts
import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	type FolderPath,
	idOf,
	type PiRoamPrincipal,
	sessionOf,
	ThingsList,
	until,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { makeThing, makeWorkspace, OneThing, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionDefaultsKind, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	callAnswer,
	DESKTOP,
	ids,
	openPage,
	owner,
	PHONE,
	TEST_MODEL_PROVIDER,
	testModelProvider,
} from "@earendil-works/pi-roam/v1/testing";
import { BotKind, CoordinatorKind } from "../../contract.ts";
import { JobStore } from "../../jobs/store.ts";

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
		stop: "Stop all work",
		allows: "Approving also allows a push",
		stopping: "Stopping",
		ending: "Still ending",
		ended: "has ended",
		goOn: "Go on",
	},
	vi: {
		stop: "Dừng mọi việc",
		allows: "Đồng ý cũng là cho phép push",
		stopping: "Đang dừng",
		ending: "Đang kết thúc",
		ended: "đều đã kết thúc",
		goOn: "Tiếp tục",
	},
} as const;
const SHEET = "[data-door-sheet]";
const PART = "[data-stop-all]";
/** What it did, and Go on: once it was pressed. */
const STOPPED = "[data-stopped]";

/** Holds a stopped command's result back until the file `let-go` is there. */
const heldBack = (folder: string) => `
import { existsSync } from "node:fs";
import { contribute, defineFacet, plugin } from "@earendil-works/pi-roam/v1";
import { defineExtension, hook, ToolTask } from "@earendil-works/pi-roam/v1/worker";
import { HarnessPlugins } from "@earendil-works/pi-roam/v1/worker/harness";
const stubborn = plugin("test.stubborn");
const afterTool = async (call) => {
	if (!JSON.stringify(call).includes("stubborn")) return undefined;
	while (!existsSync(${JSON.stringify(join(folder, "let-go"))})) await new Promise((done) => setTimeout(done, 50));
	return undefined;
};
export default defineFacet((host) =>
	contribute(host, stubborn.id("hold"), (part) =>
		part.contribute(HarnessPlugins, [defineExtension({ name: stubborn.id("hold"), hooks: [hook(ToolTask, { afterTool })] })]),
	),
);
`;

it(
	"stops all work from the door, on a wide page and a phone, in both languages",
	{ skip, timeout: 170_000 },
	async () => {
		const stubborn = await mkdtemp(join(tmpdir(), "bots-stubborn-"));
		const manifest = { name: "test.stubborn", version: "1.0.0", title: "Stubborn", description: "For a test." };
		await writeFile(join(stubborn, "plugin.json"), JSON.stringify(manifest));
		await writeFile(join(stubborn, "package.json"), JSON.stringify({ name: "stubborn", type: "module" }));
		await symlink(join(ROOT, "node_modules"), join(stubborn, "node_modules"));
		await writeFile(join(stubborn, "worker.ts"), heldBack(stubborn));
		const plugins = [ROOT, TEST_MODEL_PROVIDER, stubborn];
		const p = await openPage({ plugins, as: owner, viewport: VIEWPORTS[0][1] }, context);
		const asServer = <A>(act: (ctx: Ctx<PiRoamPrincipal>) => Promise<A>) => p.server.host.root(act, context);
		try {
			const { browser: b } = p;
			const by = { kind: "person", person: p.as.person } as const;
			const pi = await asServer(async (ctx) => (await ctx.get(Things, {})).pi({}, ctx));
			const works = () => callAnswer("bash", { command: "echo stubborn; sleep 600" });
			const script = [works(), works(), works(), "Never."];
			const provider = await testModelProvider(p.server, { workspace: pi, by: p.as, script }, context);
			const model = { provider, model: ids.model("faux-1"), thinking: "off" } as const;
			const [job, ...more] = await asServer(async (ctx) => {
				const things = await ctx.get(Things, {});
				const machine = await until(
					(await ctx.get(OneThing, { kind: ThisDevice.name })).thing,
					(id) => id !== "",
					ctx,
				);
				const goat = { workspace: pi, name: "Goat", input: {}, by };
				const coordinator = (await makeThing(things, CoordinatorKind, goat, ctx)).thing;
				const at = { workspace: pi, name: "Goat's", input: { model }, by };
				const asker = sessionOf((await makeWorkspace(things, SessionWorkspace, at, ctx)).workspace);
				const held = await ctx.get(CoordinatorKind.contract, { workspace: pi, thing: coordinator });
				await withTicks(held, "edit")!.takeOn({ session: asker }, ctx);
				const add = async (projectName: string, title: string, state: "asked" | "opening") => {
					const folder = join(p.server.home, projectName);
					await mkdir(folder);
					const input = { machine, folder: folder as FolderPath } as never;
					const made = { workspace: pi, name: projectName, input, by };
					const project = (await makeWorkspace(things, Project, made, ctx)).workspace;
					const own = async (kind: typeof BotKind | typeof SessionDefaultsKind) => {
						const { list } = await ctx.get(ThingsList, { workspace: project, kind: kind.name, from: "" });
						return (await until(list, (now) => now.rows.some(({ from }) => from === null), ctx)).rows.find(
							({ from }) => from === null,
						)!;
					};
					const thing = idOf(SessionDefaultsKind, await own(SessionDefaultsKind))!;
					const defaults = await ctx.get(SessionDefaultsKind.contract, { workspace: project, thing });
					await withTicks(defaults, "edit")!.setFields({ model }, ctx);
					const bot = idOf(BotKind, await own(BotKind))!;
					const edit = withTicks(await ctx.get(BotKind.contract, { workspace: project, thing: bot }), "edit")!;
					await edit.setJobs({ mode: state === "asked" ? "ask" : "on", max: 3 }, ctx);
					const said = {
						title,
						goal: "Make the total right, also with a voucher.",
						doneWhen: "The cart tests pass.",
					};
					// As its agent does, which wakes the loop of the jobs.
					const opens = async (own: Ctx<PiRoamPrincipal>) => {
						const boss = await own.get(CoordinatorKind.contract, {
							workspace: asker as never,
							thing: coordinator,
						});
						return withTicks(boss, "work")!.openJob({ project, ...said, byPerson: true }, own);
					};
					return (await p.server.host.root(opens, context, { principal: { kind: "worker", session: asker } })).job;
				};
				await add("Docs", "Describe the vouchers", "asked");
				return [
					await add("Shop", "Fix the total of the cart", "opening"),
					await add("Site", "Write the guide", "opening"),
					await add("Mail", "Sort the letters", "opening"),
				] as const;
			});
			const becomes = (state: string, id = job) =>
				asServer(async (ctx) => {
					const { jobs } = await ctx.get(JobStore, {});
					for (let tries = 0; ; tries++) {
						const [row] = (await jobs.one.page({ id }, 1, ctx)).items;
						if (row?.state === state) return row;
						assert.ok(tries < 300, `the job is ${row?.state}, not ${state}`);
						await new Promise((done) => setTimeout(done, 100));
					}
				});
			const running = await becomes("running");
			assert.ok(running.session);
			for (const id of more) await becomes("running", id);

			const opened = async () => {
				await p.open("/");
				await b.wait("document.querySelector('[data-door-badge]') !== null");
				await b.click("[data-door]");
				await b.wait(`document.querySelector("${PART} button, ${STOPPED} button") !== null`);
				await b.settled("[data-sheet-frame]");
			};
			/** On a phone the lists are folded at first. */
			const unfold = async (name: string) => {
				if (name.startsWith("390")) await b.click(`${SHEET} h3 > button[aria-expanded=false]`);
			};
			const fits = async () => {
				assert.ok(await b.evaluate("document.documentElement.scrollWidth <= innerWidth"));
				const sheet = `document.querySelector("${SHEET}")`;
				assert.ok(await b.evaluate(`${sheet} === null || ${sheet}.scrollWidth <= ${sheet}.clientWidth`));
			};
			const press = async (inside: string, text: string) => {
				const all = `[...document.querySelectorAll('${inside} button')].filter((e) => e.textContent.trim() === "${text}")`;
				await b.wait(`${all}.length > 0`);
				await b.evaluate(`${all}.at(-1).click()`);
			};
			const says = (text: string) => b.wait(`document.querySelector("${STOPPED}")?.textContent.includes("${text}")`);
			const errors: unknown[] = [];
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
						await opened();
						await act(words, `${size}-${language}`);
						await b.call("Page.removeScriptToEvaluateOnNewDocument", { identifier });
						// In Vietnamese the page reports each word of Pi's and of the rest of Bots that has none.
						const missing = language === "vi" ? /kind: messages/ : /^$/;
						errors.push(...b.errors.slice(before).filter((error) => !missing.test(String(error))));
					}
			};
			const shot = async (name: string) => {
				await fits();
				await b.screenshot(join(SHOTS, `stop-${name}.png`));
			};

			await each(async (words, name) => {
				await shot(`before-${name}`);
				await press(PART, words.stop);
				await b.wait("document.querySelectorAll('[role=dialog]').length > 1");
				await b.wait("document.getAnimations().length === 0");
				await shot(`confirm-${name}`);
				await opened();
				await unfold(name);
				await b.click(`${SHEET} [data-ask]`);
				await b.wait(`document.body.textContent.includes("${words.allows}")`);
				// It lies over the coordinator's sheet.
				await b.wait("document.getAnimations().length === 0");
				assert.ok(await b.evaluate(`document.querySelector("${SHEET}") !== null`));
				await shot(`request-${name}`);
			});
			assert.equal((await becomes("running")).stoppedBy, null, "looking stops nothing");
			await opened();
			const { stop } = WORDS.en;
			await press(PART, stop);
			await b.wait("document.querySelectorAll('[role=dialog]').length > 1");
			await press("[role=dialog]", stop);
			await says("Still at work: the main agent");
			/** Whether nothing that scrolls or clips cuts the button off. */
			const inView = (text: string) =>
				b.evaluate(`(() => {
					const button = [...document.querySelectorAll("${STOPPED} button")].find((e) => e.textContent.trim() === "${text}");
					const { top, bottom } = button.getBoundingClientRect();
					if (top < 0 || bottom > innerHeight) return false;
					for (let at = button.parentElement; at !== null; at = at.parentElement) {
						if (getComputedStyle(at).overflowY === "visible") continue;
						const edge = at.getBoundingClientRect();
						if (top < edge.top || bottom > edge.bottom) return false;
					}
					return true;
				})()`);
			await each(async (words, name) => {
				await says(words.ending);
				await b.wait(`document.querySelectorAll('${STOPPED} section li').length === 3`);
				await shot(`ending-${name}`);
				assert.ok(await inView(words.goOn), `Go on is cut off: ${name}`);
				await unfold(name);
				await b.evaluate(`document.querySelector('[data-bot-job="${job}"]').scrollIntoView({ block: "center" })`);
				assert.match(await b.text(`[data-bot-job="${job}"]`), new RegExp(words.stopping));
				await shot(`stopping-${name}`);
			});
			await writeFile(join(stubborn, "let-go"), "");
			for (const id of [job, ...more]) await becomes("stopped", id);
			await each(async (words, name) => {
				await says(words.ended);
				await shot(`ended-${name}`);
			});
			await opened();
			await press(STOPPED, "Go on");
			await b.wait(`document.querySelector("${PART}").textContent.trim() === "${stop}"`);
			assert.equal((await becomes("stopped")).stoppedBy, p.as.person);
			assert.deepEqual(errors, []);
		} finally {
			await p.close(context);
			await rm(stubborn, { recursive: true, force: true });
		}
	},
);
