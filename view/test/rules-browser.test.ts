// What a project allows its jobs in advance, on its bot's page in a real browser: at 390 and 1280, in English and Vietnamese,
// each switch says all of its label. Runs with PI_ROAM_BROWSER_TESTS=1 and CHROMIUM_BIN; screenshots go to PI_ROAM_SHOTS:
// node --import @earendil-works/pi-roam/v1/testing/register --test view/test/rules-browser.test.ts
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	BACKGROUND_CONTEXT as context,
	type FolderPath,
	idOf,
	ThingsList,
	until,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { makeWorkspace, OneThing, Things } from "@earendil-works/pi-roam/v1/server";
import { DESKTOP, openPage, owner, PHONE } from "@earendil-works/pi-roam/v1/testing";
import { BotKind } from "../../contract.ts";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const SHOTS = process.env.PI_ROAM_SHOTS ?? "/tmp/pi-roam-shots/";
const MERGE = { en: "Merge its pull request once the checks", vi: "Merge pull request đó khi các kiểm tra" } as const;
const skip =
	process.env.PI_ROAM_BROWSER_TESTS === "1" && process.env.CHROMIUM_BIN !== undefined
		? false
		: "needs PI_ROAM_BROWSER_TESTS=1 and CHROMIUM_BIN";

it("says all of what each switch allows, on a phone too", { skip, timeout: 110_000 }, async () => {
	await mkdir(SHOTS, { recursive: true });
	const p = await openPage({ plugins: [ROOT], as: owner, viewport: PHONE }, context);
	const { browser: b, server } = p;
	try {
		const by = { kind: "person", person: p.as.person } as const;
		const folder = join(server.home, "shop");
		await mkdir(folder);
		const at = await server.host.root(async (ctx) => {
			const things = await ctx.get(Things, {});
			const pi = await things.pi({}, ctx);
			const machine = await until(
				(await ctx.get(OneThing, { kind: ThisDevice.name })).thing,
				(id) => id !== "",
				ctx,
			);
			const input = { machine, folder: folder as FolderPath } as never;
			const { workspace } = await makeWorkspace(things, Project, { workspace: pi, name: "Shop", input, by }, ctx);
			const { list } = await ctx.get(ThingsList, { workspace, kind: BotKind.name, from: "" });
			return { workspace, thing: idOf(BotKind, (await until(list, (now) => now.rows.length > 0, ctx)).rows[0]!)! };
		}, context);
		await (await server.client(p.as, context)).root(
			async (ctx) => withTicks(await ctx.get(BotKind.contract, at), "edit")!.setJobs({ mode: "on", max: 1 }, ctx),
			context,
		);
		for (const language of ["en", "vi"] as const) {
			await b.call("Page.addScriptToEvaluateOnNewDocument", {
				source: `Object.defineProperty(navigator, "languages", { configurable: true, get: () => ["${language}"] });`,
			});
			const merge = MERGE[language];
			const labels = `[...document.querySelectorAll("label")].filter((one) => one.querySelector("[role=switch]"))`;
			for (const [size, viewport] of [
				["390", { ...PHONE, width: 390 }],
				["1280", { ...DESKTOP, width: 1280 }],
			] as const) {
				await b.size(viewport);
				await p.open(`/at/w/${at.workspace}/t/${at.thing}`);
				const row = `${labels}.find((one) => one.textContent.includes(${JSON.stringify(merge)}))`;
				await b.wait(`${row} !== undefined`);
				await b.evaluate(`${row}.scrollIntoView({ block: "center" })`);
				await b.screenshot(join(SHOTS, `rules-${language}-${size}.png`));
				const cut = `${labels}.flatMap((one) => [...one.querySelectorAll("span")]).filter((one) => one.scrollWidth > one.clientWidth + 1 && getComputedStyle(one).overflow === "hidden").map((one) => one.textContent)`;
				assert.deepEqual(await b.evaluate(cut), [], `${language} at ${size}`);
				assert.ok(await b.evaluate("document.documentElement.scrollWidth <= innerWidth"));
			}
		}
	} finally {
		await p.close(context);
	}
});
