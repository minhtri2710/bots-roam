// A memory in a real browser on a real server: the line in the chat, and "Forget for good" pressed twice. Runs with
// PI_ROAM_BROWSER_TESTS=1 and CHROMIUM_BIN; screenshots go to PI_ROAM_SHOTS:
// node --import @earendil-works/pi-roam/v1/testing/register --test view/test/memory-browser.test.ts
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
import { SignIns } from "@earendil-works/pi-roam/v1/server/sign-in";
import { AgentConversation, AgentKind, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	callAnswer,
	DESKTOP,
	ids,
	openPage,
	owner,
	PHONE,
	person,
	TEST_MODEL_PROVIDER,
	testModelProvider,
	thingsStore,
} from "@earendil-works/pi-roam/v1/testing";
import { AboutMe } from "../../about/contract.ts";
import { BotKind, CoordinatorKind, type MemoryChange } from "../../contract.ts";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const SHOTS = process.env.PI_ROAM_SHOTS ?? "/tmp/pi-roam-shots/";
const skip =
	process.env.PI_ROAM_BROWSER_TESTS === "1" && process.env.CHROMIUM_BIN !== undefined
		? false
		: "needs PI_ROAM_BROWSER_TESTS=1 and CHROMIUM_BIN";
const SIZES = [
	["380", { ...PHONE, width: 380 }],
	["1280", { ...DESKTOP, width: 1280 }],
] as const;
const LINE = "[data-bot-remembered]";
const GO = "[data-things-confirm-go]";
const FORGET = { en: "Forget for good", vi: "Quên hẳn" } as const;
type Language = keyof typeof FORGET;
type Call = Ctx<PiRoamPrincipal>;

/** The script's calls and answers: a coordinator's session hears two messages, the bot's one. */
type Talk = readonly (readonly [ask: string, tool: string, text: string, answer: string])[];
const scriptOf = (talk: Talk) =>
	talk.flatMap(([, tool, text, answer]) => {
		const edit = { add: [{ section: "facts", text, confidence: "high" }] };
		return [callAnswer("codemode", { code: `return await tools.${tool}(${JSON.stringify(edit)})` }), answer];
	});

/** The owner by a made-up name: the machine's own would be in the pictures. */
async function mai(server: Parameters<typeof owner>[0]) {
	const own = await owner(server, context);
	await (await thingsStore(server.host as never, context)).renamePerson({ person: own.person, name: "Mai" }, context);
	return { ...own, name: "Mai" };
}

/** A project Shop with its bot and a session, and a coordinator Goat with one. */
async function world(boss: Talk = [], work: Talk = []) {
	const p = await openPage(
		{ plugins: [ROOT, TEST_MODEL_PROVIDER], as: mai, ownServer: "its owner has another name", viewport: SIZES[1][1] },
		context,
	);
	const asServer = <A>(act: (ctx: Call) => Promise<A>) => p.server.host.root(act, context);
	const client = await p.server.client(p.as, context);
	const asOwner = <A>(act: (ctx: Call) => Promise<A>) => client.root(act, context);
	const by = { kind: "person", person: p.as.person } as const;
	const folder = join(p.server.home, "shop");
	await mkdir(folder);
	const pi = await asServer(async (ctx) => (await ctx.get(Things, {})).pi({}, ctx));
	const model = async (name: string, talk: Talk) => ({
		...{ model: ids.model("faux-1"), thinking: "off" },
		provider: await testModelProvider(p.server, { workspace: pi, by: p.as, name, script: scriptOf(talk) }, context),
	});
	const [forBoss, forWork] = [await model("One", boss), await model("Two", work)];
	const made = await asServer(async (ctx) => {
		const things = await ctx.get(Things, {});
		const machine = await until((await ctx.get(OneThing, { kind: ThisDevice.name })).thing, (id) => id !== "", ctx);
		const input = { machine, folder: folder as FolderPath } as never;
		const project = (await makeWorkspace(things, Project, { workspace: pi, name: "Shop", input, by }, ctx)).workspace;
		const { list } = await ctx.get(ThingsList, { workspace: project, kind: BotKind.name, from: "" });
		const bot = idOf(BotKind, (await until(list, (now) => now.rows.length > 0, ctx)).rows[0]!)!;
		const sessionIn = async (workspace: WorkspaceId, name: string, model: object) => {
			const args = { workspace, name, input: { model } as never, by };
			return sessionOf((await makeWorkspace(things, SessionWorkspace, args, ctx)).workspace);
		};
		const goat = { workspace: pi, name: "Goat", input: {}, by };
		const { thing: coordinator } = await makeThing(things, CoordinatorKind, goat, ctx);
		const chat = await sessionIn(pi, "Goat's", forBoss);
		const held = await ctx.get(CoordinatorKind.contract, { workspace: pi, thing: coordinator });
		await withTicks(held, "edit")!.takeOn({ session: chat }, ctx);
		return { project, bot, coordinator, chat, job: await sessionIn(project, "Fix the cart", forWork) };
	});
	const { project, bot, coordinator, chat, job } = made;
	const paths = { boss: `/w/${pi}/${chat}`, work: `/w/${pi}/${project}/${job}` };
	const memories = {
		bot: async (ctx: Call) => withTicks(await ctx.get(BotKind.contract, { workspace: project, thing: bot }), "edit")!,
		coordinator: async (ctx: Call) =>
			withTicks(await ctx.get(CoordinatorKind.contract, { workspace: pi, thing: coordinator }), "edit")!,
		person: (ctx: Call) => ctx.get(AboutMe, {}),
	};
	const say = async (session: SessionId, text: string) =>
		asOwner(async (ctx) => {
			const workspace = session as unknown as WorkspaceId;
			const { list } = await ctx.get(ThingsList, { workspace, kind: AgentKind.name, from: "" });
			const [row] = (await until(list, ({ rows }) => rows.length > 0, ctx)).rows;
			const agent = await ctx.get(AgentKind.contract, { workspace, thing: idOf(AgentKind, row!)! });
			const conversation = (await until(agent.main, (key) => key !== null, ctx))! as never;
			const feed = withTicks(await ctx.get(AgentConversation, { session, conversation }), "send")!;
			await feed.submit({ parts: [text], whenBusy: "steer", requestId: crypto.randomUUID() } as never, ctx);
		});
	return { p, b: p.browser, pi, asServer, asOwner, chat, job, paths, memories, say };
}
type World = Awaited<ReturnType<typeof world>>;

