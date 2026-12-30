// The door in a real browser on a real server. Runs with PI_ROAM_BROWSER_TESTS=1 and CHROMIUM_BIN; screenshots go to
// PI_ROAM_SHOTS. With the server register, as the page test kit takes the place of the WebSocket events it needs:
// node --import @earendil-works/pi-roam/v1/testing/register --test door/test/browser.test.ts
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { chmod, cp, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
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
	callAnswer,
	DESKTOP,
	ids,
	openPage,
	owner,
	PHONE,
	TEST_MODEL_PROVIDER,
	testModelProvider,
} from "@earendil-works/pi-roam/v1/testing";
import { BotKind, CoordinatorKind, SettingsKind } from "../../contract.ts";
import { rowNow } from "../../dream/places.ts";
import { allOf, JobStore, type Step } from "../../jobs/store.ts";
import { look } from "../../looks/look.ts";
import { StopAll } from "../../stopall/contract.ts";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const SHOTS = process.env.PI_ROAM_SHOTS ?? "/tmp/pi-roam-shots/";
const skip =
	process.env.PI_ROAM_BROWSER_TESTS === "1" && process.env.CHROMIUM_BIN !== undefined
		? false
		: "needs PI_ROAM_BROWSER_TESTS=1 and CHROMIUM_BIN";
const SHEET = "[data-door-sheet]";
const LINE = `${SHEET} h3 > button`;
const FIELD = `${SHEET} [data-composer-field] [contenteditable=true], ${SHEET} [data-composer-field] textarea`;

const VIEWPORTS = [
	["1280", { ...DESKTOP, width: 1280 }],
	["390", { ...PHONE, width: 390 }],
] as const;

/** A page with a coordinator, its session on a model that answers `script` in turn, and a job of each state. */
async function world(script: string[], model = TEST_MODEL_PROVIDER, provide = testModelProvider) {
	const p = await openPage({ plugins: [ROOT, model], as: owner, viewport: VIEWPORTS[0][1] }, context);
	const asServer = <A>(act: (ctx: Ctx<PiRoamPrincipal>) => Promise<A>) => p.server.host.root(act, context);
	try {
		const by = { kind: "person", person: p.as.person } as const;
		const folder = join(p.server.home, "shop");
		await mkdir(folder);
		const pi = await asServer(async (ctx) => (await ctx.get(Things, {})).pi({}, ctx));
		const provider = await provide(p.server, { workspace: pi, by: p.as, script }, context);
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
			await b.wait(`/\\d/.test(document.querySelector('${SHEET} section[aria-label="Done today"]')?.textContent)`);
			await b.settled("[data-sheet-frame]");
		};
		/** On a phone the lists are folded at first. */
		const unfold = async () => {
			if ((await b.evaluate<number>("innerWidth")) >= 768) return;
			await b.click(`${LINE}[aria-expanded=false]`);
			await b.wait(`document.querySelector("${LINE}").ariaExpanded === "true"`);
		};
		const closed = () => b.wait(`document.querySelector("${SHEET}") === null`);
		const shot = (name: string) => b.screenshot(join(SHOTS, `door-${name}.png`));

		/** The stored message holding `text`; none before it was sent. */
		const sent = (text: string) =>
			asServer(async (ctx) => {
				const conversation = (await rowNow(session, ctx))!.summary!.main;
				const held = withTicks(await ctx.get(AgentConversation, { session, conversation }), "read")!;
				const { items } = await held.entries({ order: "ascending", limit: 100 } as never, ctx);
				return items.map((item) => JSON.stringify(item)).filter((item) => item.toLowerCase().includes(text));
			});
		const fits = async () => {
			assert.ok(await b.evaluate("document.documentElement.scrollWidth <= innerWidth"));
			assert.ok(
				await b.evaluate(
					`(() => { const e = document.querySelector("${SHEET}"); return e.scrollWidth <= e.clientWidth; })()`,
				),
			);
		};
		/** Another coordinator, with a session on the same model. */
		const another = (name: string) =>
			asServer(async (ctx) => {
				const things = await ctx.get(Things, {});
				const { thing } = await makeThing(things, CoordinatorKind, { workspace: pi, name, input: {}, by }, ctx);
				const input = { model: { provider, model: ids.model("faux-1"), thinking: "off" } } as const;
				const at = { workspace: pi, name: `${name}'s`, input, by };
				const session = sessionOf((await makeWorkspace(things, SessionWorkspace, at, ctx)).workspace);
				const held = await ctx.get(CoordinatorKind.contract, { workspace: pi, thing });
				await withTicks(held, "edit")!.takeOn({ session }, ctx);
			});
		return { p, b, asServer, pi, project, session, key, shown, unfold, closed, shot, sent, fits, another };
	} catch (error) {
		await p.close(context);
		throw error;
	}
}

