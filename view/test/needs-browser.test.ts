// Presses under "Needs you" while its jobs come, go and change their places, in a real browser on a real server: in the
// coordinator's sheet, at 1280 with a mouse and at 380 with a finger. Runs with PI_ROAM_BROWSER_TESTS=1 and CHROMIUM_BIN.
// node --import @earendil-works/pi-roam/v1/testing/register --test view/test/needs-browser.test.ts
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { it } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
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
} from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { makeThing, makeWorkspace, OneThing, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	DESKTOP,
	openPage,
	owner,
	PHONE,
	TEST_MODEL_PROVIDER,
	testModelProvider,
} from "@earendil-works/pi-roam/v1/testing";
import { BotKind, CoordinatorKind } from "../../contract.ts";
import { JobStore, type Step } from "../../jobs/store.ts";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const SHOTS = process.env.PI_ROAM_SHOTS ?? "/tmp/pi-roam-shots/";
const skip =
	process.env.PI_ROAM_BROWSER_TESTS === "1" && process.env.CHROMIUM_BIN !== undefined
		? false
		: "needs PI_ROAM_BROWSER_TESTS=1 and CHROMIUM_BIN";
const NAMES = ["A", "B", "C", "D", "E"] as const;
type Name = (typeof NAMES)[number];
const FAILED: Step = { state: "failed", why: "run-failed" };
const ACCEPTED: Step = { state: "closed", closed: { outcome: "accepted", by: { kind: "plugin" }, note: "" } };
/** Longer than the list keeps still after a press, and than one is dropped after its rows moved. */
const REST = 3_300;

async function world(viewport: typeof DESKTOP) {
	const p = await openPage({ plugins: [ROOT, TEST_MODEL_PROVIDER], as: owner, viewport }, context);
	const asServer = <A>(act: (ctx: Ctx<PiRoamPrincipal>) => Promise<A>) => p.server.host.root(act, context);
	// Without a model Pi asks for one, over the list.
	const workspace = await asServer(async (ctx) => (await ctx.get(Things, {})).pi({}, ctx));
	await testModelProvider(p.server, { workspace, by: p.as, script: [] }, context);
	const by = { kind: "person", person: p.as.person } as const;
	const folder = join(p.server.home, "shop");
	await mkdir(folder);
	const ids = await asServer(async (ctx) => {
		const things = await ctx.get(Things, {});
		const pi = await things.pi({}, ctx);
		const { thing } = await ctx.get(OneThing, { kind: ThisDevice.name });
		const machine = await until(thing, (id) => id !== "", ctx);
		const input = { machine, folder: folder as FolderPath } as never;
		const { workspace: project } = await makeWorkspace(
			things,
			Project,
			{ workspace: pi, name: "Shop", input, by },
			ctx,
		);
		const bots = await ctx.get(ThingsList, { workspace: project, kind: BotKind.name, from: "" });
		const [row] = (await until(bots.list, (now) => now.rows.length > 0, ctx)).rows;
		const { thing: coordinator } = await makeThing(
			things,
			CoordinatorKind,
			{ workspace: pi, name: "Goat", input: {}, by },
			ctx,
		);
		const chat = await makeWorkspace(things, SessionWorkspace, { workspace: pi, name: "Goat's", input: {}, by }, ctx);
		const store = await ctx.get(JobStore, {});
		const made = {} as Record<Name, string>;
		for (const name of NAMES) {
			const job = {
				...{ bot: idOf(BotKind, row!)!, coordinator, coordinatorName: "Goat", project, projectName: "Shop" },
				...{ asker: sessionOf(chat.workspace), title: `Job ${name}`, goal: "G.", doneWhen: "D." },
			};
			const { id } = await store.ask({ job, state: "opening", max: 9 }, ctx);
			const report = { outcome: "done", summary: "Done.", evidence: "" } as const;
			await store.step({ id, from: ["opening"], to: { state: "reported", report } }, ctx);
			made[name] = id;
			await sleep(5);
		}
		return made;
	});
	const step = (name: Name, to: Step) =>
		asServer(async (ctx) => {
			await (await ctx.get(JobStore, {})).step({ id: ids[name], from: ["reported", "failed"], to }, ctx);
		});
	const stateOf = (name: Name) =>
		asServer(
			async (ctx) => (await (await ctx.get(JobStore, {})).jobs.one.page({ id: ids[name] }, 1, ctx)).items[0]!.state,
		);
	return { p, b: p.browser, ids, step, stateOf };
}

