// A job with nothing new in a real browser on a real server: its notice in the Inbox and its row, on a desktop and a phone,
// then Keep waiting pressed. Runs with PI_ROAM_BROWSER_TESTS=1 and CHROMIUM_BIN; screenshots go to PI_ROAM_SHOTS:
// node --import @earendil-works/pi-roam/v1/testing/register --test jobs/test/quiet-browser.test.ts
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
	type WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { makeThing, makeWorkspace, OneThing, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	callAnswer,
	DESKTOP,
	ids,
	openPage,
	owner,
	PHONE,
	TEST_MODEL_PROVIDER,
	testModelProvider,
	thingsStore,
} from "@earendil-works/pi-roam/v1/testing";
import { BotKind, CoordinatorKind } from "../../contract.ts";
import { lookAtQuiet } from "../quiet.ts";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const SHOTS = process.env.PI_ROAM_SHOTS ?? "/tmp/pi-roam-shots/";
const skip =
	process.env.PI_ROAM_BROWSER_TESTS === "1" && process.env.CHROMIUM_BIN !== undefined
		? false
		: "needs PI_ROAM_BROWSER_TESTS=1 and CHROMIUM_BIN";
type Call = Ctx<PiRoamPrincipal>;
const QUIET = "[data-job-quiet]";
const WORDS = {
	en: {
		title: "Fix the cart",
		quiet: /^Nothing new for 2\d minutes\. The tool bash is running\./,
		wait: "Keep waiting",
	},
	vi: { title: "Sửa giỏ hàng", quiet: /^2\d phút chưa có gì mới\. Công cụ bash đang chạy\./, wait: "Chờ tiếp" },
} as const;

/** The owner by a made-up name: the machine's own would be in the pictures. */
async function mai(server: Parameters<typeof owner>[0]) {
	const own = await owner(server, context);
	await (await thingsStore(server.host as never, context)).renamePerson({ person: own.person, name: "Mai" }, context);
	return { ...own, name: "Mai" };
}

for (const language of ["en", "vi"] as const)
	it(
		`tells of a quiet job in the Inbox and on its row, until Keep waiting (${language})`,
		{ skip, timeout: 110_000 },
		async () => {
			const words = WORDS[language];
			const p = await openPage(
				{
					plugins: [ROOT, TEST_MODEL_PROVIDER],
					as: mai,
					ownServer: "its owner has another name",
					viewport: DESKTOP,
				},
				context,
			);
			const { browser: b, server } = p;
			try {
				const asServer = <A>(act: (ctx: Call) => Promise<A>) => server.host.root(act, context);
				const by = { kind: "person", person: p.as.person } as const;
				const folder = join(server.home, "shop");
				await mkdir(folder);
				const { pi, project, bot } = await asServer(async (ctx) => {
					const things = await ctx.get(Things, {});
					const pi = await things.pi({}, ctx);
					const machine = await until(
						(await ctx.get(OneThing, { kind: ThisDevice.name })).thing,
						(id) => id !== "",
						ctx,
					);
					const input = { machine, folder: folder as FolderPath } as never;
					const made = await makeWorkspace(things, Project, { workspace: pi, name: "Shop", input, by }, ctx);
					const { list } = await ctx.get(ThingsList, { workspace: made.workspace, kind: BotKind.name, from: "" });
					const bot = idOf(BotKind, (await until(list, (now) => now.rows.length > 0, ctx)).rows[0]!)!;
					return { pi, project: made.workspace, bot };
				});
				const script = [callAnswer("bash", { command: "sleep 600" }), "Done."];
				const provider = await testModelProvider(server, { workspace: pi, by: p.as, name: "One", script }, context);
				const model = { provider, model: ids.model("faux-1"), thinking: "off" } as const;
				const { boss, coordinator } = await asServer(async (ctx) => {
					const things = await ctx.get(Things, {});
					const goat = { workspace: pi, name: "Goat", input: {}, by };
					const { thing: coordinator } = await makeThing(things, CoordinatorKind, goat, ctx);
					const args = { workspace: pi, name: "Goat's", input: { model }, by };
					const boss = sessionOf((await makeWorkspace(things, SessionWorkspace, args, ctx)).workspace);
					const held = await ctx.get(CoordinatorKind.contract, { workspace: pi, thing: coordinator });
					await withTicks(held, "edit")!.takeOn({ session: boss }, ctx);
					return { boss, coordinator };
				});
				const client = await server.client(p.as, context);
				const editBot = (
					act: (held: NonNullable<Awaited<ReturnType<typeof botOf>>>, ctx: Call) => Promise<unknown>,
				) => client.root(async (ctx) => act((await botOf(ctx))!, ctx), context);
				const botOf = async (ctx: Call) =>
					withTicks(await ctx.get(BotKind.contract, { workspace: project, thing: bot }), "edit");
				await editBot((held, ctx) => held.setJobs({ mode: "on", max: 1 }, ctx));
				await server.host.root(
					async (ctx) => {
						const at = { workspace: boss as unknown as WorkspaceId, thing: coordinator };
						const held = withTicks(await ctx.get(CoordinatorKind.contract, at), "work")!;
						const said = { title: words.title, goal: "Make the total right.", doneWhen: "The cart tests pass." };
						await held.openJob({ project, ...said, model, byPerson: true }, ctx);
					},
					context,
					{ principal: { kind: "worker", session: boss } },
				);
				let now = Date.now();
				const look = (ms: number) => {
					now += ms;
					return asServer((ctx) => lookAtQuiet(now, server.host, ctx));
				};
				await sleep(6_000);
				for (let minutes = 0; (await look(60_000)).length === 0; minutes++)
					assert.ok(minutes < 30, "people are told");
				const shot = (name: string) => b.screenshot(join(SHOTS, `quiet-${language}-${name}.png`));
				const fits = async () => assert.ok(await b.evaluate("document.documentElement.scrollWidth <= innerWidth"));
				if (language === "vi")
					await b.call("Page.addScriptToEvaluateOnNewDocument", {
						source: 'Object.defineProperty(navigator, "languages", { get: () => ["vi"] });',
					});
				const row = `/at/w/${project}/t/${bot}`;
				const keep = `[...document.querySelectorAll("button")].find((one) => one.textContent.trim() === "${words.wait}")`;
				for (const [size, viewport] of [
					["desktop", DESKTOP],
					["phone", PHONE],
				] as const) {
					await b.size(viewport);
					await p.open(row);
					await b.wait(`document.querySelector("${QUIET}") !== null`);
					assert.match(await b.text(QUIET), words.quiet);
					await b.evaluate(`document.querySelector("${QUIET}").scrollIntoView({ block: "center" })`);
					await fits();
					await shot(`row-${size}`);
					// Its middle is empty where it goes over two lines.
					await b.evaluate(`document.querySelector("${QUIET} a").click()`);
					await b.wait(`${keep} !== undefined`);
					await sleep(500);
					await fits();
					await shot(`inbox-${size}`);
				}
				await b.evaluate(`${keep}.click()`);
				await b.wait(`${keep} === undefined`);
				await look(0);
				await p.open(row);
				await b.wait(`document.querySelector("${QUIET}") !== null`);
				assert.match(await b.text(QUIET), words.quiet);
				await b.wait(`document.querySelector("${QUIET} a") === null`);
			} finally {
				await p.close(context);
			}
		},
	);
