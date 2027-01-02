// roam-test: service worker (the one that shows notices is what is tested)
// Adapted in part from Alerts by Jan Bureš, MIT (https://github.com/jan-bures/pi-roam-plugins, b8b2aee): THIRD_PARTY_NOTICES.md.
// Notices in a real browser on a real server: turned on, tested and removed in the settings; and one the server sent, shown
// by the real service worker with no page of Pi's open, whose press opens the place. The browser's sign-up at its push
// service is a stand-in, as that service would be a real one; DevTools delivers what the server sent. Runs with
// PI_ROAM_BROWSER_TESTS=1 and CHROMIUM_BIN, a whole Chromium, as its headless shell shows no notices; screenshots go to
// PI_ROAM_SHOTS. With the server register.
import assert from "node:assert/strict";
import { join } from "node:path";
import { it } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	type KindName,
	type PiRoamPrincipal,
	Question,
	type SessionId,
	sessionOf,
	until,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { FileVaultKind } from "@earendil-works/pi-roam/v1/secrets";
import { makeThing, makeWorkspace, OneThing, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { agentAsks, DESKTOP, openPage, owner, PHONE, within } from "@earendil-works/pi-roam/v1/testing";
import { CoordinatorKind, SettingsKind } from "../../contract.ts";
import { NoticeStore } from "../store.ts";
import { NoticeWork } from "../work.ts";
import { OPEN_MESSAGE, WORKER_PATH, WORKER_SCOPE } from "../worker-file.ts";
import { STAND_IN, testBrowser } from "./stand-in.ts";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const SHOTS = process.env.PI_ROAM_SHOTS ?? "/tmp/pi-roam-shots/";
const skip =
	process.env.PI_ROAM_BROWSER_TESTS === "1" && process.env.CHROMIUM_BIN !== undefined
		? false
		: "needs PI_ROAM_BROWSER_TESTS=1 and CHROMIUM_BIN";
type Call = Ctx<PiRoamPrincipal>;

for (const [size, viewport, scheme] of [
	["1280", { ...DESKTOP, width: 1280 }, "light"],
	["390", { ...PHONE, width: 390 }, "dark"],
] as const)
	it(
		`turns on, tests, shows a notice, opens its place and removes (${size})`,
		{ skip, timeout: 110_000 },
		async () => {
			const device = testBrowser("");
			const page = await openPage(
				{
					plugins: [ROOT, STAND_IN],
					as: owner,
					viewport,
					colorScheme: scheme,
					ownServer: "its service worker stays",
				},
				context,
			);
			const { server, browser: b, origin } = page;
			const asServer = <A>(act: (ctx: Call) => Promise<A>): Promise<A> => server.host.root(act, context);
			const shot = async (name: string, on = "[data-notices]") => {
				await b.evaluate(`document.querySelector(${JSON.stringify(on)}).scrollIntoView({ block: "start" })`);
				// A face that blinks never ends.
				await b.wait(
					"document.getAnimations().every((one) => one.playState !== 'running' || one.effect.getTiming().iterations === Infinity)",
				);
				await b.screenshot(join(SHOTS, `notices-${name}-${size}.png`));
			};
			const press = async (what: string) => {
				await b.evaluate(`document.querySelector("${what}").scrollIntoView({ block: "center" })`);
				await b.click(what);
			};
			try {
				const by = { kind: "person", person: page.as.person } as const;
				const { pi, settings } = await asServer(async (ctx) => {
					const one = async (kind: KindName) =>
						until((await ctx.get(OneThing, { kind })).thing, (id) => id !== "", within(kind, ctx));
					await one(FileVaultKind.name);
					return { pi: await (await ctx.get(Things, {})).pi({}, ctx), settings: await one(SettingsKind.name) };
				});
				// No quiet hours, whatever the time of this run.
				await asServer(async (ctx) => {
					const held = await ctx.get(SettingsKind.contract, { workspace: pi, thing: settings as never });
					await withTicks(held, "edit")!.set({ looks: { quietFrom: 0, quietTo: 0 } }, ctx);
				});
				const settingsPath = `/at/w/${pi}/t/${settings}`;
				await b.call("Page.addScriptToEvaluateOnNewDocument", { source: signUp(device.device) });
				const real = { origin, browserContextId: b.context, permissions: ["notifications"] };
				await b.callBrowser("Browser.grantPermissions", real);

				await page.open(settingsPath);
				await b.wait('document.querySelector("[data-notices-on]") !== null');
				assert.equal(await b.evaluate("window.asked ?? 0"), 0, "no permission asked before the press");
				await shot("off");
				await press("[data-notices-on]");
				await b.wait('document.querySelector("[data-notices-device]") !== null');
				await b.wait('document.querySelector("[data-notices-on]") === null');
				assert.equal(await b.evaluate("window.asked"), 1);
				assert.equal(
					await b.evaluate(
						`navigator.serviceWorker.getRegistration(${JSON.stringify(WORKER_SCOPE)}).then((one) => new URL(one.active.scriptURL).pathname)`,
					),
					WORKER_PATH,
				);
				await press("[data-notices-test]");
				await b.wait('document.querySelector("[data-notices-device]").innerText.includes("Test sent")');
				assert.equal(device.notices()[0]!.body, "Notices work on this device.");
				assert.equal(
					await b.evaluate('document.querySelector("[data-notices]").innerText.includes("push.apple.com")'),
					false,
				);
				const wide = await b.evaluate<string[]>(`[...document.querySelectorAll("[data-notices] *")].filter((e) => {
				const r = e.getBoundingClientRect();
				if (r.width <= 1) return false;
				for (let up = e.parentElement; up !== null; up = up.parentElement) {
					const box = up.getBoundingClientRect();
					if (getComputedStyle(up).overflowX !== "visible" && (r.right > box.right + 1 || r.left < box.left - 1)) return true;
				}
				return r.right > innerWidth + 1 || r.left < -1;
			}).map((e) => e.outerHTML.slice(0, 140))`);
				assert.deepEqual(wide, [], "nothing is cut off");
				await shot("on");

				const ask = async (name: string, question: string): Promise<SessionId> => {
					const session = await asServer(async (ctx) => {
						const things = await ctx.get(Things, {});
						const args = { workspace: pi, name, input: {}, by };
						const made = sessionOf((await makeWorkspace(things, SessionWorkspace, args, ctx)).workspace);
						const { thing } = await makeThing(things, CoordinatorKind, { ...args, name: "Goat" }, ctx);
						const held = await ctx.get(CoordinatorKind.contract, { workspace: pi, thing });
						await withTicks(held, "edit")!.takeOn({ session: made }, ctx);
						return made;
					});
					await agentAsks(
						server.host,
						session,
						Question,
						{ input: { question }, why: "It has to know." },
						context,
					);
					const before = device.notices().length;
					await asServer(async (ctx) => (await ctx.get(NoticeWork, {})).step({ now: Date.now() + 60_000 }, ctx));
					assert.equal(device.notices().length, before + 1);
					return session;
				};
				/** What the server sent last, brought to the browser as its push service would. */
				const deliver = async () => {
					const data = JSON.stringify(device.notices().at(-1));
					await b.call("ServiceWorker.enable");
					const refused: string[] = [];
					// Which number the browser gave the worker, no command tells: the others take no push.
					for (let id = 0; id < 12; id++)
						await b
							.call("ServiceWorker.deliverPushMessage", { origin, registrationId: String(id), data })
							.catch((error) => refused.push(`${id}: ${error}`));
					const shown = await b.evaluate(`(async () => {
					const own = await navigator.serviceWorker.getRegistration(${JSON.stringify(WORKER_SCOPE)});
					for (let i = 0; i < 100; i++) {
						const all = await own.getNotifications();
						if (all.length > 0) return all.map(({ title, body, data }) => ({ title, body, path: data.path }));
						await new Promise((done) => setTimeout(done, 50));
					}
					return [];
				})()`);
					const { title, body, path } = device.notices().at(-1)!;
					assert.deepEqual(shown, [{ title, body, path }], `shown in the end; ${refused.join("; ")}`);
				};
				/** A press on the notice, in the worker itself; what it opens is kept, as a script's press may open nothing. */
				const pressNotice = async (): Promise<string | null> => {
					const { targetInfos } = (await b.callBrowser("Target.getTargets")) as {
						targetInfos: { targetId: string; type: string; url: string }[];
					};
					const worker = targetInfos.find(
						({ type, url }) => type === "service_worker" && url === origin + WORKER_PATH,
					);
					assert.ok(worker !== undefined, "the worker runs");
					const { sessionId } = (await b.callBrowser("Target.attachToTarget", {
						...{ targetId: worker.targetId, flatten: false },
					})) as { sessionId: string };
					const expression = `(async () => {
					Object.defineProperty(self.clients, "openWindow", { configurable: true, value: async (path) => {
						await (await caches.open("test-opened")).put("/opened", new Response(path));
					} });
					const [notification] = await self.registration.getNotifications();
					self.dispatchEvent(new NotificationEvent("notificationclick", { notification }));
				})()`;
					const message = JSON.stringify({
						id: 1,
						method: "Runtime.evaluate",
						params: { expression, awaitPromise: true },
					});
					await b.callBrowser("Target.sendMessageToTarget", { sessionId, message });
					return b.evaluate(`(async () => {
					for (let i = 0; i < 40; i++) {
						const kept = await (await caches.open("test-opened")).match("/opened");
						if (kept) return kept.text();
						await new Promise((done) => setTimeout(done, 50));
					}
					return null;
				})()`);
				};

				// No page of Pi's: a bare document of its origin, from which DevTools works.
				await b.open(`${origin}/_pi-roam/signed-in`);
				const asked = await ask("Release", "Shall I tag it?");
				await deliver();
				assert.equal(device.notices().at(-1)!.body, "Something waits for you.");
				const opened = await pressNotice();
				assert.equal(opened, device.notices().at(-1)!.path);
				await page.open(opened!);
				await b.wait('document.body.innerText.includes("Shall I tag it?")');
				assert.ok(new URL(await b.evaluate<string>("location.href")).pathname.endsWith(`/${asked}`));

				// With a page open the notice takes that one there.
				await page.open(settingsPath);
				await b.wait('document.querySelector("[data-notices-device]") !== null');
				await b.evaluate('caches.delete("test-opened")');
				const next = await ask("Cart", "Which cart first?");
				await deliver();
				await pressNotice();
				await b.wait(`location.pathname.endsWith("/${next}")`);
				await b.wait('document.body.innerText.includes("Which cart first?")');
				assert.equal(await b.evaluate('caches.has("test-opened")'), true, "read, and empty");
				assert.equal(
					await b.evaluate('caches.open("test-opened").then((all) => all.keys()).then((all) => all.length)'),
					0,
				);

				// More of the session on screen is no news to who is at it.
				await b.click("body");
				const input = { question: "And which one then?" };
				await agentAsks(server.host, next, Question, { input, why: "It has to know." }, context);
				await b.wait('document.body.innerText.includes("And which one then?")');
				const count = device.notices().length;
				await asServer(async (ctx) => (await ctx.get(NoticeWork, {})).step({ now: Date.now() + 60_000 }, ctx));
				assert.equal(device.notices().length, count);

				// Not to another site, whoever asks.
				await b.evaluate(`navigator.serviceWorker.dispatchEvent(new MessageEvent("message", {
				data: { type: ${JSON.stringify(OPEN_MESSAGE)}, path: "//example.com/x" } }))`);
				assert.equal(await b.evaluate("location.origin"), origin);

				await page.open(settingsPath);
				await b.wait('document.querySelector("[data-notices-remove]") !== null');
				await press("[data-notices-remove]");
				await b.wait('document.querySelector("[data-notices-ask] button") !== null');
				await b.evaluate(
					'[...document.querySelectorAll("[data-notices-ask] button")].find((one) => one.innerText === "Remove").click()',
				);
				await b.wait('document.querySelector("[data-notices-device]") === null');
				await b.wait('document.querySelector("[data-notices-on]") !== null');
				assert.equal(await b.evaluate('localStorage.getItem("test-push")'), null, "the browser's own ended too");

				await b.call("Page.addScriptToEvaluateOnNewDocument", {
					source:
						'Object.defineProperty(Notification, "permission", { configurable: true, get: () => "denied" });',
				});
				await page.open(settingsPath);
				await b.wait('document.querySelector("[data-notices-why=blocked]") !== null');
				await shot("blocked");
				if (size !== "390") return;
				// Safari on an iPhone outside the Home Screen: no push there.
				await b.call("Page.addScriptToEvaluateOnNewDocument", {
					source: `delete window.PushManager; Object.defineProperty(navigator, "userAgent", { get: () => "Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X) Safari/604.1" });`,
				});
				await page.open(settingsPath);
				await b.wait('document.querySelector("[data-notices-why=iphone]") !== null');
				await shot("iphone");
			} finally {
				await page.close(context);
			}
		},
	);

for (const [size, viewport] of [
	["1280", { ...DESKTOP, width: 1280 }],
	["380", { ...PHONE, width: 380 }],
] as const)
	it(
		`turns every question on and off with one press or touch each (${size})`,
		{ skip, timeout: 110_000 },
		async () => {
			const page = await openPage({ plugins: [ROOT, STAND_IN], as: owner, viewport }, context);
			const { server, browser: b } = page;
			try {
				const settings = await server.host.root(async (ctx) => {
					const pi = await (await ctx.get(Things, {})).pi({}, ctx);
					const { thing } = await ctx.get(OneThing, { kind: SettingsKind.name });
					return `/at/w/${pi}/t/${await until(thing, (id) => id !== "", within("the settings", ctx))}`;
				}, context);
				await page.open(settings);
				const all = '[...document.querySelectorAll("[data-notices] [role=switch]")]';
				await b.wait(`${all}.length === 2`);
				await b.evaluate(
					`${all}[0].setAttribute("data-every", ""), ${all}[0].scrollIntoView({ block: "center" }), 0`,
				);
				const isOn = 'document.querySelector("[data-every]").ariaChecked === "true"';
				const turned = (on: boolean) =>
					b.wait(
						`${isOn} === ${on} && !document.querySelector("[data-every]").matches(":disabled, [aria-disabled=true]")`,
					);
				await turned(false);
				await b.click("[data-every]");
				await turned(true);
				await page.open(settings);
				await b.wait(`${all}.length === 2`);
				await b.evaluate(
					`${all}[0].setAttribute("data-every", ""), ${all}[0].scrollIntoView({ block: "center" }), 0`,
				);
				await turned(true);
				await b.evaluate(
					`window.pressed = [], addEventListener("click", ({ target }) => pressed.push(target.closest("[data-every], label")?.textContent ?? "other"), true), 0`,
				);
				const { x, y, width, height } = await b.box("[data-every]");
				const at = { x: x + width / 2, y: y + height / 2 };
				const store = () =>
					server.host.root(
						async (ctx) =>
							(await (await ctx.get(NoticeStore, {})).everySince.of.page({ person: page.as.person }, 1, ctx))
								.items.length,
						context,
					);
				for (const clickCount of [1, 2])
					for (const type of ["mousePressed", "mouseReleased"])
						await b.call("Input.dispatchMouseEvent", { type, ...at, button: "left", clickCount });
				await sleep(700);
				// The second one falls on the same switch: it is off while the first is saved, or turns it back.
				const on = await b.evaluate<boolean>(isOn);
				assert.equal(await store(), on ? 1 : 0, "the page and the server agree");
				assert.ok(!(await b.evaluate<string[]>("pressed")).includes("other"), "nothing beside it was pressed");
				if (size === "380") {
					let now = on;
					for (const held of [50, 100, 200]) {
						await b.call("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [at] });
						await sleep(held);
						await b.call("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
						now = !now;
						await turned(now);
						assert.equal(await store(), now ? 1 : 0, `held ${held} ms`);
						await sleep(700);
					}
				}
				assert.ok(await b.evaluate("document.documentElement.scrollWidth <= innerWidth"));
				await b.screenshot(join(SHOTS, `notices-every-${size}.png`));
				assert.deepEqual(b.errors, []);
				// What the part says of its limits holds for the choice on and off, in both languages.
				const says = async (words: RegExp[]) => {
					const text = await b.text("[data-notices]");
					for (const word of words) assert.match(text, word);
				};
				await says([
					/is on, also when a question waits in any other session/,
					/at most \d+ in 24 hours, and as many again/,
				]);
				await b.call("Page.addScriptToEvaluateOnNewDocument", {
					source: 'Object.defineProperty(navigator, "languages", { get: () => ["vi"] });',
				});
				await page.open(settings);
				await b.wait(`${all}.length === 2`);
				await says([
					/đang bật, cả khi có câu hỏi đang chờ ở phiên khác/,
					/nhiều nhất \d+ thông báo trong 24 giờ, và thêm chừng ấy/,
				]);
				assert.ok(await b.evaluate("document.documentElement.scrollWidth <= innerWidth"));
				await b.evaluate('document.querySelector("[data-notices]").scrollIntoView(), 0');
				await b.screenshot(join(SHOTS, `notices-every-${size}-vi.png`));
			} finally {
				await page.close(context);
			}
		},
	);

/** The page's push manager and permission, kept over page loads as a browser keeps them. */
function signUp({ endpoint, p256dh, auth }: { endpoint: string; p256dh: string; auth: string }): string {
	return `(() => {
		if (!("PushManager" in window)) return;
		let own = null;
		const of = (key) => ({
			endpoint: ${JSON.stringify(endpoint)},
			options: { applicationServerKey: Uint8Array.from(JSON.parse(key)).buffer },
			toJSON() { return { endpoint: this.endpoint, keys: ${JSON.stringify({ p256dh, auth })} }; },
			async unsubscribe() { own = null; localStorage.removeItem("test-push"); return true; },
		});
		const kept = localStorage.getItem("test-push");
		if (kept !== null) own = of(kept);
		PushManager.prototype.getSubscription = async () => own;
		PushManager.prototype.subscribe = async ({ userVisibleOnly, applicationServerKey }) => {
			if (!userVisibleOnly || applicationServerKey.length !== 65) throw new Error("bad options");
			const key = JSON.stringify([...applicationServerKey]);
			localStorage.setItem("test-push", key);
			return (own = of(key));
		};
		Object.defineProperty(Notification, "permission", {
			configurable: true,
			get: () => localStorage.getItem("test-push-allowed") ?? "default",
		});
		Notification.requestPermission = async () => {
			window.asked = (window.asked ?? 0) + 1;
			localStorage.setItem("test-push-allowed", "granted");
			return "granted";
		};
	})();`;
}