for (const [size, viewport] of [
	["1280", { ...DESKTOP, width: 1280 }],
	["380", { ...PHONE, width: 380 }],
] as const)
	it(
		`presses the job that was meant, whatever the list does meanwhile, at ${size}`,
		{ skip, timeout: 120_000 },
		async () => {
			const { p, b, ids, step, stateOf } = await world(viewport);
			try {
				const isPhone = size === "380";
				const ROW = "[data-door-sheet] [data-bot-job]";
				const order = () =>
					b.evaluate<string>(
						`[...document.querySelectorAll("${ROW}")].map((e) => e.querySelector("p").textContent.slice(4)).join("")`,
					);
				const lists = async (all: string) => {
					await b.wait(
						`[...document.querySelectorAll("${ROW}")].map((e) => e.querySelector("p").textContent.slice(4)).join("") === "${all}"`,
					);
				};
				const button = (name: Name, words: string) =>
					`[...document.querySelectorAll('[data-door-sheet] [data-bot-job="${ids[name]}"] button')].find((e) => /^${words}/.test(e.textContent))`;
				const isOpen = (name: Name) =>
					b.evaluate<boolean>(`${button(name, "(Details|Fewer)")}?.ariaExpanded === "true"`);
				const placeOf = async (name: Name, words: string) => {
					await b.evaluate(`${button(name, words)}.scrollIntoView({ block: "center" })`);
					await sleep(100);
					return b.evaluate<{ x: number; y: number }>(
						`(() => { const r = ${button(name, words)}.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`,
					);
				};
				type Point = { x: number; y: number };
				const down = (at: Point, clickCount = 1) =>
					isPhone
						? b.call("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [at] })
						: b.call("Input.dispatchMouseEvent", {
								type: "mousePressed",
								...at,
								button: "left",
								buttons: 1,
								clickCount,
							});
				const up = (at: Point, clickCount = 1) =>
					isPhone
						? b.call("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] })
						: b.call("Input.dispatchMouseEvent", { type: "mouseReleased", ...at, button: "left", clickCount });

				await p.open("/");
				await b.wait("document.querySelector('[data-door-badge]') !== null");
				await b.click("[data-door]");
				await b.wait("document.querySelector('[data-door-sheet]') !== null");
				// On a phone the lists may be folded into one line.
				const folded = "[data-door-sheet] h3 button[aria-expanded=false]";
				if (await b.evaluate(`document.querySelector("${folded}") !== null`)) await b.click(folded);
				await lists("ABCDE");
				await sleep(REST);

				for (const [name, held] of [
					["A", 50],
					["B", 100],
					["C", 200],
				] as const) {
					const at = await placeOf(name, "Details");
					await down(at);
					await sleep(held);
					await up(at);
					await b.wait(`${button(name, "Fewer")}?.ariaExpanded === "true"`);
					await sleep(REST);
				}

				// Another one gets stuck while this one is pressed.
				let at = await placeOf("D", "Details");
				await down(at);
				await step("E", FAILED);
				await sleep(200);
				assert.equal(await order(), "ABCDE");
				await up(at);
				await b.wait(`${button("D", "Fewer")}?.ariaExpanded === "true"`);
				await lists("EABCD");
				assert.equal(await isOpen("E"), false);
				await sleep(REST);
				await b.screenshot(join(SHOTS, `needs-${size}.png`));

				// The pressed one goes.
				at = await placeOf("E", "Accept");
				await down(at);
				await step("E", ACCEPTED);
				await lists("ABCD");
				await up(at);
				await sleep(REST);
				assert.equal(await order(), "ABCD");

				// The first click of a double click takes its row away.
				at = await placeOf("A", "Accept");
				await down(at);
				await up(at);
				await lists("BCD");
				await down(at, 2);
				await up(at, 2);
				await sleep(REST);
				assert.equal(await order(), "BCD");
				const states = () => Promise.all((["A", "B", "C", "D"] as const).map(stateOf));
				assert.deepEqual(await states(), ["closed", "reported", "reported", "reported"]);

				// Rows move just before the press. The browser may scroll along, so that also a row above them comes to its place.
				const nearest = (to: Point) =>
					b.evaluate<Point>(
						`[...document.querySelectorAll("${ROW} button")].filter((e) => /^Accept/.test(e.textContent)).map((e) => { const r = e.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; }).sort((a, b) => Math.abs(a.y - ${to.y}) - Math.abs(b.y - ${to.y}))[0]`,
					);
				for (const [name, held, all] of [
					["D", 50, "DBC"],
					["C", 100, "DCB"],
				] as const) {
					at = await placeOf("B", "Accept");
					await step(name, FAILED);
					await lists(all);
					at = await nearest(at);
					await down(at);
					await sleep(held);
					await up(at);
					await sleep(REST);
				}
				assert.deepEqual(await states(), ["closed", "reported", "failed", "failed"]);
				at = await placeOf("D", "Accept");
				await step("D", ACCEPTED);
				await lists("CB");
				at = await nearest(at);
				await down(at);
				await sleep(200);
				await up(at);
				await sleep(REST);
				assert.deepEqual(await states(), ["closed", "reported", "failed", "closed"]);
			} finally {
				await p.close(context);
			}
		},
	);
