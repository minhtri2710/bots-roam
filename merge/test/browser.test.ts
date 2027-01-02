// Merging without CI on a bot's page in a real browser: a person sets a repository, sees what was tested and merged, and
// switches it off. Runs with PI_ROAM_BROWSER_TESTS=1 and CHROMIUM_BIN; screenshots go to PI_ROAM_SHOTS:
// node --import @earendil-works/pi-roam/v1/testing/register --test merge/test/browser.test.ts
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	epochNow,
	type FolderPath,
	idOf,
	type PiRoamPrincipal,
	type SessionId,
	ThingsList,
	until,
} from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { makeWorkspace, OneThing, Things } from "@earendil-works/pi-roam/v1/server";
import { DESKTOP, openPage, owner, PHONE, thingsStore } from "@earendil-works/pi-roam/v1/testing";
import { BotKind } from "../../contract.ts";
import { MergeStore, type Step } from "../store.ts";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const SHOTS = process.env.PI_ROAM_SHOTS ?? "/tmp/pi-roam-shots/";
const skip =
	process.env.PI_ROAM_BROWSER_TESTS === "1" && process.env.CHROMIUM_BIN !== undefined
		? false
		: "needs PI_ROAM_BROWSER_TESTS=1 and CHROMIUM_BIN";
type Call = Ctx<PiRoamPrincipal>;
const REPO = "acme/cart-roam";
const WORDS = {
	en: { add: "Add repository", save: "Save", details: "Details", log: "Show output", again: "Try this commit again" },
	vi: { add: "Thêm repo", save: "Lưu", details: "Chi tiết", log: "Xem kết quả chạy", again: "Thử lại commit này" },
} as const;

/** The owner by a made-up name: the machine's own would be in the pictures. */
async function mai(server: Parameters<typeof owner>[0]) {
	const own = await owner(server, context);
	await (await thingsStore(server.host as never, context)).renamePerson({ person: own.person, name: "Mai" }, context);
	return { ...own, name: "Mai" };
}

