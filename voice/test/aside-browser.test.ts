// Bots' microphone beside another plugin that does speech (./stand-in.ts), in a real browser: every change of what is
// drawn is noted as the page makes it, so also one that no picture would show. Runs with PI_ROAM_BROWSER_TESTS=1 and
// CHROMIUM_BIN: node --import ./test/register.mjs --test voice/test/aside-browser.test.ts
import assert from "node:assert/strict";
import { join } from "node:path";
import { after, before, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	type PiRoamPrincipal,
	type SessionId,
	sessionOf,
	until,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { makeThing, makeWorkspace, OneThing, ServerRuntime, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { DESKTOP, type OpenedPage, openPage, owner } from "@earendil-works/pi-roam/v1/testing";
import { CoordinatorKind, SettingsKind } from "../../contract.ts";
import { BYSTANDER, bystanderPlugin, STAND_IN, standIn, standInPlugin, take } from "./stand-in.ts";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const skip =
	process.env.PI_ROAM_BROWSER_TESTS === "1" && process.env.CHROMIUM_BIN !== undefined
		? process.platform === "darwin"
			? false
			: "needs macOS"
		: "needs PI_ROAM_BROWSER_TESTS=1 and CHROMIUM_BIN";
/** How long nothing may change before the page counts as done: longer than a look at the machine takes once it is known. */
const CALM_MS = 3_000;
const WAITS = [0, 1_500];

/** Notes at each change of the page what is drawn: the message box, Bots' voice, the other's. */
const NOTES = `globalThis.notes = [];
const look = () => {
	const has = (what) => document.querySelector(what) !== null;
	const now = [has("[data-composer-field]") && "box", has("[data-voice]") && "bots", has("[data-other-voice]") && "voice"].filter(Boolean).join(" ");
	if (globalThis.notes.at(-1)?.now !== now) globalThis.notes.push({ at: Math.round(performance.now()), now });
};
new MutationObserver(look).observe(document, { childList: true, subtree: true, attributes: true });`;
type Note = { at: number; now: string };

let p: OpenedPage;
let pi: WorkspaceId;
let sessions: { goat: SessionId; hen: SessionId; plain: SessionId };
const asServer = <A>(act: (ctx: Ctx<PiRoamPrincipal>) => Promise<A>) => p.server.host.root(act, context);
const path = (session: SessionId) => `/w/${pi}/${session}`;

/** What was drawn since the last call, once it stays: and it fits `last`. */
async function drawn(what: string, last: string): Promise<string[]> {
	const { browser: b } = p;
	// Counted from now: what was drawn before may look the same as what comes.
	const from = await b.evaluate<number>("performance.now()");
	await b.wait(
		`globalThis.notes?.at(-1)?.now === ${JSON.stringify(last)} && performance.now() - Math.max(${from}, notes.at(-1).at) > ${CALM_MS}`,
	);
	const notes = await b.evaluate<Note[]>("globalThis.notes.splice(0, notes.length - 1).concat(notes)");
	await b.evaluate("void notes.splice(0, notes.length, notes.at(-1))");
	console.log(`${what}: ${notes.map(({ at, now }) => `${at} ms [${now}]`).join(" ")}`);
	return notes.map(({ now }) => now);
}
/** How often `who` came. */
const came = (notes: readonly string[], who: string) =>
	notes.filter((now, at) => now.split(" ").includes(who) && !(notes[at - 1] ?? "").split(" ").includes(who)).length;
const both = (notes: readonly string[]) => notes.filter((now) => /bots voice/.test(now));

async function load(session: SessionId): Promise<void> {
	await p.open("/_pi-roam/signed-in");
	await p.open(path(session));
}
/** As a link in the page goes there: without a new document. */
const go = (session: SessionId) =>
	p.browser.evaluate(
		`(() => { const a = document.createElement("a"); a.href = ${JSON.stringify(path(session))}; document.body.append(a); a.click(); a.remove(); })()`,
	);
async function turn(on: boolean, plugin = STAND_IN): Promise<void> {
	const { plugins } = (await p.server.host.registry(ServerRuntime, context)).value;
	const answer = await plugins.change({ kind: "switch", request: { plugins: [plugin], on } }, context);
	assert.equal(answer.kind, "delivered", JSON.stringify(answer));
}

before(async () => {
	if (skip) return;
	const ownServer = "it turns a plugin off and on";
	p = await openPage({ plugins: [ROOT], as: owner, viewport: DESKTOP, ownServer }, context);
	// As an owner has it: one given to the test's server can't be turned off.
	await standInPlugin(join(p.server.userRoot, "voice"));
	await bystanderPlugin(join(p.server.userRoot, "bystander"));
	await p.server.apply(context);
	assert.deepEqual(p.server.errors, []);
	const by = { kind: "person", person: p.as.person } as const;
	await asServer(async (ctx) => {
		const things = await ctx.get(Things, {});
		pi = await things.pi({}, ctx);
		const session = async (name: string) =>
			sessionOf(
				(await makeWorkspace(things, SessionWorkspace, { workspace: pi, name, input: {}, by }, ctx)).workspace,
			);
		const coordinator = async (name: string) => {
			const { thing } = await makeThing(things, CoordinatorKind, { workspace: pi, name, input: {}, by }, ctx);
			const its = await session(`${name}'s`);
			const held = await ctx.get(CoordinatorKind.contract, { workspace: pi, thing });
			await withTicks(held, "edit")!.takeOn({ session: its }, ctx);
			return its;
		};
		sessions = { goat: await coordinator("Goat"), hen: await coordinator("Hen"), plain: await session("Notes") };
	});
	const thing = await asServer(async (ctx) =>
		until((await ctx.get(OneThing, { kind: SettingsKind.name })).thing, (id) => id !== "", ctx),
	);
	await (await p.server.client(p.as, context)).root(async (ctx) => {
		const held = await ctx.get(SettingsKind.contract, { workspace: pi, thing: thing as never });
		await withTicks(held, "edit")!.set({ voice: { listen: true, speak: false, language: "en" } }, ctx);
	}, context);
	await p.browser.call("Page.addScriptToEvaluateOnNewDocument", { source: NOTES });
	// The small program is compiled at the first look: not what is measured.
	await load(sessions.goat);
	await p.browser.wait("document.querySelector('[data-voice]') !== null");
});
after(async () => {
	await p?.close(context);
});

const cases = { skip, timeout: 170_000 };
it("draws one microphone at a time as the page loads, however late the other plugin knows", cases, async () => {
	for (const waitMs of WAITS)
		for (const taken of [true, false]) {
			standIn.waitMs = waitMs;
			take(taken);
			await load(sessions.goat);
			const notes = await drawn(`load, taken ${taken}, answer after ${waitMs} ms`, taken ? "box voice" : "box bots");
			// Until a late answer comes, Bots' own is there.
			if (taken && waitMs > 0) assert.ok(came(notes, "bots") <= 1);
			else assert.equal(came(notes, "bots"), taken ? 0 : 1);
			assert.deepEqual(both(notes), []);
			assert.equal(came(notes, "voice"), taken ? 1 : 0);
		}
	assert.deepEqual(p.browser.errors, []);
});

it("draws one microphone once in the next session", cases, async () => {
	standIn.waitMs = 0;
	for (const taken of [true, false]) {
		take(taken);
		const who = taken ? "voice" : "bots";
		await load(sessions.goat);
		await drawn("before", `box ${who}`);
		for (const to of ["hen", "plain", "goat"] as const) {
			await go(sessions[to]);
			await p.browser.wait(`location.pathname.endsWith("/${sessions[to]}")`);
			const notes = await drawn(`to ${to}, taken ${taken}`, to === "plain" && !taken ? "box" : `box ${who}`);
			assert.equal(came(notes, taken ? "bots" : "voice"), 0);
			assert.ok(came(notes.slice(1), who) <= 1);
		}
	}
	assert.deepEqual(p.browser.errors, []);
});

it("changes over in one step as the other plugin takes over and gives back", cases, async () => {
	take(false);
	await load(sessions.goat);
	await drawn("before", "box bots");
	take(true);
	const taken = await drawn("taken over", "box voice");
	assert.deepEqual([came(taken.slice(1), "bots"), came(taken, "voice"), both(taken)], [0, 1, []]);
	take(false);
	const back = await drawn("given back", "box bots");
	assert.deepEqual([came(back, "bots"), came(back.slice(1), "voice"), both(back)], [1, 0, []]);
	assert.deepEqual(p.browser.errors, []);
});

it("has its own microphone while the other plugin is off, and one of the two when it is on", cases, async () => {
	for (const taken of [true, false]) {
		take(taken);
		const who = taken ? "voice" : "bots";
		await load(sessions.goat);
		await drawn("before", `box ${who}`);
		await turn(false);
		const off = await drawn(`turned off, taken ${taken}`, "box bots");
		assert.deepEqual([came(off.slice(1), "voice"), both(off)], [0, []]);
		await load(sessions.goat);
		const without = await drawn("load without it", "box bots");
		assert.deepEqual([came(without, "bots"), came(without, "voice")], [1, 0]);
		await turn(true);
		const on = await drawn(`turned on, taken ${taken}`, `box ${who}`);
		assert.deepEqual(both(on), []);
		// Until the other plugin has answered, Bots' own may come once more.
		if (taken) assert.ok(came(on.slice(1), "bots") <= 1);
		else assert.equal(came(on.slice(1), "voice"), 0);
	}
	assert.deepEqual(p.browser.errors, []);
});

it("shows what turning off and on a plugin without speech does to the microphone", cases, async () => {
	take(false);
	await load(sessions.goat);
	await drawn("before", "box bots");
	for (const on of [false, true]) {
		await turn(on, BYSTANDER);
		await drawn(`bystander turned ${on ? "on" : "off"}`, "box bots");
	}
	assert.deepEqual(p.browser.errors, []);
});
