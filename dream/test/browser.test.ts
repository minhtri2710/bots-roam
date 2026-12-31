// Dream Mode's settings in Pi and in a project, and the Dream session in the list, in a real browser on a real server. Runs
// with PI_ROAM_BROWSER_TESTS=1 and CHROMIUM_BIN; screenshots go to PI_ROAM_SHOTS. With the server register.
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	type FolderPath,
	type KindName,
	type PiRoamPrincipal,
	type ThingId,
	until,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { makeThing, makeWorkspace, OneThing, Things } from "@earendil-works/pi-roam/v1/server";
import {
	DESKTOP,
	ids,
	openPage,
	owner,
	TEST_MODEL_PROVIDER,
	testModelProvider,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import { FIRST_SETTINGS, SettingsKind } from "../../contract.ts";
import { dreamSessionOn } from "../session.ts";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const SHOTS = process.env.PI_ROAM_SHOTS ?? "/tmp/pi-roam-shots/";
const skip =
	process.env.PI_ROAM_BROWSER_TESTS === "1" && process.env.CHROMIUM_BIN !== undefined
		? false
		: "needs PI_ROAM_BROWSER_TESTS=1 and CHROMIUM_BIN";
type Call = Ctx<PiRoamPrincipal>;
const AWAY = "This model can't be used";

it(
	"sets all of Dream Mode in Pi, only switches it off in a project, and lists the Dream session",
	{
		skip,
		timeout: 110_000,
	},
	async () => {
		const page = await openPage(
			{
				plugins: [ROOT, TEST_MODEL_PROVIDER],
				as: owner,
				viewport: { ...DESKTOP, width: 1280 },
				colorScheme: "light",
			},
			context,
		);
		const { server, browser: b } = page;
		const asServer = <A>(act: (ctx: Call) => Promise<A>): Promise<A> => server.host.root(act, context);
		const says = (text: string) => b.wait(`document.body.innerText.includes(${JSON.stringify(text)})`);
		const has = (text: string) => b.evaluate<boolean>(`document.body.innerText.includes(${JSON.stringify(text)})`);
		const shot = async (name: string, at: string) => {
			await b.evaluate(
				`[...document.querySelectorAll("*")].findLast((one) => one.innerText?.includes(${JSON.stringify(at)}))?.scrollIntoView({ block: "center" })`,
			);
			await b.wait("document.getAnimations().every((one) => one.playState !== 'running')");
			await b.screenshot(join(SHOTS, `dream-${name}.png`));
		};
		try {
			const by = { kind: "person", person: page.as.person } as const;
			const pi = await asServer(async (ctx) => (await ctx.get(Things, {})).pi({}, ctx));
			const provider = await testModelProvider(
				server,
				{ workspace: pi, by: page.as, name: "Night", script: ["Hi."] },
				context,
			);
			const model = { provider, model: ids.model("faux-1"), thinking: "off" } as const;
			const { ofPi, project, ofProject } = await asServer(async (ctx) => {
				const things = await ctx.get(Things, {});
				const one = async (kind: KindName) =>
					until((await ctx.get(OneThing, { kind })).thing, (id) => id !== "", within(kind, ctx));
				const ofPi = (await one(SettingsKind.name)) as never;
				const held = await ctx.get(SettingsKind.contract, { workspace: pi, thing: ofPi });
				await withTicks(held, "edit")!.set({ dream: { on: true, model } }, ctx);
				const folder = join(server.home, "shop");
				await mkdir(folder);
				const input = { machine: await one(ThisDevice.name), folder: folder as FolderPath } as never;
				const { workspace } = await makeWorkspace(things, Project, { workspace: pi, name: "Shop", input, by }, ctx);
				const settings = { ...FIRST_SETTINGS, dream: { ...FIRST_SETTINGS.dream, on: true } };
				const args = { workspace, name: "Bots", input: { settings }, by };
				const { thing } = await makeThing(things, SettingsKind, args, ctx);
				assert.ok(await dreamSessionOn(model, ctx));
				return { ofPi, project: workspace, ofProject: thing };
			});

			await page.open(`/at/w/${pi}/t/${ofPi}`);
			for (const text of ["How often", "Most it reads in one run", "private session named Dream"]) await says(text);
			await b.wait('document.body.innerText.toLowerCase().includes("faux")');
			assert.equal(await has(AWAY), false);
			await shot("settings-pi", "Use the model of the session it reads first");
			await page.open(`/at/w/${project}/t/${ofProject}`);
			await says("Counts only while Dream Mode is on in Global");
			for (const text of ["How often", "Most it reads in one run", "private session named Dream"])
				assert.equal(await has(text), false, text);
			await shot("settings-project", "Counts only while Dream Mode is on in Global");

			await page.open(`/at/w/${pi}`);
			await says("Dream");
			await shot("session-listed", "Dream");

			await asServer(async (ctx) =>
				(await ctx.get(Things, {})).remove({ thing: provider as unknown as ThingId }, ctx),
			);
			await page.open(`/at/w/${pi}/t/${ofPi}`);
			await says(AWAY);
			await shot("settings-pi-gone", AWAY);
		} finally {
			await page.close(context);
		}
	},
);
