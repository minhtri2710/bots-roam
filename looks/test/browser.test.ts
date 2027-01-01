// What a person writes to a coordinator's question, in a real browser on a real server: in Pi's Inbox and in the sheet over
// the page, at 1280 and 380. Runs with PI_ROAM_BROWSER_TESTS=1 and CHROMIUM_BIN; screenshots go to PI_ROAM_SHOTS.
// node --import @earendil-works/pi-roam/v1/testing/register --test looks/test/browser.test.ts
import assert from "node:assert/strict";
import { join } from "node:path";
import { it } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	type PiRoamPrincipal,
	Request,
	type RequestId,
	sessionOf,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { makeWorkspace, raiseAsServer, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { DESKTOP, openPage, owner, PHONE } from "@earendil-works/pi-roam/v1/testing";
import { PersonRequest } from "../contract.ts";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const SHOTS = process.env.PI_ROAM_SHOTS ?? "/tmp/pi-roam-shots/";
const skip =
	process.env.PI_ROAM_BROWSER_TESTS === "1" && process.env.CHROMIUM_BIN !== undefined
		? false
		: "needs PI_ROAM_BROWSER_TESTS=1 and CHROMIUM_BIN";
const VIEWPORTS = [
	["1280", { ...DESKTOP, width: 1280 }],
	["380", { ...PHONE, width: 380 }],
] as const;

async function world(viewport: (typeof VIEWPORTS)[number][1]) {
	const p = await openPage({ plugins: [ROOT], as: owner, viewport }, context);
	const asServer = <A>(act: (ctx: Ctx<PiRoamPrincipal>) => Promise<A>) => p.server.host.root(act, context);
	const by = { kind: "person", person: p.as.person } as const;
	const session = await asServer(async (ctx) => {
		const things = await ctx.get(Things, {});
		const pi = await things.pi({}, ctx);
		return sessionOf(
			(await makeWorkspace(things, SessionWorkspace, { workspace: pi, name: "Goat's", input: {}, by }, ctx))
				.workspace,
		);
	});
	const asks = (what: string) =>
		asServer(async (ctx) => {
			const input = { coordinator: "Goat", matter: what, what, why: "It has to know.", choices: ["Red", "Blue"] };
			const ask = {
				workspace: session as unknown as WorkspaceId,
				input,
				why: input.why,
				by: { kind: "agent", session },
				key: what,
			};
			return (await raiseAsServer(await ctx.get(Things, {}), PersonRequest, ask as never, ctx)).request;
		});
	/** What Pi has taken for it. */
	const answers = async (request: RequestId) => {
		const client = await p.server.client(p.as, context);
		return client.root(async (ctx) => {
			const { outcome } = await withTicks(await ctx.get(Request, { request }), "view")!.read({}, ctx);
			return outcome?.kind === "resolved" ? (outcome.answers ?? []).map(({ answer }) => answer) : [];
		}, context);
	};
	return { p, b: p.browser, session, asks, answers };
}

const FIELD = "textarea[maxlength='4000']";
/** The page is loaded as far as the count of what needs the reader. */
const COUNTED = "document.querySelector('[data-door-badge], [data-rail-waits]') !== null";

function hands(b: Awaited<ReturnType<typeof world>>["b"]) {
	/** The last shown button that says `words`, marked for a press. */
	const find = async (words: string) => {
		// Looked for again until it lies free and still: a page that loads moves its buttons, a list that is read again draws
		// its rows anew, and a row may lie under a sheet.
		await b.wait(`(() => {
			if (document.getAnimations().some((one) => one.playState === "running")) return false;
			document.querySelector("[data-press]")?.removeAttribute("data-press");
			const e = [...document.querySelectorAll("button")].filter((e) => e.checkVisibility() && !e.disabled && (e.getAttribute("aria-label") ?? e.textContent).startsWith(${JSON.stringify(words)})).at(-1);
			if (e === undefined) return false;
			e.scrollIntoView({ block: "center" });
			const { x, y, width, height } = e.getBoundingClientRect();
			if (!e.contains(document.elementFromPoint(x + width / 2, y + height / 2))) return false;
			const at = [x, y, width, height].join();
			if (window.restsAt?.at !== at || window.restsAt.e !== e) window.restsAt = { e, at, since: performance.now() };
			if (performance.now() - window.restsAt.since < 100) return false;
			e.dataset.press = "";
			return true;
		})()`);
	};
	const press = async (words: string) => {
		await find(words);
		await b.click("[data-press]");
	};
	const reads = (text: string) =>
		b.wait(
			`document.querySelector(${JSON.stringify(FIELD)})?.value === ${JSON.stringify(text)} && !document.querySelector(${JSON.stringify(FIELD)}).disabled`,
		);

	/** In the coordinator's sheet: the Inbox under it has a row with the same words. */
	const isListed = async () => {
		const listed = 'document.querySelector("[data-door-sheet]")?.textContent.includes("Goat: Which cart?")';
		// On a phone the lists may be folded into one line.
		const folded = "[data-door-sheet] h3 button[aria-expanded=false]";
		await b.wait(`${listed} || document.querySelector("${folded}") !== null`);
		if (await b.evaluate(`document.querySelector("${folded}") !== null`)) await b.click(folded);
		await b.wait(listed);
	};
	return { find, press, reads, isListed };
}

for (const [size, viewport] of VIEWPORTS)
	it(
		`keeps an answer that is being written, in the Inbox and over the page, at ${size}`,
		{ skip, timeout: 60_000 },
		async () => {
			const { p, b, asks } = await world(viewport);
			const { find, press, reads, isListed } = hands(b);
			try {
				await asks("Which cart?");
				await asks("Which wheel?");
				await p.open("/?app=pi.coding.app");
				await b.wait(COUNTED);
				const isAway = () => b.wait(`document.querySelector(${JSON.stringify(FIELD)}) === null`);
				/** The phone's sheet has no button for it. */
				const close = async () => {
					await (size === "380" ? b.escape() : press("Close"));
					await isAway();
				};
				const inbox = async () => {
					if (size === "380") await press("Projects and sessions");
					await press("Inbox");
				};

				await inbox();
				await press("Goat: Which cart?");
				await reads("");
				await b.type(FIELD, "The red");
				await asks("Which bell?");
				await b.wait(
					`document.querySelector('[data-door], [aria-label^="Coordinator: 3 "]')?.getAttribute("aria-label")?.includes(": 3 ")`,
				);
				// Into whatever has the focus.
				await b.call("Input.insertText", { text: " one" });
				await reads("The red one");
				await b.screenshot(join(SHOTS, `ask-${size}-inbox.png`));

				await close();
				await press("Goat: Which wheel?");
				await reads("");
				await close();

				await press("Coordinator");
				await isListed();
				await press("Goat: Which cart?");
				await reads("The red one");
				await b.screenshot(join(SHOTS, `ask-${size}-over.png`));
				assert.equal(
					await b.evaluate(`JSON.stringify([{ ...localStorage }, { ...sessionStorage }]).includes("The red")`),
					false,
				);

				const gone = (what: string) =>
					b.wait(
						`![...document.querySelectorAll("button")].some((e) => e.checkVisibility() && e.textContent.startsWith("Goat: ${what}"))`,
					);
				for (const [i, what] of ["Which cart?", "Which wheel?", "Which bell?"].entries()) {
					if (i > 0) {
						// Two presses at one place within DOUBLE_MS of view/stray.tsx are a double click, and the second is dropped.
						await sleep(700);
						await press(`Goat: ${what}`);
						await reads("");
						await b.type(FIELD, "Any");
					}
					await find("Send");
					if (size === "380") {
						const { x, y, width, height } = await b.box("[data-press]");
						const at = { x: x + width / 2, y: y + height / 2 };
						await b.call("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [at] });
						await sleep([50, 100, 200][i]!);
						await b.call("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
					} else await b.click("[data-press]");
					await isAway();
					await gone(what);
				}
			} finally {
				await p.close(context);
			}
		},
	);

for (const [how, wait] of [
	["just after the press", 0],
	["while the answer can be taken back", 1_000],
] as const)
	it(`sends an answer once whose page is left ${how}`, { skip, timeout: 60_000 }, async () => {
		const { p, b, asks, answers } = await world(VIEWPORTS[1][1]);
		const { press, reads } = hands(b);
		try {
			const request = await asks("Which cart?");
			await p.open("/?app=pi.coding.app");
			await b.wait(COUNTED);
			await press("Projects and sessions");
			await press("Inbox");
			await press("Goat: Which cart?");
			await reads("");
			await press("Blue");
			if (wait > 0) {
				await b.wait("document.querySelector('[data-held-answer]') !== null");
				await sleep(wait);
				assert.deepEqual(await answers(request), []);
			}
			await b.open("about:blank");
			await sleep(5_000);
			assert.deepEqual(await answers(request), [{ choice: "Blue" }]);
		} finally {
			await p.close(context);
		}
	});

for (const [how, from, to] of [
	["the phone is turned", { ...PHONE, width: 380 }, { ...PHONE, width: 844, height: 390 }],
	["the window is narrowed", { ...DESKTOP, width: 1280 }, { ...DESKTOP, width: 380 }],
] as const)
	it(
		`keeps an answer that is being written in the coordinator's sheet when ${how}`,
		{ skip, timeout: 60_000 },
		async () => {
			const { p, b, asks } = await world(from);
			const { press, reads, isListed } = hands(b);
			const turn = async (viewport: typeof from | typeof to) => {
				await b.size(viewport);
				await b.wait(`innerWidth === ${viewport.width}`);
				await sleep(500);
			};
			/** A page that closed the sheet as it turned gives the text back in the next one. */
			const again = async () => {
				if (await b.evaluate(`document.querySelector(${JSON.stringify(FIELD)}) !== null`)) return;
				if (await b.evaluate("document.querySelector('[data-door-sheet]') === null")) await press("Coordinator");
				await isListed();
				await press("Goat: Which cart?");
			};
			try {
				await asks("Which cart?");
				await p.open("/?app=pi.coding.app");
				await b.wait(COUNTED);
				await press("Coordinator");
				await isListed();
				await press("Goat: Which cart?");
				await reads("");
				await b.type(FIELD, "The red");
				await turn(to);
				await b.screenshot(join(SHOTS, `ask-turned-${to.width}-${to.height}.png`));
				await again();
				await reads("The red");
				await b.click(FIELD);
				await b.call("Input.insertText", { text: " one" });
				await turn(from);
				await again();
				await reads("The red one");
				await press("Send");
				await b.wait(`document.querySelector(${JSON.stringify(FIELD)}) === null`);
			} finally {
				await p.close(context);
			}
		},
	);
