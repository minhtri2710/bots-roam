// The question that allows updates, in a real browser on a real server, at 1280 and 390, light and dark. Runs with
// PI_ROAM_BROWSER_TESTS=1 and CHROMIUM_BIN; screenshots go to PI_ROAM_SHOTS.
import assert from "node:assert/strict";
import { join } from "node:path";
import { it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	type PiRoamPrincipal,
	Request,
	sessionOf,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { makeWorkspace, raiseAsServer, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { DESKTOP, openPage, owner, PHONE } from "@earendil-works/pi-roam/v1/testing";
import { UpdateRequest } from "../contract.ts";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const SHOTS = process.env.PI_ROAM_SHOTS ?? "/tmp/pi-roam-shots/";
const skip =
	process.env.PI_ROAM_BROWSER_TESTS === "1" && process.env.CHROMIUM_BIN !== undefined
		? false
		: "needs PI_ROAM_BROWSER_TESTS=1 and CHROMIUM_BIN";
const FROM = "6a6c70f0f0fe2c5ded856e3372b44aa334977497";
const TO = "914f194a2b6b0c7d1e5f4a3928170615243342ab";
const YES = "Merge and update";

for (const [size, viewport] of [
	["1280", { ...DESKTOP, width: 1280 }],
	["390", { ...PHONE, width: 390 }],
] as const)
	for (const scheme of ["light", "dark"] as const)
		it(`says what its yes allows, at ${size}, ${scheme}`, { skip, timeout: 60_000 }, async () => {
			const p = await openPage({ plugins: [ROOT], as: owner, viewport }, context);
			const b = p.browser;
			const asServer = <A>(act: (ctx: Ctx<PiRoamPrincipal>) => Promise<A>) => p.server.host.root(act, context);
			try {
				await b.call("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: scheme }] });
				const request = await asServer(async (ctx) => {
					const things = await ctx.get(Things, {});
					const by = { kind: "person", person: p.as.person } as const;
					const at = { workspace: await things.pi({}, ctx), name: "Goat's", input: {}, by };
					const session = sessionOf((await makeWorkspace(things, SessionWorkspace, at, ctx)).workspace);
					const source = "git:github.com/acme/bots-roam";
					const input = {
						...{ coordinator: "Goat", matter: "https://github.com/acme/bots-roam/pull/16" },
						...{
							what: "Merge PR #16 and update Bots in Pi?",
							why: "Its checks are green.",
							choices: [YES, "Leave it"],
						},
						yes: YES,
						updates: [
							{
								source,
								label: source,
								plugins: ["beowulf.bots"],
								adds: [],
								drops: [],
								from: FROM,
								to: TO,
								print: "",
							},
						],
					};
					const workspace = session as unknown as WorkspaceId;
					const ask = { workspace, input, why: input.why, by: { kind: "agent", session }, key: "one" };
					return (await raiseAsServer(things, UpdateRequest, ask as never, ctx)).request;
				});
				const press = async (words: string) => {
					await b.wait(`(() => {
						document.querySelector("[data-press]")?.removeAttribute("data-press");
						const e = [...document.querySelectorAll("button")].filter((e) => e.checkVisibility() && !e.disabled && (e.getAttribute("aria-label") ?? e.textContent).startsWith(${JSON.stringify(words)})).at(-1);
						if (e === undefined) return false;
						e.scrollIntoView({ block: "center" });
						const { x, y, width, height } = e.getBoundingClientRect();
						if (!e.contains(document.elementFromPoint(x + width / 2, y + height / 2))) return false;
						const at = [x, y, width, height].join();
						if (window.restsAt?.at !== at || window.restsAt.e !== e) window.restsAt = { e, at, since: performance.now() };
						if (performance.now() - window.restsAt.since < 300) return false;
						e.dataset.press = "";
						return true;
					})()`);
					await b.click("[data-press]");
				};
				await p.open("/?app=pi.coding.app");
				await b.wait("document.querySelector('[data-door-badge], [data-rail-waits]') !== null");
				if (size === "390") await press("Projects and sessions");
				await press("Inbox");
				await press("Goat: Merge PR #16");
				const card = "document.querySelector('[data-allows-updates]')";
				await b.wait(`${card}?.checkVisibility() === true`);
				const text = (await b.evaluate(`${card}.textContent`)) as string;
				for (const part of ["beowulf.bots", FROM, TO, `Only “${YES}” allows`]) assert.ok(text.includes(part), part);
				assert.ok(!text.includes("Its checks are green"), "an agent's words stand apart");
				assert.equal(await b.evaluate(`${card}.scrollWidth <= ${card}.clientWidth`), true, "nothing is cut");
				await b.evaluate(`${card}.scrollIntoView({ block: "start" })`);
				await b.screenshot(join(SHOTS, `update-${size}-${scheme}.png`));
				await press(YES);
				await b.wait("document.querySelector('[data-held-answer]') !== null");
				await b.screenshot(join(SHOTS, `update-${size}-${scheme}-held.png`));
				await b.wait("document.querySelector('[data-held-answer]') === null");
				const client = await p.server.client(p.as, context);
				const { outcome } = await client.root(
					async (ctx) => withTicks(await ctx.get(Request, { request }), "view")!.read({}, ctx),
					context,
				);
				assert.ok(outcome?.kind === "resolved");
				assert.deepEqual(
					outcome.answers?.map(({ answer }) => answer),
					[{ choice: YES }],
				);
			} finally {
				await p.close(context);
			}
		});
