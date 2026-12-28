// The side view in a real browser on a real server, in each kind of session. Runs with PI_ROAM_BROWSER_TESTS=1 and
// CHROMIUM_BIN; screenshots go to PI_ROAM_SHOTS:
// node --import @earendil-works/pi-roam/v1/testing/register --test side/test/browser.test.ts
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	type FolderPath,
	idOf,
	type PiRoamPrincipal,
	Question,
	type SessionId,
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
import { agentAsks, DESKTOP, openPage, owner, PHONE } from "@earendil-works/pi-roam/v1/testing";
import { AboutStore } from "../../about/store.ts";
import { BotKind, CoordinatorKind, type EntryDraft, SettingsKind } from "../../contract.ts";
import { JobStore, type Step } from "../../jobs/store.ts";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const SHOTS = process.env.PI_ROAM_SHOTS ?? "/tmp/pi-roam-shots/";
const skip =
	process.env.PI_ROAM_BROWSER_TESTS === "1" && process.env.CHROMIUM_BIN !== undefined
		? false
		: "needs PI_ROAM_BROWSER_TESTS=1 and CHROMIUM_BIN";
const VIEWPORTS = [
	["1280", { ...DESKTOP, width: 1280 }],
	["800", { ...DESKTOP, width: 800, height: 600 }],
	["390", { ...PHONE, width: 390 }],
] as const;
const SIDE = "[data-bot-side]";
const BUTTON = "[data-open-bot-side]";
/** The chat has loaded. */
const READY = "document.body.textContent.includes('Start of conversation')";
const fact = (text: string): EntryDraft => ({ text, section: "facts", confidence: "high" });
const closed = { state: "closed", closed: { outcome: "accepted", by: { kind: "plugin" }, note: "" } } as const;

/** A project Shop with its bot, a coordinator Goat with a session, a session of neither, jobs and a question. */
async function world() {
	const p = await openPage({ plugins: [ROOT], as: owner, viewport: VIEWPORTS[0][1] }, context);
	const asServer = <A>(act: (ctx: Ctx<PiRoamPrincipal>) => Promise<A>) => p.server.host.root(act, context);
	const by = { kind: "person", person: p.as.person } as const;
	const folder = join(p.server.home, "shop");
	await mkdir(folder);
	const made = await asServer(async (ctx) => {
		const things = await ctx.get(Things, {});
		const pi = await things.pi({}, ctx);
		const machine = await until((await ctx.get(OneThing, { kind: ThisDevice.name })).thing, (id) => id !== "", ctx);
		const of = { machine, folder: folder as FolderPath } as never;
		const { workspace: project } = await makeWorkspace(
			things,
			Project,
			{ workspace: pi, name: "Shop", input: of, by },
			ctx,
		);
		const bots = await ctx.get(ThingsList, { workspace: project, kind: BotKind.name, from: "" });
		const bot = idOf(BotKind, (await until(bots.list, (now) => now.rows.length > 0, ctx)).rows[0]!)!;
		const session = async (workspace: WorkspaceId, name: string) =>
			sessionOf((await makeWorkspace(things, SessionWorkspace, { workspace, name, input: {}, by }, ctx)).workspace);
		const { thing: goat } = await makeThing(
			things,
			CoordinatorKind,
			{ workspace: pi, name: "Goat", input: {}, by },
			ctx,
		);
		const sessions = {
			coordinator: await session(pi, "Goat's"),
			project: await session(project, "Fix the cart"),
			neither: await session(pi, "Notes"),
		};
		const mara = withTicks(await ctx.get(BotKind.contract, { workspace: project, thing: bot }), "edit")!;
		await mara.editProfile(
			{ rev: 0, name: "Mara", role: "Keeper of the shop", soul: "Terse. Asks before it deletes." },
			ctx,
		);
		const facts = ["Prices are in cents.", "The cart lives in src/cart.", "Tests need a fresh database."];
		await mara.changeMemory({ add: [...facts, "A", "B", "C", "D"].map((text) => fact(text.padEnd(2, "."))) }, ctx);
		const held = withTicks(await ctx.get(CoordinatorKind.contract, { workspace: pi, thing: goat }), "edit")!;
		await held.editProfile({ rev: 0, role: "Looks after every project", soul: "Calm and short." }, ctx);
		await held.takeOn({ session: sessions.coordinator }, ctx);
		const about = await ctx.get(AboutStore, {});
		await about.change({ person: p.as.person, edit: { add: [fact("Likes short answers.")] }, by }, ctx);
		const store = await ctx.get(JobStore, {});
		const add = async (title: string, to: Step) => {
			const job = {
				...{ bot, coordinator: goat, coordinatorName: "Goat", project, projectName: "Shop" },
				...{ asker: sessions.coordinator, title, goal: "Make the cart right.", doneWhen: "The cart tests pass." },
			};
			const { id } = await store.ask({ job, state: "opening", max: 9 }, ctx);
			await store.step({ id, from: ["opening"], to }, ctx);
		};
		await add("Speed up the cart", { state: "failed", why: "run-failed", detail: "The model did not answer." });
		await add("Fix the total", { state: "running" });
		await add("Update the prices", closed);
		return { pi, project, sessions };
	});
	const input = { question: "Which cart should I fix first, the one of the shop or the one of the office?" };
	await agentAsks(p.server.host, made.sessions.project, Question, { input, why: "It has to know." }, context);
	const path = (session: SessionId) =>
		`/w/${session === made.sessions.project ? `${made.pi}/${made.project}` : made.pi}/${session}`;
	return { p, b: p.browser, ...made, path };
}