it("opens from two pages by button and key, and sends what the person writes", { skip, timeout: 110_000 }, async () => {
	const { p, b, pi, project, key, shown, unfold, closed, shot, sent, fits } = await world([
		"Good morning. The cart is being fixed.",
	]);
	try {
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
		assert.doesNotMatch(await sectionText("Done today"), /Update the prices/, "folded at first");
		await b.click(`${SHEET} section[aria-label="Done today"] button`);
		assert.match(await sectionText("Done today"), /Update the prices/);
		await b.click(`${SHEET} section[aria-label="Done today"] button`);
		await b.type(FIELD, "How is the cart?");
		await b.enter();
		await b.wait(`document.querySelector("${SHEET}").textContent.includes("The cart is being fixed.")`);
		const [said] = await sent("how is the cart?");
		assert.ok(said?.includes(p.as.person), said);
		await b.escape();
		await closed();
		assert.equal(await b.evaluate("document.activeElement?.hasAttribute('data-door')"), true);

		const pages = { home: "/", project: `/w/${pi}/${project}` };
		for (const [size, viewport] of VIEWPORTS)
			for (const scheme of ["light", "dark"] as const) {
				await b.size(viewport);
				await b.colorScheme(scheme);
				for (const [name, path] of Object.entries(pages)) {
					await p.open(path);
					// Beside the rail the number is at the coordinator there, and the key alone opens the sheet.
					const hasRail = name === "project" && size === "1280";
					await b.wait(
						`document.querySelector('${hasRail ? "[data-rail-waits]" : "[data-door-badge]"}') !== null`,
					);
					await b.wait(`(document.querySelector('[data-door]') === null) === ${hasRail}`);
					await shot(`${name}-${size}-${scheme}-closed`);
					await (hasRail ? key() : b.click("[data-door]"));
					await shown();
					await shot(`${name}-${size}-${scheme}`);
					await fits();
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
		await unfold();
		await b.click(`${SHEET} section[aria-label="Running"] a`);
		await closed();
		assert.deepEqual(b.errors, []);
	} finally {
		await p.close(context);
	}
});

for (const [size, viewport] of VIEWPORTS)
	it(
		`keeps a draft with the coordinator it was written to, and sends it there, at ${size}`,
		{ skip, timeout: 110_000 },
		async () => {
			const { p, b, shown, shot, sent, fits, another } = await world(["The cart is fine."]);
			const talksTo = (name: string) =>
				b.wait(`document.querySelector('${SHEET} section[aria-label="Conversation with ${name}"]') !== null`);
			const draft = () => b.evaluate<string>(`document.querySelector(${JSON.stringify(FIELD)})?.textContent ?? ""`);
			const picks = async (name: string) => {
				await b.click(`${SHEET} [role="combobox"]`);
				const option = `[...document.querySelectorAll('[role="option"]')].find((e) => e.textContent.includes("${name}"))`;
				await b.wait(`${option} !== undefined`);
				await b.evaluate(`${option}.setAttribute("data-test-option", "${name}")`);
				await b.click(`[data-test-option="${name}"]`);
				await talksTo(name);
				await b.wait(`document.querySelector(${JSON.stringify(FIELD)}) !== null`);
			};
			try {
				await b.size(viewport);
				await p.open("/");
				await b.click("[data-door]");
				await shown();
				await b.type(FIELD, "Is the cart right?");
				// By name it comes before Goat.
				await another("Ann");
				await b.wait(`document.querySelector('${SHEET} [role="combobox"]') !== null`);
				await talksTo("Goat");
				assert.match(await draft(), /Is the cart right\?/);
				await fits();
				await shot(`draft-${size}`);
				await picks("Ann");
				assert.doesNotMatch(await draft(), /cart/);
				await picks("Goat");
				assert.match(await draft(), /Is the cart right\?/);
				await b.click(`${SHEET} [data-composer-send]`);
				await b.wait(`document.querySelector("${SHEET}").textContent.includes("The cart is fine.")`);
				assert.equal((await sent("is the cart right?")).length, 1);
				assert.deepEqual(b.errors, []);
			} finally {
				await p.close(context);
			}
		},
	);

/** Answers the looks as gh does, from says.json: a repository's runs, or why it fails. */
const GH = `#!${process.execPath}
const { readFileSync } = require("node:fs");
const args = process.argv.slice(2);
const said = JSON.parse(readFileSync(require("node:path").join(__dirname, "says.json"), "utf8"));
const repo = args.map((one) => said[one.replace(/^--repo=/, "").replace("github.com/", "")]).find(Boolean);
if (typeof repo === "string") { process.stderr.write(repo + "\\n"); process.exit(1); }
process.stdout.write(JSON.stringify(args[0] === "repo" ? { defaultBranchRef: { name: "main" } } : args[0] === "run" ? repo : []));
`;
const RUN = "https://github.com/acme/shop/actions/runs/2";
const run = (id: number, conclusion: string) => ({
	...{ databaseId: id, attempt: 1, workflowName: "CI", displayTitle: `Commit ${id}`, headBranch: "main" },
	...{ headSha: `sha${id}`, status: "completed", conclusion, event: "push" },
});
const LOOK_MS = 31 * 60_000;
async function eventually<A>(read: () => Promise<A>, done: (now: A) => boolean): Promise<void> {
	for (let tries = 0; tries < 200; tries++) {
		if (done(await read())) return;
		await sleep(50);
	}
	assert.fail(`still ${JSON.stringify(await read())}`);
}

for (const [size, viewport] of VIEWPORTS)
	it(
		`shows real looks, what is known, a question and held calls at ${size} px`,
		{ skip, timeout: 110_000 },
		async () => {
			const bin = await mkdtemp(join(tmpdir(), "bots-gh-"));
			const path = process.env.PATH;
			const says = (runs: object[]) =>
				writeFile(
					join(bin, "says.json"),
					JSON.stringify({ "acme/shop": runs, "acme/docs": "HTTP 401: Bad credentials" }),
				);
			await writeFile(join(bin, "gh"), GH);
			await chmod(join(bin, "gh"), 0o755);
			await says([run(1, "success")]);
			process.env.PATH = `${bin}:${path}`;
			const question = "CI failed on main. Shall I have it fixed?";
			const ask = { matter: RUN, what: question, why: "The release waits.", choices: ["Yes, fix it", "Leave it"] };
			const touch = (name: string) => callAnswer("bash", { command: `touch ${join(bin, name)}` });
			const { p, b, asServer, pi, shown, unfold, shot, sent, fits } = await world([
				callAnswer("codemode", {
					code: `return await tools.beowulf__bots__coordinator__ask_person(${JSON.stringify(ask)})`,
				}),
				"I asked you in the Inbox.",
				"Understood, I leave it.",
				touch("first"),
				"The first call ran.",
				touch("second"),
				"The second call ran.",
			]);
			try {
				const shop = join(p.server.home, "shop");
				const docs = join(p.server.home, "docs");
				await mkdir(docs);
				for (const folder of [shop, docs]) {
					const git = (...args: string[]) => execFileSync("git", args, { cwd: folder, stdio: "pipe" });
					git("init", "-q", "-b", "main");
					git("remote", "add", "origin", `git@github.com:acme/${folder === shop ? "shop" : "docs"}.git`);
				}
				await asServer(async (ctx) => {
					const machine = (await ctx.get(OneThing, { kind: ThisDevice.name })).thing.value;
					const by = { kind: "person", person: p.as.person } as const;
					const args = { workspace: pi, name: "Docs", input: { machine, folder: docs } as never, by };
					await makeWorkspace(await ctx.get(Things, {}), Project, args, ctx);
				});
				const thing = await asServer(async (ctx) =>
					until((await ctx.get(OneThing, { kind: SettingsKind.name })).thing, (id) => id !== "", ctx),
				);
				await (await p.server.client(p.as, context)).root(async (ctx) => {
					const held = await ctx.get(SettingsKind.contract, { workspace: pi, thing: thing as never });
					await withTicks(held, "edit")!.set({ looks: { on: true, quietFrom: 0, quietTo: 0 } }, ctx);
				}, context);
				let now = Date.now();
				const looks = () => {
					now += LOOK_MS;
					return asServer((ctx) => look(now, ctx));
				};
				await looks();

				await b.size(viewport);
				const part = (name: string) => `${SHEET} section[aria-label="${name}"]`;
				const has = (selector: string, text: string) =>
					b.wait(
						`document.querySelector(${JSON.stringify(selector)})?.textContent.includes(${JSON.stringify(text)})`,
					);
				/** Clicks what a person would: the last shown button or link in `within` with these words. */
				const press = async (within: string, words: string) => {
					const all = `[...document.querySelectorAll(${JSON.stringify(`${within} button, ${within} a`)})]`;
					const one = `${all}.filter((e) => e.checkVisibility() && !e.disabled && [e.textContent.trim(), e.getAttribute("aria-label")].includes(${JSON.stringify(words)})).at(-1)`;
					await b.wait(`${one} !== undefined`);
					await b.evaluate(
						`(() => { document.querySelector("[data-press]")?.removeAttribute("data-press"); const e = ${one}; e.dataset.press = ""; e.scrollIntoView({ block: "center" }); })()`,
					);
					await b.click("[data-press]");
				};
				/** No sheet moves, also one on top of another. */
				const still = () =>
					b.wait(
						`[...document.querySelectorAll("[data-sheet-frame]")].every((e) => e.getAnimations().length === 0 && getComputedStyle(e).opacity === "1")`,
					);
				const open = async () => {
					await p.open("/");
					await b.click("[data-door]");
					await shown();
					await unfold();
				};
				const picture = async (name: string) => {
					await still();
					await shot(`all-${size}-${name}`);
				};

				await open();
				/** What an opened part holds shows without scrolling. */
				const opens = async (section: string, words: string) => {
					await press(section, words);
					await b.wait(
						`(() => { const e = document.querySelector('${section}'); const top = e.children[1]?.getBoundingClientRect().top; const next = e.nextElementSibling?.getBoundingClientRect(); const own = e.getBoundingClientRect(); return top + 60 < e.parentElement.getBoundingClientRect().bottom && (next === undefined || next.left >= own.right || next.top >= own.bottom); })()`,
					);
				};
				const LOOKS = part("Looks at projects");
				await has(LOOKS, "1 look failed");
				await opens(LOOKS, "Looks at projects");
				for (const text of ["Next look: ", "Last look: ", "The last look failed: ", "HTTP 401: Bad credentials"])
					await has(LOOKS, text);
				await picture("looks");
				await press(LOOKS, "Mute Shop");
				await has(LOOKS, "Muted: changes here don't wake it");
				await picture("muted");
				await fits();
				await press(LOOKS, "Unmute Shop");
				await b.wait(`document.querySelector('${LOOKS} [aria-label="Mute Shop"]') !== null`);
				await press(LOOKS, "Looks at projects");

				const ABOUT = part("What it knows about you");
				const FORM = "[data-sheet-frame] form";
				const write = async (from: string, text: string) => {
					await press(ABOUT, from);
					await b.wait(`document.querySelector("${FORM} textarea") !== null`);
					await still();
					await b.evaluate(`document.querySelector("${FORM} textarea").select()`);
					await b.call("Input.insertText", { text });
					await press(FORM, "Save");
					await has(`${ABOUT} [data-bot-entry]`, text);
				};
				await opens(ABOUT, "What it knows about you");
				await write("Add an entry", "Likes short answers.");
				await write("Edit entry", "Likes long answers.");
				await press(ABOUT, "Changes");
				await has(ABOUT, "Removed: Likes short answers.");
				await picture("about-changed");
				await fits();
				await b.evaluate(
					`[...document.querySelectorAll('${ABOUT} [data-bot-changes] button')].find((e) => e.textContent === "Undo").setAttribute("data-undo", ""), 0`,
				);
				await b.click("[data-undo]");
				await has(`${ABOUT} [data-bot-entry]`, "Likes short answers.");
				await has(ABOUT, "Undone");
				await picture("about-undone");
				await press(ABOUT, "What it knows about you");

				await says([run(2, "failure"), run(1, "success")]);
				await looks();
				const NEEDS = part("Needs you");
				await has(NEEDS, question);
				await has(SHEET, "I asked you in the Inbox.");
				assert.equal((await sent("no person sent this message")).length, 1);
				await b.evaluate(`document.querySelector('${NEEDS}').scrollIntoView(), 0`);
				await picture("question");
				await fits();
				await press(NEEDS, `Goat: ${question}`);
				await has("body", "Leave it");
				await picture("question-over");
				await press("[data-sheet-frame]", "Leave it");
				await eventually(
					() => sent("understood, i leave it."),
					(all) => all.length === 1,
				);
				await b.wait('document.querySelectorAll("[data-sheet-frame]").length === 1');
				await picture("question-answered");

				await open();
				/** On a phone Enter is a new line. */
				const send = async (text: string) => {
					await b.type(FIELD, text);
					await press(SHEET, "Send");
				};
				await send("Check the build.");
				await has(NEEDS, "bash");
				assert.ok(!existsSync(join(bin, "first")));
				await picture("held");
				await fits();
				await press(`${SHEET}`, "Look at it");
				await still();
				await picture("held-whole");
				await press("[data-sheet-frame]", "Allow this call");
				await has(SHEET, "The first call ran.");
				assert.ok(existsSync(join(bin, "first")));

				await send("Once more.");
				await has(NEEDS, "bash");
				assert.ok(!existsSync(join(bin, "second")));
				await b.click(`${NEEDS} [data-ask]`);
				await b.wait('document.querySelectorAll("[data-sheet-frame]").length === 2');
				await picture("held-over");
				await press("[data-sheet-frame]", "Allow this call");
				await eventually(
					() => sent("the second call ran."),
					(all) => all.length === 1,
				);
				assert.ok(existsSync(join(bin, "second")));
				await picture("held-answered");
				assert.deepEqual(b.errors, []);
			} catch (error) {
				await shot(`all-${size}-FAILED`).catch(() => {});
				throw error;
			} finally {
				process.env.PATH = path;
				await p.close(context);
				await rm(bin, { recursive: true, force: true });
			}
		},
	);

const LONG =
	"Sorted all eight pull requests against main. Go on with 166, 165 and 168; write 163, 162, 164 and 169 anew from main; close 167, since main has most of it another way. Nothing was pushed.";
const MARKED =
	"**The job is done.** Three go on.\n\nLook in `/tmp` for the rest.\n\nWhat I lack is **pausing a bot**, so you do that.";

it(
	"gives the conversation most of the room when much was done and nothing runs",
	{ skip, timeout: 110_000 },
	async () => {
		const { p, b, asServer, shown, unfold, closed, shot, fits } = await world([MARKED]);
		try {
			await asServer(async (ctx) => {
				const store = await ctx.get(JobStore, {});
				const items = await allOf((options) => store.jobs.open.page({}, 100, ctx, options));
				const report = { outcome: "done", summary: LONG, evidence: "gh pr list" } as const;
				const by = { kind: "person", person: p.as.person } as const;
				for (const { id, state } of items)
					await store.step(
						{
							id,
							from: [state],
							to: { state: "closed", why: "none", report, closed: { outcome: "accepted", by, note: "" } },
						},
						ctx,
					);
			});
			for (const [size, viewport] of VIEWPORTS) {
				await b.size(viewport);
				await p.open("/");
				await b.click("[data-door]");
				await shown();
				if (size === VIEWPORTS[0][0]) {
					await b.type(FIELD, "How is it?");
					await b.enter();
				}
				await b.wait(`document.querySelector("${SHEET}").textContent.includes("pausing a bot")`);
				await sleep(1_000);
				await shot(`crowded-${size}`);
				await fits();
				const { height } = await b.box(`${SHEET} section[aria-label^="Conversation"]`);
				const { height: whole } = await b.box(SHEET);
				assert.ok(height >= whole * 0.7, `the conversation has ${height} of ${whole} px`);
				if (size === "1280") {
					const { width } = await b.box(`${SHEET} section[aria-label^="Conversation"]`);
					assert.ok(width >= 750 && height >= 600, `the conversation is ${width} by ${height} px`);
				}
				await unfold();
				await b.click(`${SHEET} section[aria-label="Done today"] button`);
				await shot(`crowded-${size}-done`);
				await fits();
				await b.escape();
				await closed();
			}
		} finally {
			await p.close(context);
		}
	},
);

/** Pi's test model writing as slowly as a real one, in `folder`. Its own name is reserved for Pi's plugins. */
async function slowModel(folder: string) {
	const model = join(folder, "model");
	await cp(TEST_MODEL_PROVIDER, model, { recursive: true });
	await symlink(join(ROOT, "node_modules"), join(folder, "node_modules"));
	for (const [name, from, to] of [
		["plugin.json", '"pi.test-model-provider"', '"beowulf.slow-model", "version": "0.0.0"'],
		["contract.ts", 'plugin("pi.test-model-provider")', 'plugin("beowulf.slow-model")'],
		[
			"worker.ts",
			"fauxProvider({ provider: FAUX_PROVIDER })",
			"fauxProvider({ provider: FAUX_PROVIDER, tokensPerSecond: 18 })",
		],
	] as const) {
		const text = await readFile(join(model, name), "utf8");
		assert.equal(text.split(from).length, 2, name);
		await writeFile(join(model, name), text.replace(from, to));
	}
	const { FauxModelProvider } = await import(join(model, "contract.ts"));
	const provide: typeof testModelProvider = (server, { workspace, by, script }, ctx) =>
		server.host.root(async (own) => {
			const input = { script: [...script!] };
			const args = { workspace, name: "Slow", input, by: { kind: "person", person: by.person } } as const;
			return (await makeThing(await own.get(Things, {}), FauxModelProvider, args, own)).thing as never;
		}, ctx);
	return { model, provide };
}

it(
	"takes the first touch on the phone's line and on Stop all work, however long, while an answer is written",
	{ skip, timeout: 110_000 },
	async () => {
		const folder = await mkdtemp(join(tmpdir(), "bots-slow-"));
		const { model, provide } = await slowModel(folder);
		const { p, b, asServer, session, shown, shot, fits } = await world(
			[Array.from({ length: 900 }, (_, n) => `Word ${n}.`).join(" ")],
			model,
			provide,
		);
		try {
			await b.size({ ...PHONE, width: 380 });
			await p.open("/");
			await b.click("[data-door]");
			await shown();
			await shot("line-380");
			assert.equal(
				await b.evaluate(`document.querySelector("${LINE}").textContent.trim()`),
				"1 needs you, 1 running",
			);
			const talk = `${SHEET} section[aria-label^="Conversation"]`;
			const written = () => b.evaluate<number>(`document.querySelector('${talk}').textContent.length`);
			const writes = async () => {
				const before = await written();
				await eventually(written, (now) => now > before);
			};
			const touch = async (selector: string, held: number) => {
				const { x, y, width, height } = await b.box(selector);
				const at = { x: x + width / 2, y: y + height / 2 };
				await b.call("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [at] });
				await sleep(held);
				await b.call("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
			};
			const STOP = `${SHEET} [data-stop-all] button`;
			const isOpen = (open: boolean) => b.wait(`document.querySelector("${LINE}").ariaExpanded === "${open}"`);
			const sheets = (count: number) => b.wait(`document.querySelectorAll("[role=dialog]").length === ${count}`);
			for (const isWriting of [false, true]) {
				if (isWriting) {
					await b.type(FIELD, "Tell me all.");
					await b.click(`${SHEET} [data-composer-send]`);
					await b.wait(`document.querySelector('${talk}').textContent.includes("Word 3.")`);
				}
				for (const held of [50, 100, 200]) {
					if (isWriting) await writes();
					await touch(LINE, held);
					await isOpen(true);
					await sleep(700);
					await touch(LINE, held);
					await isOpen(false);
					await sleep(700);
					await touch(STOP, held);
					await sheets(2);
					// Until it stands: each written word begins a movement of its own, so none are waited for.
					await sleep(700);
					await b.escape();
					await sheets(1);
					await sleep(700);
					if (isWriting) await writes();
				}
				await fits();
				// Twice in one place: it opens and folds again, and nothing else is pressed.
				await touch(LINE, 0);
				await sleep(120);
				await touch(LINE, 0);
				await sleep(700);
				await isOpen(false);
				await sheets(1);
			}
			await shot("line-380-writing");
			const waits = await asServer(async (ctx) => {
				const { jobs } = await ctx.get(JobStore, {});
				return (await allOf((options) => jobs.open.page({}, 100, ctx, options))).map(({ state }) => state).sort();
			});
			assert.deepEqual(waits, ["failed", "running"], "no job was stopped");
			assert.equal((await asServer((ctx) => rowNow(session, ctx)))!.summary!.run !== "idle", true, "still writing");
			assert.deepEqual(b.errors, []);
		} finally {
			await p.close(context);
			await rm(folder, { recursive: true, force: true });
		}
	},
);

it(
	"opens no Stop all work by a touch on the phone's line while the stop is lifted elsewhere",
	{ skip, timeout: 110_000 },
	async () => {
		const { p, b, shown } = await world([]);
		try {
			const all = (act: "stop" | "goOn") =>
				p.server.host.root(async (ctx) => (await ctx.get(StopAll, {}))[act](ctx), context, {
					principal: { kind: "person", person: p.as.person },
				} as never);
			await b.size({ ...PHONE, width: 320 });
			await p.open("/");
			await b.click("[data-door]");
			await shown();
			const expanded = () => b.evaluate<string>(`document.querySelector("${LINE}").ariaExpanded`);
			for (const held of [50, 100, 200]) {
				await all("stop");
				await b.wait('document.querySelector("[data-stopped]") !== null');
				const was = await expanded();
				const { x, y, width, height } = await b.box(LINE);
				const at = { x: x + width - 12, y: y + height / 2 };
				await b.call("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [at] });
				await all("goOn");
				await b.wait(`document.querySelector("${SHEET} [data-stop-all] button") !== null`);
				await sleep(held);
				await b.call("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
				await sleep(700);
				assert.equal(await b.evaluate('document.querySelectorAll("[role=dialog]").length'), 1, `held ${held} ms`);
				assert.notEqual(await expanded(), was, "the line took it");
			}
			assert.deepEqual(b.errors, []);
		} finally {
			await p.close(context);
		}
	},
);