/** The side view with all in it opened. */
async function openSide({ b }: World) {
	// Pi keeps the view open from the round before where it stands beside the chat: then it has no button.
	await b.wait("document.querySelector('[data-open-bot-side], [data-bot-side]') !== null");
	if (await b.evaluate<boolean>("document.querySelector('[data-bot-side]') === null"))
		await b.click("[data-open-bot-side]");
	await b.wait("document.querySelector('[data-bot-side]') !== null");
	const shut = "[data-bot-side] [aria-expanded=false]:not([aria-haspopup])";
	await b.wait(`document.querySelectorAll(${JSON.stringify(shut)}).length > 0`);
	for (let quiet = 0; quiet < 3; ) {
		const more = await b.evaluate<boolean>(
			`(() => { const e = document.querySelector(${JSON.stringify(shut)}); e?.click(); return e !== null; })()`,
		);
		quiet = more ? 0 : quiet + 1;
		await sleep(50);
	}
	await b.wait("document.querySelectorAll('[data-bot-changes] li').length > 0");
}

const LAST_DAY = "2099-12-31";
const DAY = "[role=dialog] input[type=date]";
/** Typed text doesn't reach a date field: its parts take keys one by one, in the machine's own order. */
const setDay = (b: World["b"], day: string) =>
	b.evaluate(
		`(() => { const field = document.querySelector("${DAY}"); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(field, "${day}"); field.dispatchEvent(new Event("input", { bubbles: true })); })()`,
	);
const dayOf = (b: World["b"]) => b.evaluate<string>(`document.querySelector("${DAY}").value`);

const TALKS = {
	en: {
		boss: [
			[
				"When do we send the invoices?",
				"beowulf__bots__coordinator__remember",
				"Invoices go out on Fridays.",
				"On Fridays. I'll keep to that.",
			],
			[
				"Please keep your answers short.",
				"beowulf__bots__coordinator__remember_person",
				"Likes short answers.",
				"Will do.",
			],
		],
		work: [
			["The prices are in cents, right?", "beowulf__bots__bot__remember", "Prices are in cents.", "Yes, in cents."],
		],
	},
	vi: {
		boss: [
			[
				"Khi nào mình gửi hóa đơn?",
				"beowulf__bots__coordinator__remember",
				"Hóa đơn gửi vào thứ Sáu.",
				"Vào thứ Sáu. Tôi sẽ làm đúng vậy.",
			],
			["Trả lời ngắn thôi nhé.", "beowulf__bots__coordinator__remember_person", "Thích câu trả lời ngắn.", "Vâng."],
		],
		work: [["Giá tính bằng xu phải không?", "beowulf__bots__bot__remember", "Giá tính bằng xu.", "Đúng, bằng xu."]],
	},
} as const satisfies Record<Language, { boss: Talk; work: Talk }>;
const WORDS = {
	en: { remembered: "Remembered: ", undo: "Undo", undone: "Undone" },
	vi: { remembered: "Đã ghi nhớ: ", undo: "Hoàn tác", undone: "Đã hoàn tác" },
} as const;