for (const language of ["en", "vi"] as const)
	it(
		`shows the switch and the evidence, and is switched off at once (${language})`,
		{ skip, timeout: 110_000 },
		async () => {
			const words = WORDS[language];
			const p = await openPage(
				{ plugins: [ROOT], as: mai, ownServer: "its owner has another name", viewport: DESKTOP },
				context,
			);
			const { browser: b, server } = p;
			try {
				const asServer = <A>(act: (ctx: Call) => Promise<A>) => server.host.root(act, context);
				const folder = join(server.home, "shop");
				await mkdir(folder);
				const { project, bot } = await asServer(async (ctx) => {
					const things = await ctx.get(Things, {});
					const machine = await until(
						(await ctx.get(OneThing, { kind: ThisDevice.name })).thing,
						(id) => id !== "",
						ctx,
					);
					const args = {
						...{ workspace: await things.pi({}, ctx), name: "Shop" },
						...{
							input: { machine, folder: folder as FolderPath } as never,
							by: { kind: "person", person: p.as.person } as const,
						},
					};
					const { workspace: project } = await makeWorkspace(things, Project, args, ctx);
					const { list } = await ctx.get(ThingsList, { workspace: project, kind: BotKind.name, from: "" });
					const bot = idOf(BotKind, (await until(list, (now) => now.rows.length > 0, ctx)).rows[0]!)!;
					return { project, bot };
				});
				if (language === "vi")
					await b.call("Page.addScriptToEvaluateOnNewDocument", {
						source: 'Object.defineProperty(navigator, "languages", { get: () => ["vi"] });',
					});
				const page = `/at/w/${project}/t/${bot}`;
				const button = (name: string) =>
					`[...document.querySelectorAll("button")].find((one) => one.textContent.trim() === ${JSON.stringify(name)})`;
				const press = async (name: string) => {
					await b.wait(`${button(name)} !== undefined && !${button(name)}.disabled`);
					await b.evaluate(`${button(name)}.click()`);
				};
				const type = (selector: string, text: string) =>
					b.evaluate(`(() => {
					const at = document.querySelector(${JSON.stringify(selector)});
					Object.getOwnPropertyDescriptor(Object.getPrototypeOf(at), "value").set.call(at, ${JSON.stringify(text)});
					at.dispatchEvent(new Event("input", { bubbles: true }));
				})()`);
				const rules = () =>
					asServer(async (ctx) => (await (await ctx.get(MergeStore, {})).rules.of.page({ bot }, 9, ctx)).items);
				const ruleIs = async (is: (rule: { on: boolean; command: string } | undefined) => boolean) => {
					for (let tries = 0; tries < 100; tries++) {
						if (is((await rules())[0])) return;
						await b.evaluate("new Promise((next) => setTimeout(next, 50))");
					}
					assert.fail(JSON.stringify(await rules()));
				};

				await p.open(page);
				await press(words.add);
				await b.wait('document.querySelector("form textarea") !== null');
				await type("form input", REPO);
				await type("form textarea", "npm ci && npm test");
				await press(words.save);
				// Set, and still off.
				await ruleIs((rule) => rule?.on === false && rule.command === "npm ci && npm test");
				const row = `[data-merge-repo="${REPO}"]`;
				await b.wait(`document.querySelector('${row} [role=switch]') !== null`);
				await b.evaluate(`document.querySelector('${row} [role=switch]').click()`);
				await ruleIs((rule) => rule?.on === true);

				const hex = (from: string) => from.repeat(40).slice(0, 40);
				const ended = { startedAt: epochNow(), endedAt: epochNow() };
				const add = (pull: number, sha: string, to: Step) =>
					asServer(async (ctx) => {
						const store = await ctx.get(MergeStore, {});
						const of = {
							bot,
							project,
							job: "01995f00-0000-7000-8000-000000000001" as never,
							session: "s" as SessionId,
						};
						const on = { repo: REPO, branch: "fix", sha, tree: hex(`${sha[0]}1`), main: "main", base: hex("9a") };
						const run = (await store.begin(
							{ ...of, ...on, pull, command: "npm ci && npm test", again: false, folder: "" },
							ctx,
						))!;
						await store.keepLog(
							{ id: run.id, log: { text: "ℹ tests 214\nℹ pass 214\nℹ fail 0\n", cut: false } },
							ctx,
						);
						await store.settle({ id: run.id, to }, ctx);
					});
				const passed = { state: "passed", exitCode: 0, tests: 214, ...ended } as const;
				const waiting = {
					state: "waiting",
					exitCode: null,
					tests: null,
					startedAt: null,
					endedAt: null,
				} as const;
				const clear = {
					state: "passed",
					text: "Read cart.js and its test: the total is right, and no test was loosened.",
					endedAt: epochNow(),
				} as const;
				await add(11, hex("3f"), {
					state: "refused",
					why: "suite",
					suite: { ...passed, state: "failed", exitCode: 1 },
					review: clear,
				});
				await add(11, hex("b7"), {
					...{ state: "merged", why: "", suite: passed, merged: hex("c4") },
					review: clear,
				});
				await add(12, hex("5e"), {
					...{ state: "refused", why: "review", suite: waiting },
					review: {
						state: "blocked",
						text: "cart.test.js:14 skips the test for an empty cart.",
						endedAt: epochNow(),
					},
				});

				for (const scheme of ["light", "dark"] as const)
					for (const [width, viewport] of [
						[390, { ...PHONE, width: 390 }],
						[1280, { ...DESKTOP, width: 1280 }],
					] as const) {
						await b.size(viewport);
						await b.call("Emulation.setEmulatedMedia", {
							features: [{ name: "prefers-color-scheme", value: scheme }],
						});
						await p.open(page);
						await b.wait('document.querySelectorAll("[data-merge-run]").length === 3');
						const shot = async (name: string, selector: string) => {
							await b.evaluate(`document.querySelector('${selector}').scrollIntoView({ block: "start" })`);
							assert.ok(await b.evaluate("document.documentElement.scrollWidth <= innerWidth"));
							await b.screenshot(join(SHOTS, `${name}-${language}-${width}-${scheme}.png`));
						};
						await b.evaluate(
							`document.querySelector('${row}').closest("section")?.setAttribute("data-shot", "")`,
						);
						await shot(
							"switch",
							(await b.evaluate('document.querySelector("[data-shot]") !== null')) ? "[data-shot]" : row,
						);
						const merged = '[data-merge-state="merged"]';
						assert.match(await b.text(merged), /git revert -m 1 c4c4c4c4c4c4/);
						assert.ok(
							await b.evaluate(`document.querySelector('${merged} a').href.endsWith("/acme/cart-roam/pull/11")`),
						);
						await b.evaluate(`document.querySelector('${merged} button').click()`);
						await press(words.log);
						await b.wait(`document.querySelector('${merged} pre')?.textContent.includes("tests 214")`);
						await shot("evidence", merged);
						// Nothing merged is tried again.
						assert.equal(
							await b.evaluate(
								`document.querySelector('${merged}').textContent.includes(${JSON.stringify(words.again)})`,
							),
							false,
						);
					}
				await b.evaluate(`document.querySelector('${row} [role=switch]').click()`);
				await ruleIs((rule) => rule?.on === false);
			} finally {
				await p.close(context);
			}
		},
	);
