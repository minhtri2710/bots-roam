// The door in a real browser on a real server. Runs with PI_ROAM_BROWSER_TESTS=1 and CHROMIUM_BIN; screenshots go to
// PI_ROAM_SHOTS. With the server register, as the page test kit takes the place of the WebSocket events it needs:
// node --import @earendil-works/pi-roam/v1/testing/register --test door/test/browser.test.ts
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
	sessionOf,
	ThingsList,
	until,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { makeThing, makeWorkspace, OneThing, Things } from "@earendil-works/pi-roam/v1/server";
import { AgentConversation, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	DESKTOP,
	ids,
	openPage,
	owner,
	PHONE,
	TEST_MODEL_PROVIDER,
	testModelProvider,
} from "@earendil-works/pi-roam/v1/testing";
import { BotKind, CoordinatorKind } from "../../contract.ts";
import { rowNow } from "../../dream/places.ts";
import { JobStore, type Step } from "../../jobs/store.ts";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const SHOTS = process.env.PI_ROAM_SHOTS ?? "/tmp/pi-roam-shots/";
const skip =
	process.env.PI_ROAM_BROWSER_TESTS === "1" && process.env.CHROMIUM_BIN !== undefined
		? false
		: "needs PI_ROAM_BROWSER_TESTS=1 and CHROMIUM_BIN";
const SHEET = "[data-door-sheet]";
const FIELD = `${SHEET} [data-composer-field] [contenteditable=true], ${SHEET} [data-composer-field] textarea`;