for (const language of ["en", "vi"] as const)
	it(`stands in the chat where the memory changed, with Undo (${language})`, { skip, timeout: 110_000 }, async () => {
		const talks = TALKS[language];
		const words = WORDS[language];
		const w = await world(talks.boss, talks.work);
		const { p, b, paths } = w;
		const shot = (name: string) => b.screenshot(join(SHOTS, `memory-${language}-${name}.png`));
		const lines = () =>
			b.evaluate<string[]>(
				`[...document.querySelectorAll("${LINE}")].map((e) => e.innerText.replaceAll("\\n", " "))`,
			);
		const fits = async () => assert.ok(await b.evaluate("document.documentElement.scrollWidth <= innerWidth"));
		/** From top to bottom: what was asked, the line, the answer. */
		const inPlace = async ([ask, , text, answer]: Talk[number]) => {
			const tops = await b.evaluate<number[]>(
				`(() => { const at = (text, within) => [...document.querySelectorAll(within)].filter((e) => e.checkVisibility() && e.textContent.includes(text)).at(-1)?.getBoundingClientRect().top ?? NaN; return [at(${JSON.stringify(ask)}, "p, span, div"), at(${JSON.stringify(text)}, "${LINE}"), at(${JSON.stringify(answer)}, "p, span, div")]; })()`,
			);
			assert.ok(tops[0]! < tops[1]! && tops[1]! < tops[2]!, `${ask}: ${tops}`);
		};
		const answered = (answer: string) => b.wait(`document.body.innerText.includes(${JSON.stringify(answer)})`);
		try {
			if (language === "vi")
				await b.call("Page.addScriptToEvaluateOnNewDocument", {
					source: 'Object.defineProperty(navigator, "languages", { get: () => ["vi"] });',
				});
			// Said while the page is open.
			for (const [talk, session, path] of [
				[talks.work, w.job, paths.work],
				[talks.boss, w.chat, paths.boss],
			] as const) {
				await p.open(path);
				await b.wait("document.querySelector('[data-composer-field]') !== null");
				for (const [index, one] of talk.entries()) {
					await w.say(session, one[0]);
					await answered(one[3]);
					await b.wait(`document.querySelectorAll("${LINE}").length === ${index + 1}`);
					await inPlace(one);
				}
			}
			for (const [size, viewport] of SIZES) {
				await b.size(viewport);
				for (const [name, talk] of [
					["bot", talks.work],
					["coordinator", talks.boss],
				] as const) {
					await p.open(name === "bot" ? paths.work : paths.boss);
					await b.wait(`document.querySelectorAll("${LINE}").length === ${talk.length}`);
					assert.deepEqual(
						await lines(),
						talk.map(([, , text]) => `${words.remembered}${text} ${words.undo}`),
					);
					for (const one of talk) await inPlace(one);
					await fits();
					await shot(`${name}-${size}`);
				}
			}

			// Somebody else who may read the chat: the coordinator's line without Undo, none about the owner.
			const kim = await person(p.server, { name: "Kim", in: [w.pi], role: "viewer" }, context);
			const tokenOf = (who: typeof kim) =>
				w.asServer(async (ctx) => {
					const how = { provider: "test", subject: who.person, label: "browser test", kind: "browser" } as const;
					return (await (await ctx.get(SignIns, {})).issue({ person: who.person, name: who.name, ...how }, ctx))
						.token;
				});
			const signIn = async (who: typeof kim) => {
				await p.open("/_pi-roam/signed-in");
				const token = JSON.stringify(await tokenOf(who));
				await b.evaluate(`(sessionStorage.clear(), localStorage.setItem("pi.sign-in", ${token}))`);
			};
			await signIn(kim);
			for (const [size, viewport] of SIZES) {
				await b.size(viewport);
				await p.open(paths.boss);
				await answered(talks.boss[1][3]);
				await b.wait(`document.querySelector("${LINE}") !== null`);
				await sleep(500);
				assert.deepEqual(await lines(), [`${words.remembered}${talks.boss[0][2]}`]);
				assert.ok(!(await b.evaluate<string>("document.body.innerText")).includes(talks.boss[1][2]));
				await shot(`other-person-${size}`);
			}
			await signIn(p.as as typeof kim);

			// Undo in the chat, and then the text is there to forget for good.
			for (const [path, count, whose] of [
				[paths.work, 1, ["bot"]],
				[paths.boss, 2, ["coordinator", "person"]],
			] as const) {
				await p.open(path);
				await b.wait(`document.querySelectorAll("${LINE}").length === ${count}`);
				for (let left = count; left > 0; left--) {
					await b.click(`${LINE} button:not([aria-expanded])`);
					await b.wait(`document.querySelectorAll('${LINE} button:not([aria-expanded])').length === ${left - 1}`);
					// Past a double click's time: the next press is one of its own.
					await sleep(700);
				}
				for (const line of await lines()) assert.ok(line.endsWith(words.undone), line);
				for (const one of whose)
					assert.deepEqual(await w.asOwner(async (ctx) => (await w.memories[one](ctx)).memory.value.entries), []);
			}
			for (const [size, viewport] of SIZES) {
				await b.size(viewport);
				await p.open(paths.boss);
				await b.wait(`document.querySelectorAll("${LINE}").length === 2`);
				await shot(`undone-${size}`);
				await openSide(w);
				const forget = `[...document.querySelectorAll("[data-bot-changes] button")].filter((e) => e.textContent === ${JSON.stringify(FORGET[language])})`;
				await b.wait(`${forget}.length === 2`);
				await b.evaluate(
					`(${forget}[0].setAttribute("data-press", ""), ${forget}[0].scrollIntoView({ block: "center" }))`,
				);
				await fits();
				await shot(`forget-${size}`);
				const entry = await b.evaluate<string>("navigation.currentEntry.key");
				await b.click("[data-press]");
				await b.settled(GO);
				await fits();
				await shot(`forget-question-${size}`);
				if (size === "1280") continue;
				// Closed before the page gets another size and the next one opens: an open question has an entry of its own in
				// the history, and Pi may still be going back from it then.
				await b.escape();
				await b.wait(
					`document.querySelector("${GO}") === null && navigation.currentEntry.key === ${JSON.stringify(entry)}`,
				);
			}
			await b.click(GO);
			await b.wait(`document.querySelector("${GO}") === null`);
			await sleep(300);
			await shot("forgotten-1280");
			// Pi and most of Bots speak English alone, and report each word they lack.
			const errors = b.errors.filter((error) => language === "en" || !error.includes("kind: messages"));
			assert.deepEqual(errors, []);
		} finally {
			await p.close(context);
		}
	});