it("opens from the session in one press, at every width, light and dark", { skip, timeout: 170_000 }, async () => {
	const { p, b, sessions, path } = await world();
	const shot = (name: string) => b.screenshot(join(SHOTS, `side-${name}.png`));
	const fits = async () => {
		assert.ok(await b.evaluate("document.documentElement.scrollWidth <= innerWidth"), "the page");
		const wide = await b.evaluate<string[]>(
			`[document.querySelector("${SIDE}"), ...document.querySelectorAll("${SIDE} *")].filter((e) => !(e instanceof SVGElement) && e.ariaHidden !== 'true' && getComputedStyle(e).overflowX !== "hidden" && e.clientWidth > 0 && e.scrollWidth > e.clientWidth + 1).map((e) => e.outerHTML.slice(0, 120))`,
		);
		assert.deepEqual(wide, [], "nothing in it scrolls sideways");
		const over = await b.evaluate<string[]>(
			`[...document.querySelectorAll("${SIDE} section")].filter((e) => [...e.children].some((c) => c.getBoundingClientRect().bottom > e.getBoundingClientRect().bottom + 1)).map((e) => e.ariaLabel)`,
		);
		assert.deepEqual(over, [], "no part runs into the next");
	};
	try {
		for (const [size, viewport] of VIEWPORTS)
			for (const scheme of ["light", "dark"] as const) {
				await b.size(viewport);
				await b.colorScheme(scheme);
				for (const [kind, name] of [
					["coordinator", "Goat"],
					["project", "Mara"],
				] as const) {
					await p.open(path(sessions[kind]));
					await b.wait(READY);
					// Pi keeps it open from the round before: then it has no button until it is closed.
					await b.wait(`document.querySelector("${BUTTON}, ${SIDE} [data-bot-page]") !== null`);
					if (await b.evaluate(`document.querySelector("${SIDE}") !== null`)) {
						assert.equal(await b.evaluate(`document.querySelectorAll("${BUTTON}").length`), 0);
						await b.click(`[aria-label="Close ${name}"]`);
					}
					await b.wait(`document.querySelector("${BUTTON}")?.checkVisibility() === true`);
					assert.equal(await b.evaluate(`document.querySelectorAll("${BUTTON}").length`), 1);
					await shot(`${kind}-${size}-${scheme}-closed`);
					await b.click(BUTTON);
					await b.wait(`document.querySelector('${SIDE} [data-bot-page]')?.textContent.includes("${name}")`);
					await b.wait(`!/Loading/.test(document.querySelector("${SIDE}").textContent)`);
					await b.wait(`document.querySelector("${BUTTON}") === null`);
					await shot(`${kind}-${size}-${scheme}`);
					await fits();
					const composer = "document.querySelector('[data-composer-field]')?.checkVisibility() === true";
					assert.equal(await b.evaluate(composer), size !== "390", "a phone shows one of the two");
					// Everything in it opened, one after another: an opened part may hold more to open.
					while (
						await b.evaluate<boolean>(
							`document.querySelector('${SIDE} [aria-expanded=false]:not([aria-haspopup])') !== null`,
						)
					)
						await b.evaluate(
							`document.querySelector('${SIDE} [aria-expanded=false]:not([aria-haspopup])').click()`,
						);
					await b.wait(`!/Loading/.test(document.querySelector("${SIDE}").textContent)`);
					await fits();
					await b.evaluate(`document.querySelector("${SIDE}").firstElementChild.scrollIntoView()`);
					await shot(`${kind}-${size}-${scheme}-unfolded`);
					const last = `[...document.querySelectorAll('${SIDE} section')].at(-1)`;
					await b.evaluate(`${last}.scrollIntoView({ block: "end" })`);
					assert.ok(
						await b.evaluate(`${last}.getBoundingClientRect().bottom <= innerHeight + 1`),
						"its end is in reach",
					);
					await shot(`${kind}-${size}-${scheme}-end`);
				}
				await p.open(path(sessions.neither));
				await b.wait(READY);
				await shot(`neither-${size}-${scheme}`);
				assert.equal(await b.evaluate(`document.querySelectorAll("${BUTTON}").length`), 0);
			}
		assert.deepEqual(b.errors, []);
	} finally {
		await p.close(context);
	}
});

it(
	"has the voice at the composer of a coordinator's own session alone",
	{
		skip: skip || (process.platform === "darwin" ? false : "needs macOS"),
		timeout: 110_000,
	},
	async () => {
		const { p, b, pi, sessions, path } = await world();
		try {
			const thing = await p.server.host.root(
				async (ctx) => until((await ctx.get(OneThing, { kind: SettingsKind.name })).thing, (id) => id !== "", ctx),
				context,
			);
			await (await p.server.client(p.as, context)).root(async (ctx) => {
				const held = await ctx.get(SettingsKind.contract, { workspace: pi, thing: thing as never });
				await withTicks(held, "edit")!.set({ voice: { listen: true, speak: true, language: "en" } }, ctx);
			}, context);
			for (const [size, viewport] of VIEWPORTS)
				for (const scheme of ["light", "dark"] as const) {
					await b.size(viewport);
					await b.colorScheme(scheme);
					await p.open(path(sessions.coordinator));
					await b.wait("document.querySelector('[data-voice]')?.checkVisibility() === true");
					await b.wait(READY);
					await b.screenshot(join(SHOTS, `side-voice-${size}-${scheme}.png`));
					assert.ok(await b.evaluate("document.documentElement.scrollWidth <= innerWidth"));
					await p.open(path(sessions.project));
					await b.wait(READY);
					assert.equal(await b.evaluate("document.querySelector('[data-voice]') === null"), true);
				}
			assert.deepEqual(b.errors, []);
		} finally {
			await p.close(context);
		}
	},
);