it("opens from two pages by button and key, and sends what the person writes", { skip, timeout: 110_000 }, async () => {
	const p = await openPage(
		{ plugins: [ROOT, TEST_MODEL_PROVIDER], as: owner, viewport: { ...DESKTOP, width: 1280 } },
		context,
	);
	const asServer = <A>(act: (ctx: Ctx<PiRoamPrincipal>) => Promise<A>) => p.server.host.root(act, context);
	try {
		const by = { kind: "person", person: p.as.person } as const;
		const folder = join(p.server.home, "shop");
		await mkdir(folder);
		const pi = await asServer(async (ctx) => (await ctx.get(Things, {})).pi({}, ctx));
		const script = ["Good morning. The cart is being fixed."];
		const provider = await testModelProvider(p.server, { workspace: pi, by: p.as, script }, context);
		const { session, project } = await asServer(async (ctx) => {
			const things = await ctx.get(Things, {});
			const machine = await until(
				(await ctx.get(OneThing, { kind: ThisDevice.name })).thing,
				(id) => id !== "",
				ctx,
			);
			const of = { machine, folder: folder as FolderPath } as never;
			const project = (await makeWorkspace(things, Project, { workspace: pi, name: "Shop", input: of, by }, ctx))
				.workspace;
			const bots = await ctx.get(ThingsList, { workspace: project, kind: BotKind.name, from: "" });
			const [row] = (await until(bots.list, (now) => now.rows.length > 0, ctx)).rows;
			const goat = { workspace: pi, name: "Goat", input: {}, by };
			const coordinator = (await makeThing(things, CoordinatorKind, goat, ctx)).thing;
			const input = { model: { provider, model: ids.model("faux-1"), thinking: "off" } } as const;
			const at = { workspace: pi, name: "Goat's", input, by };
			const session = sessionOf((await makeWorkspace(things, SessionWorkspace, at, ctx)).workspace);
			const held = await ctx.get(CoordinatorKind.contract, { workspace: pi, thing: coordinator });
			await withTicks(held, "edit")!.takeOn({ session }, ctx);
			const store = await ctx.get(JobStore, {});
			const add = async (title: string, to: Step) => {
				const job = {
					...{ bot: idOf(BotKind, row!)!, coordinator, coordinatorName: "Goat", project, projectName: "Shop" },
					...{ asker: session, title, goal: "Make the cart right.", doneWhen: "The cart tests pass." },
				};
				const { id } = await store.ask({ job, state: "opening", max: 9 }, ctx);
				await store.step({ id, from: ["opening"], to }, ctx);
			};
			await add("Speed up the cart", { state: "failed", why: "run-failed", detail: "The model did not answer." });
			await add("Fix the total", { state: "running", openedAt: Date.now() as EpochMs });
			await add("Update the prices", { state: "closed", closed: { outcome: "accepted", by, note: "" } });
			return { session, project };
		});
		const { browser: b } = p;
		const key = () =>
			b.call("Input.dispatchKeyEvent", {
				...{ type: "keyDown", key: "J", code: "KeyJ", windowsVirtualKeyCode: 74 },
				modifiers: process.platform === "darwin" ? 12 : 10,
			});
		const shown = async () => {
			await b.wait(`document.querySelector(${JSON.stringify(FIELD)}) !== null`);
			await b.wait(`document.querySelector("${SHEET}").textContent.includes("Update the prices")`);
			await b.settled("[data-sheet-frame]");
		};
		const closed = () => b.wait(`document.querySelector("${SHEET}") === null`);
		const shot = (name: string) => b.screenshot(join(SHOTS, `door-${name}.png`));

		await p.open("/");
		await b.click("[data-door]");
		await shown();
		const names = await b.evaluate<string[]>(
			`[...document.querySelectorAll("${SHEET} section[aria-label]")].map((e) => e.getAttribute("aria-label"))`,
		);
		for (const name of ["Needs you", "Running", "Done today", "Conversation with Goat"])
			assert.ok(names.includes(name));
		const sectionText = (name: string) => b.text(`${SHEET} section[aria-label="${name}"]`);
		assert.match(await sectionText("Needs you"), /Speed up the cart/);
		assert.match(await sectionText("Running"), /Fix the total/);
		assert.match(await sectionText("Done today"), /Update the prices/);
		await b.type(FIELD, "How is the cart?");
		await b.enter();
		await b.wait(`document.querySelector("${SHEET}").textContent.includes("The cart is being fixed.")`);
		const said = await asServer(async (ctx) => {
			const conversation = (await rowNow(session, ctx))!.summary!.main;
			const held = withTicks(await ctx.get(AgentConversation, { session, conversation }), "read")!;
			const { items } = await held.entries({ order: "ascending", limit: 100 } as never, ctx);
			return items.map((item) => JSON.stringify(item)).find((item) => item.includes("How is the cart?"))!;
		});
		assert.ok(said.includes(p.as.person), said);
		await b.escape();
		await closed();
		assert.equal(await b.evaluate("document.activeElement?.hasAttribute('data-door')"), true);

		const pages = { home: "/", project: `/w/${pi}/${project}` };
		for (const [size, viewport] of [
			["1280", { ...DESKTOP, width: 1280 }],
			["390", { ...PHONE, width: 390 }],
		] as const)
			for (const scheme of ["light", "dark"] as const) {
				await b.size(viewport);
				await b.colorScheme(scheme);
				for (const [name, path] of Object.entries(pages)) {
					await p.open(path);
					await b.wait("document.querySelector('[data-door-badge]') !== null");
					await shot(`${name}-${size}-${scheme}-closed`);
					await b.click("[data-door]");
					await shown();
					await shot(`${name}-${size}-${scheme}`);
					assert.ok(await b.evaluate("document.documentElement.scrollWidth <= innerWidth"));
					assert.ok(
						await b.evaluate(
							`(() => { const e = document.querySelector("${SHEET}"); return e.scrollWidth <= e.clientWidth; })()`,
						),
					);
					await b.escape();
					await closed();
					await key();
					await shown();
					await key();
					await closed();
				}
			}
		await b.click("[data-door]");
		await shown();
		await b.click(`${SHEET} section[aria-label="Running"] a`);
		await closed();
		assert.deepEqual(b.errors, []);
	} finally {
		await p.close(context);
	}
});