for (const whose of ["coordinator", "person"] as const)
	it(
		`never takes the second press of a double click for an answer (${whose})`,
		{ skip, timeout: 110_000 },
		async () => {
			const w = await world();
			const { p, b } = w;
			const changesOf = () =>
				w.asOwner(
					async (ctx) => (await w.memories[whose](ctx)).memoryChanges({}, ctx) as Promise<readonly MemoryChange[]>,
				);
			const press = async (x: number, y: number, isTouch: boolean, count: number) => {
				if (isTouch) {
					await b.call("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });
					await b.call("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
					return;
				}
				for (const type of ["mouseMoved", "mousePressed", "mouseReleased"])
					await b.call("Input.dispatchMouseEvent", { type, x, y, button: "left", buttons: 1, clickCount: count });
			};
			/** Where every click fell, and which of them got past the guard. */
			const clicks = () =>
				b.evaluate<{ fell: string[]; passed: string[] }>("({ fell: window.fell, passed: window.passed })");
			const forgetClicks = () => b.evaluate("(window.fell.length = 0, window.passed.length = 0)");
			/** Puts the marked button's middle at a point of the window. */
			const put = async (mark: string, x: number, y: number) => {
				for (const _ of [1, 2])
					await b.evaluate(
						`(() => { const e = document.querySelector("[${mark}]"); e.style.position = "fixed"; e.style.zIndex = "1"; e.style.margin = "0"; const r = e.getBoundingClientRect(); e.style.left = (parseFloat(e.style.left || "0") + (e.style.left ? ${x} - r.left - r.width / 2 : 0)) + "px"; e.style.top = (parseFloat(e.style.top || "0") + (e.style.top ? ${y} - r.top - r.height / 2 : 0)) + "px"; })()`,
					);
			};
			try {
				await b.call("Page.addScriptToEvaluateOnNewDocument", {
					source: `window.fell = []; window.passed = []; { const nameOf = (e) => { const on = e.target.closest?.("button"); return on?.matches("${GO}") ? "GO" : (on?.textContent ?? "none"); }; addEventListener("click", (e) => window.fell.push(nameOf(e)), true); document.addEventListener("click", (e) => window.passed.push(nameOf(e)), true); }`,
				});
				let round = 0;
				for (const [width, isTouch] of [
					[380, true],
					[380, false],
					[1280, true],
					[1280, false],
				] as const)
					for (const [wait, below] of [
						[40, "Undo"],
						[300, "Undo"],
						[300, FORGET.en],
					] as const) {
						const at = `${whose}, ${width}, ${isTouch ? "touch" : "mouse"}, ${wait} ms, ${below}`;
						const word = `Secret number ${++round}.`;
						const other = `Other number ${round}.`;
						await w.asOwner(async (ctx) => {
							const one = await w.memories[whose](ctx);
							for (const text of [other, word]) {
								const { memory } = await one.changeMemory(
									{ add: [{ section: "facts", text, confidence: "high" }] },
									ctx,
								);
								await one.changeMemory({ remove: memory.entries.map(({ id, rev }) => ({ id, rev })) }, ctx);
							}
						});
						const before = await changesOf();
						await b.size({ ...(isTouch ? PHONE : DESKTOP), width });
						await p.open(w.paths.boss);
						await openSide(w);
						const mark = (name: string, text: string, li: string) =>
							`[...document.querySelectorAll("[data-bot-changes] li")].find((e) => ${li}).querySelectorAll("button").forEach((e) => e.textContent === ${JSON.stringify(text)} && e.setAttribute("${name}", ""))`;
						await b.evaluate(mark("data-a", FORGET.en, `e.textContent.includes(${JSON.stringify(word)})`));
						await b.evaluate(mark("data-u", below, `e.textContent.includes(${JSON.stringify(other)})`));
						// Where the question's own button comes to lie.
						await b.click("[data-a]");
						await b.settled(GO);
						const box = await b.box(GO);
						const [x, y] = [Math.round(box.x + box.width / 2), Math.round(box.y + box.height / 2)];
						await b.escape();
						await b.wait(`document.querySelector("${GO}") === null`);
						await put("data-a", x, y);
						await sleep(700);
						await forgetClicks();
						await press(x, y, isTouch, 1);
						await sleep(wait);
						await press(x, y, isTouch, 2);
						await sleep(400);
						const first = await clicks();
						assert.equal(first.passed.filter((one) => one === "GO").length, 0, at);
						assert.equal(first.passed[0], FORGET.en, at);
						assert.deepEqual(await changesOf(), before, `${at}: nothing changed`);
						console.log(at, "question:", first.fell.join(" > "));
						if (wait === 300)
							assert.deepEqual(first.fell, [FORGET.en, "GO"], `${at}: it did fall on the question`);

						// Then the question's own button by double click, with another entry's button below it.
						if (await b.evaluate<boolean>(`document.querySelector("${GO}") === null`)) {
							await sleep(700);
							await press(x, y, isTouch, 1);
						}
						await b.settled(GO);
						await b.evaluate("document.querySelector('[data-a]').style.cssText = ''");
						await put("data-u", x, y);
						await sleep(700);
						await forgetClicks();
						await press(x, y, isTouch, 1);
						// The slow one comes as soon as the question is gone and the other button lies there.
						const since = Date.now();
						if (wait === 40) await sleep(wait);
						else await b.wait(`document.elementFromPoint(${x}, ${y})?.closest("[data-u]") != null`);
						const took = Date.now() - since;
						await press(x, y, isTouch, 2);
						await b.wait(`document.querySelector("${GO}") === null`);
						await sleep(400);
						const second = await clicks();
						console.log(at, "answer:", second.fell.join(" > "), took);
						if (wait === 300)
							assert.deepEqual(second.fell, ["GO", below], `${at}: it did fall on the other's button`);
						assert.deepEqual(
							second.passed.filter((one) => one !== "none"),
							["GO"],
							at,
						);
						const after = await changesOf();
						assert.ok(!JSON.stringify(after).includes(word), `${at}: forgotten`);
						assert.ok(JSON.stringify(after).includes(other), `${at}: the other's text is still there`);
						assert.ok(await b.evaluate(`document.querySelector("${GO}") === null`), `${at}: nothing is asked`);
						assert.deepEqual(
							after.map(({ id, undone }) => [id, undone]),
							before.map(({ id, undone }) => [id, undone]),
							`${at}: nothing undone`,
						);
					}
				assert.deepEqual(b.errors, []);
			} finally {
				await p.close(context);
			}
		},
	);

/** From above 48rem to below it or back, Pi draws the session anew: the form goes with the view it is in. */
for (const [what, from, to] of [
	["a phone is turned", { ...PHONE, width: 390, height: 844 }, { ...PHONE, width: 844, height: 390 }],
	["a window gets narrow", { ...DESKTOP, width: 1280 }, { ...DESKTOP, width: 700 }],
] as const)
	it(`keeps what is being written in a memory when ${what}`, { skip, timeout: 110_000 }, async () => {
		const w = await world();
		const { p, b } = w;
		const TEXT = "[role=dialog] textarea";
		const memory = async () => {
			const read = async (ctx: Call) => (await w.memories.coordinator(ctx)).changeMemory({}, ctx);
			return (await w.asOwner(read)).memory.entries.map(({ text }) => text);
		};
		const press = async (within: string, name: string) => {
			const found = `[...document.querySelectorAll(${JSON.stringify(`${within} button`)})].find((e) => e.textContent === "${name}" || e.ariaLabel === "${name}")`;
			await b.wait(`${found} !== undefined`);
			await b.evaluate(`${found}.click()`);
		};
		const form = async (name: string) => {
			await press("[data-bot-side]", name);
			await b.settled(TEXT);
			return b.evaluate<string>(`document.querySelector("${TEXT}").value`);
		};
		const gone = () => b.wait(`document.querySelector("${TEXT}") === null`);
		const turn = async (size: typeof from | typeof to) => {
			await b.size(size);
			await gone();
			await openSide(w);
		};
		try {
			await w.asOwner(async (ctx) =>
				(await w.memories.coordinator(ctx)).changeMemory(
					{ add: [{ section: "facts", text: "Tea is green.", confidence: "high" }] },
					ctx,
				),
			);
			await b.size(from);
			await p.open(w.paths.boss);
			await openSide(w);

			assert.equal(await form("Add an entry"), "");
			await b.type(TEXT, "Ship on Monday.");
			await turn(to);
			assert.equal(await form("Add an entry"), "Ship on Monday.", "an entry being added");
			await press("[role=dialog]", "Cancel");
			await gone();
			assert.equal(await form("Add an entry"), "", "a cancelled one");
			await b.escape();
			await gone();

			assert.equal(await form("Edit entry"), "Tea is green.");
			await b.type(TEXT, "Really. ");
			const written = await b.evaluate<string>(`document.querySelector("${TEXT}").value`);
			assert.notEqual(written, "Tea is green.");
			await turn(from);
			assert.equal(await form("Add an entry"), "", "another form");
			await b.escape();
			await gone();
			assert.equal(await form("Edit entry"), written, "an entry being changed");
			assert.deepEqual(await memory(), ["Tea is green."], "nothing is saved by itself");
			await press("[role=dialog]", "Save");
			await gone();
			assert.deepEqual(await memory(), [written.trim()]);
			assert.equal(await form("Edit entry"), written.trim(), "a saved one");

			await b.type(TEXT, "Mine. ");
			const mine = await b.evaluate<string>(`document.querySelector("${TEXT}").value`);
			await turn(to);
			await w.asOwner(async (ctx) => {
				const one = await w.memories.coordinator(ctx);
				const { id, rev } = (await one.changeMemory({}, ctx)).memory.entries[0]!;
				await one.changeMemory({ update: [{ id, rev, text: "Tea is black." }] }, ctx);
			});
			await b.wait("document.querySelector('[data-bot-side]').textContent.includes('Tea is black.')");
			assert.equal(await form("Edit entry"), mine);
			await press("[role=dialog]", "Save");
			await b.wait("document.querySelector('[role=dialog] [role=alert]') !== null");
			assert.deepEqual(await memory(), ["Tea is black."], "another's change is not overwritten");
			await b.escape();
			await gone();
			assert.equal(await form("Edit entry"), "Tea is black.");
			await b.escape();
			await gone();
			assert.deepEqual(b.errors, []);
		} finally {
			await p.close(context);
		}
	});

it(
	"keeps what is written in a memory when the session is left, also by a Save refused after that",
	{ skip, timeout: 110_000 },
	async () => {
		const w = await world();
		const { p, b } = w;
		const TEXT = "[role=dialog] textarea";
		const ADD = "[...document.querySelectorAll('[data-bot-side] [data-memory-add]')][0]";
		const SECRET = "The wifi password is Kestrel77x";
		/** As a link does, without loading the page again. */
		const go = async (path: string) => {
			await b.evaluate(
				`(() => { const a = document.createElement("a"); a.href = ${JSON.stringify(path)}; document.body.append(a); a.click(); a.remove(); })()`,
			);
			await b.wait(`location.pathname.startsWith(${JSON.stringify(path)})`);
			await b.wait(`document.querySelector("${TEXT}") === null`);
		};
		const leaveAndReturn = async (meanwhile = async () => {}) => {
			await go(w.paths.work);
			await sleep(500);
			await meanwhile();
			await go(w.paths.boss);
			await openSide(w);
		};
		const open = async () => {
			await b.wait(`${ADD}?.disabled === false`);
			await b.evaluate(`${ADD}.click()`);
			await b.settled(TEXT);
			return b.evaluate<string>(`document.querySelector("${TEXT}").value`);
		};
		try {
			await b.call("Page.addScriptToEvaluateOnNewDocument", {
				source: `window.hold = false; window.held = []; { const send = WebSocket.prototype.send; WebSocket.prototype.send = function (data) {
				const text = typeof data === "string" ? data : new TextDecoder().decode(data);
				if (!window.hold || !/"add":\\[/.test(text)) return send.call(this, data);
				window.hold = false;
				window.held.push(() => send.call(this, data));
			}; }`,
			});
			await w.asOwner(async (ctx) =>
				(await w.memories.coordinator(ctx)).changeMemory(
					{ add: [{ section: "facts", text: "Tea is green.", confidence: "high" }] },
					ctx,
				),
			);
			await p.open(w.paths.boss);
			await b.evaluate("window.stays = true");
			await openSide(w);
			assert.equal(await open(), "");
			await b.type(TEXT, "Ship on Monday.");
			await leaveAndReturn();
			assert.equal(await open(), "Ship on Monday.");
			await b.escape();
			await b.wait(`document.querySelector("${TEXT}") === null`);
			assert.equal(await open(), "", "a cancelled one");

			const RENT = "The rent is 900.";
			await b.type(TEXT, RENT);
			await setDay(b, LAST_DAY);
			await leaveAndReturn();
			assert.equal(await open(), RENT);
			assert.equal(await dayOf(b), LAST_DAY, "the last day stays with the text");
			await b.evaluate("window.hold = true");
			await b.evaluate(
				`(() => { const save = document.querySelector("[role=dialog] button[type=submit]"); save.click(); setTimeout(() => save.click(), 100); })()`,
			);
			await b.wait("window.held.length === 1");
			await sleep(300);
			await leaveAndReturn(async () => {
				await b.evaluate("window.held.pop()()");
				await sleep(1_000);
			});
			assert.equal(await open(), "", "a saved one");
			const { entries } = (await w.asOwner(async (ctx) => (await w.memories.coordinator(ctx)).changeMemory({}, ctx)))
				.memory;
			assert.deepEqual(
				entries.map(({ text, until }) => [text, until]),
				[
					["Tea is green.", undefined],
					[RENT, LAST_DAY],
				],
			);

			await b.type(TEXT, SECRET);
			await b.evaluate("window.hold = true");
			await b.click("[role=dialog] button[type=submit]");
			await b.wait("window.held.length === 1");
			await leaveAndReturn(async () => {
				await b.evaluate("window.held[0]()");
				await sleep(1_000);
			});
			await b.wait("document.querySelector('[data-bot-side]').innerText.includes(\"wasn't saved\")");
			assert.equal(await open(), SECRET);
			assert.equal(await b.evaluate("window.stays"), true, "the page was never loaded again");
		} finally {
			await p.close(context);
		}
	},
);

/**
 * A Save that is still out, or never answered, while the form that began it is gone: `hold` keeps the page's next Save from the
 * server, `deaf` lets the server have it and the page not hear of it; then the connection is closed.
 */
for (const [what, act] of [
	["is off while it is saved, then opens empty", "slow"],
	["has the text back when the Save is refused", "refused"],
	["has the text back when the connection is cut", "cut"],
	["stores a text once that is saved again after a cut", "again"],
	["stores a text with its last day once that is saved again after a cut", "dated"],
	["keeps new words that are saved after a cut", "changed"],
	["stores a text again that was removed after a cut", "removed"],
] as const)
	it(`a memory's form ${what}`, { skip, timeout: 60_000 }, async () => {
		const w = await world();
		const { p, b } = w;
		const TEXT = "[role=dialog] textarea";
		const WORDS = act === "refused" ? "The wifi password is Kestrel77x" : "Ship on Monday.";
		const ADD = "[...document.querySelectorAll('[data-bot-side] [data-memory-add]')][0]";
		const change = (edit: object) =>
			w.asOwner(async (ctx) => (await w.memories.coordinator(ctx)).changeMemory(edit as never, ctx));
		const entries = async () => (await change({})).memory.entries;
		const texts = async () => (await entries()).map(({ text }) => text);
		const gone = () => b.wait(`document.querySelector("${TEXT}") === null`);
		const says = async (words: string) => {
			const isSaid = `document.querySelector("[data-bot-side]")?.innerText.includes(${JSON.stringify(words)}) === true`;
			for (let left = 100; left > 0 && !(await b.evaluate(isSaid)); left--) await sleep(50);
			assert.ok(await b.evaluate(isSaid), `it says: ${words}`);
		};
		const open = async () => {
			await b.wait(`${ADD}?.disabled === false`);
			await b.evaluate(`${ADD}.click()`);
			await b.settled(TEXT);
			return b.evaluate<string>(`document.querySelector("${TEXT}").value`);
		};
		const save = () => b.click("[role=dialog] button[type=submit]");
		try {
			await b.call("Page.addScriptToEvaluateOnNewDocument", {
				source: `window.mode = ""; window.held = []; { const send = WebSocket.prototype.send; WebSocket.prototype.send = function (data) {
					const text = typeof data === "string" ? data : new TextDecoder().decode(data);
					if (window.mode === "" || !/"(add|update)":\\[/.test(text)) return send.call(this, data);
					this.deaf = window.mode === "deaf"; window.mode = "";
					if (this.deaf) send.call(this, data);
					window.held.push({ socket: this, go: () => send.call(this, data) });
				}; const listen = WebSocket.prototype.addEventListener; WebSocket.prototype.addEventListener = function (type, hear, ...of) { return listen.call(this, type, type === "message" ? (e) => { if (!this.deaf) hear.call(this, e); } : hear, ...of); }; }`,
			});
			await change({ add: [{ section: "facts", text: "Tea is green.", confidence: "high" }] });
			await b.size({ ...PHONE, width: 390, height: 844 });
			await p.open(w.paths.boss);
			await openSide(w);
			assert.equal(await open(), "");
			await b.type(TEXT, WORDS);
			if (act === "dated") await setDay(b, LAST_DAY);
			const isDeaf = act === "again" || act === "dated" || act === "changed" || act === "removed";
			await b.evaluate(`window.mode = "${isDeaf ? "deaf" : "hold"}"`);
			await save();
			await b.wait("window.held.length === 1");
			await b.size({ ...PHONE, width: 844, height: 390 });
			await gone();
			if (isDeaf) {
				for (let left = 100; !(await texts()).includes(WORDS); left--) {
					assert.ok(left > 0, "the server has it");
					await sleep(50);
				}
				await b.evaluate("window.held[0].socket.close()");
				await openSide(w);
			} else {
				await openSide(w);
				const isOff = () => b.evaluate<boolean>(`${ADD}?.disabled === true`);
				for (let left = 40; left > 0 && !(await isOff()); left--) await sleep(50);
				assert.ok(await isOff(), "the button is off");
				assert.match(await b.evaluate<string>(`${ADD}.textContent`), /Saving/);
				const other = "document.querySelector('[data-bot-side] [aria-label=\"Edit entry\"]').disabled === false";
				assert.ok(await b.evaluate(other), "another entry stays free");
				await b.evaluate(`window.held[0].${act === "cut" ? "socket.close" : "go"}()`);
			}
			if (act === "slow") {
				assert.equal(await open(), "");
				assert.deepEqual(await texts(), ["Tea is green.", WORDS]);
				assert.deepEqual(b.errors, []);
				return;
			}
			await says(act === "refused" ? "wasn't saved" : "may not have been saved");
			if (act === "removed") {
				const { id, rev } = (await entries()).find(({ text }) => text === WORDS)!;
				await change({ remove: [{ id, rev }] });
			}
			assert.equal(await open(), WORDS);
			if (act === "refused") {
				assert.deepEqual(await texts(), ["Tea is green."]);
				return;
			}
			if (act === "dated") assert.equal(await dayOf(b), LAST_DAY);
			if (act === "changed") await b.type(TEXT, " Early.");
			const written = await b.evaluate<string>(`document.querySelector("${TEXT}").value`);
			await save();
			await gone();
			assert.deepEqual(
				await texts(),
				act === "changed" ? ["Tea is green.", WORDS, written.trim()] : ["Tea is green.", WORDS],
			);
			if (act === "dated") assert.equal((await entries()).find(({ text }) => text === WORDS)?.until, LAST_DAY);
			assert.equal(await open(), "");
		} finally {
			await p.close(context);
		}
	});
