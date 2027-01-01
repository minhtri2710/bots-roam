// The bots in the coding app's own rail, in a real browser on a real server. Runs with PI_ROAM_BROWSER_TESTS=1 and
// CHROMIUM_BIN; screenshots go to PI_ROAM_SHOTS. With the server register, as the page test kit takes the place of the
// WebSocket events it needs:
// node --import @earendil-works/pi-roam/v1/testing/register --test rail/test/browser.test.ts
import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	type EpochMs,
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
import {
	agentAsks,
	DESKTOP,
	openPage,
	owner,
	type PagePerson,
	PHONE,
	person,
	type TestServer,
} from "@earendil-works/pi-roam/v1/testing";
import { BotKind, CoordinatorKind, type Look } from "../../contract.ts";
import { JobStore, type Step } from "../../jobs/store.ts";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const SHOTS = process.env.PI_ROAM_SHOTS ?? "/tmp/pi-roam-shots/";
const skip =
	process.env.PI_ROAM_BROWSER_TESTS === "1" && process.env.CHROMIUM_BIN !== undefined
		? false
		: "needs PI_ROAM_BROWSER_TESTS=1 and CHROMIUM_BIN";
const VIEWPORTS = [
	["1280", { ...DESKTOP, width: 1280 }],
	["390", { ...PHONE, width: 390 }],
] as const;
/** The rail's section "beowulf.bots.rail": without quotes, to stand in any script. */
const GROUP = "[data-coding-section$=rail]";
const LONG = "Trợ lý chăm sóc khách hàng và theo dõi đơn hàng toàn quốc";
const MINUTE = 60_000;
const look = (color: string, shape: Look["shape"], expression: Look["expression"]): Look => ({
	...{ color, shape, expression },
	motion: "calm",
});
/** Name of the project, of its bot, its role and its look. */
const PROJECTS = [
	["Shop", "Mara", "Keeper of the shop", look("#e44f67", "cloud", "happy")],
	["Đơn hàng", LONG, "Theo dõi mọi đơn hàng, báo ngay khi có đơn bị trễ", look("#168b75", "hexagon", "curious")],
	["Website", "Ivo", "Looks after the website", look("#2f6dcc", "squircle", "focused")],
	["Blog", "Bea", "", look("#f0b429", "droplet", "excited")],
	["Mobile", "Moss", "Builds the phone app", look("#3ecf8e", "blob", "sleepy")],
	["Data", "Dot", "Counts things", look("#8b5cf6", "round", "neutral")],
	["Tools", "Tess", "Sharpens the tools", look("#cb7428", "triangle", "proud")],
	["Zoo", "Zed", "Feeds the animals", look("#e152b0", "capsule", "shy")],
	["Docs", "Docs", "Writes the guides", look("#4b9fd5", "round", "happy")],
] as const;

type Call = Ctx<PiRoamPrincipal>;

/** What the owner has: two coordinators and the bots of `PROJECTS`; `empty`: a session alone. */
async function fill(server: TestServer, person: PagePerson["person"], empty: boolean) {
	const by = { kind: "person", person } as const;
	const made = await server.host.root(async (ctx: Call) => {
		const things = await ctx.get(Things, {});
		const pi = await things.pi({}, ctx);
		const session = async (workspace: WorkspaceId, name: string) =>
			sessionOf((await makeWorkspace(things, SessionWorkspace, { workspace, name, input: {}, by }, ctx)).workspace);
		if (empty) return { pi, notes: await session(pi, "Notes") };
		const machine = await until((await ctx.get(OneThing, { kind: ThisDevice.name })).thing, (id) => id !== "", ctx);
		const projects = new Map<string, { project: WorkspaceId; bot: never }>();
		for (const [name, botName, role, itsLook] of PROJECTS) {
			const folder = join(server.home, name);
			await mkdir(folder);
			const of = { machine, folder: folder as FolderPath } as never;
			const { workspace } = await makeWorkspace(things, Project, { workspace: pi, name, input: of, by }, ctx);
			const bots = await ctx.get(ThingsList, { workspace, kind: BotKind.name, from: "" });
			const bot = idOf(BotKind, (await until(bots.list, (now) => now.rows.length > 0, ctx)).rows[0]!)!;
			const held = withTicks(await ctx.get(BotKind.contract, { workspace, thing: bot }), "edit")!;
			await held.editProfile({ rev: 0, name: botName, role, look: itsLook }, ctx);
			if (name === "Tools") await held.pause({ paused: true }, ctx);
			projects.set(name, { project: workspace, bot: bot as never });
		}
		const coordinator = async (name: string, role: string, itsLook: Look) => {
			const { thing } = await makeThing(things, CoordinatorKind, { workspace: pi, name, input: {}, by }, ctx);
			const held = withTicks(await ctx.get(CoordinatorKind.contract, { workspace: pi, thing }), "edit")!;
			await held.editProfile({ rev: 0, role, look: itsLook }, ctx);
			const own = await session(pi, `${name}'s`);
			await held.takeOn({ session: own }, ctx);
			return { thing, session: own };
		};
		const goat = await coordinator("Goat", "Looks after every project", look("#6d5efc", "round", "happy"));
		await coordinator("Điều phối viên khu vực miền Trung và Tây Nguyên", "", look("#2fbfa0", "cloud", "surprised"));
		const notes = await session(pi, "Notes");
		const store = await ctx.get(JobStore, {});
		const add = async (name: string, title: string, to: Step) => {
			const at = projects.get(name)!;
			const job = {
				...{ ...at, coordinator: goat.thing, coordinatorName: "Goat", projectName: name },
				...{ asker: goat.session, title, goal: "Make it right.", doneWhen: "The tests pass." },
			};
			const { id } = await store.ask({ job, state: "opening" }, ctx);
			await store.step({ id, from: ["opening"], to }, ctx);
		};
		const total = await session(projects.get("Shop")!.project, "Fix the total");
		const late = await session(projects.get("Đơn hàng")!.project, "Sửa báo cáo");
		const openedAt = (Date.now() - 12 * MINUTE) as EpochMs;
		await add("Shop", "Fix the total", { state: "running", session: total, openedAt });
		await add("Đơn hàng", "Sửa báo cáo đơn hàng trễ của tháng mười hai", {
			state: "running",
			session: late,
			openedAt,
		});
		await add("Data", "Count the orders", { state: "failed", why: "run-failed", detail: "No model." });
		await session(projects.get("Data")!.project, "Another matter");
		await add("Blog", "Write the launch post", {
			state: "closed",
			closed: { outcome: "accepted", by: { kind: "plugin" }, note: "" },
		});
		const cart = await session(projects.get("Website")!.project, "Fix the cart");
		return { pi, notes, goat, projects, total, cart };
	}, context);
	if ("cart" in made && made.cart !== undefined) {
		const input = { question: "Which cart should I fix first?" };
		await agentAsks(server.host, made.cart, Question, { input, why: "It has to know." }, context);
	}
	return made;
}

/** A page as the owner, or as Gia, who is Viewer of the project Shop and in nothing else. */
async function world(as: "owner" | "Gia" = "owner", empty = false) {
	let made: Awaited<ReturnType<typeof fill>> | undefined;
	const signIn = async (server: TestServer) => {
		const own = await owner(server, context);
		made = await fill(server, own.person, empty);
		if (as === "owner") return own;
		return await person(server, { name: "Gia", in: [made.projects!.get("Shop")!.project], role: "viewer" }, context);
	};
	const p = await openPage(
		{ plugins: [ROOT], as: signIn, viewport: VIEWPORTS[0][1], ownServer: "it has many bots" },
		context,
	);
	const { pi, ...rest } = made!;
	const path = (session: SessionId, project?: WorkspaceId) =>
		`/w/${[pi, project, session].filter((one) => one !== undefined).join("/")}`;
	return { p, b: p.browser, ...rest, path };
}

const names = `[...document.querySelectorAll("${GROUP} [data-rail-bot]")].map((e) => e.dataset.railBot)`;
const lineOf = (name: string) =>
	`document.querySelector(${JSON.stringify(`${GROUP} [data-rail-bot="${name}"] [data-rail-line]`)})?.textContent`;
/** The project's own row in the tree. */
const treeSays = (project: string) =>
	`[...document.querySelectorAll("[data-coding-places] [data-coding-item]")].find((e) => e.querySelector("[data-coding-row-name]")?.textContent === ${JSON.stringify(project)})?.querySelector("[data-rail-says]")?.textContent`;
const unfold = async ({ b }: Pick<Awaited<ReturnType<typeof world>>, "b">) => {
	await b.click(`${GROUP} [data-rail-fold] button`);
	await b.wait(`${names}.length === ${PROJECTS.length + 2}`);
};

it("shows the bots in the rail and in the phone's drawer, light and dark", { skip, timeout: 170_000 }, async () => {
	const { p, b, notes, goat, total, cart, path } = await world();
	const shot = (name: string) => b.screenshot(join(SHOTS, `rail-${name}.png`));
	const open = async (size: string) => {
		if (size !== "390") return;
		await b.click("[data-coding-rail-open]");
		await b.wait("document.querySelector('[data-coding-drawer]') !== null");
		// It slides in.
		await b.wait(`document.querySelector("${GROUP}").getBoundingClientRect().left >= 0`);
		await b.wait(
			"document.getAnimations().every((one) => !(one instanceof CSSTransition) || one.playState !== 'running')",
		);
	};
	try {
		for (const [size, viewport] of VIEWPORTS)
			for (const scheme of ["light", "dark"] as const) {
				await b.size(viewport);
				await b.colorScheme(scheme);
				await p.open(path(notes));
				await b.wait("document.body.textContent.includes('Start of conversation')");
				await open(size);
				await b.wait(`${lineOf("Ivo")} === "Needs you: Fix the cart"`);
				await b.wait(`${lineOf("Goat")} === "2 jobs at work"`);
				await b.wait(`${treeSays("Shop")} === "Working" && ${treeSays("Website")} === "Needs you"`);
				await b.wait(`${treeSays("Tools")} === "Paused"`);
				await b.wait(`${names}.slice(2).sort().join() === "Dot,Ivo"`);
				await shot(`${size}-${scheme}`);
				await unfold({ b });
				await b.wait(`${lineOf("Mara")} === "Working on Fix the total"`);
				await b.wait(`${lineOf("Bea")} === "Last done: Write the launch post"`);
				assert.equal(
					await b.evaluate(
						`(() => { const at = (s) => document.querySelector(s).getBoundingClientRect(); return at("${GROUP}").bottom <= at('[data-coding-section="pi.coding.places"]').top; })()`,
					),
					true,
					"above the places, over nothing",
				);
				const wide = await b.evaluate<string[]>(
					`[...document.querySelectorAll("${GROUP}, ${GROUP} *")].filter((e) => !(e instanceof SVGElement) && getComputedStyle(e).overflowX !== "hidden" && e.clientWidth > 0 && e.scrollWidth > e.clientWidth + 1).map((e) => e.outerHTML.slice(0, 140))`,
				);
				assert.deepEqual(wide, [], "nothing in it is wider than the rail");
				const over = await b.evaluate<string[]>(
					`(() => { const g = document.querySelector("${GROUP}").getBoundingClientRect(); return [...document.querySelectorAll("${GROUP} *")].filter((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && (r.right > g.right + 1 || r.left < g.left - 1); }).map((e) => e.outerHTML.slice(0, 140)); })()`,
				);
				assert.deepEqual(over, [], "nor beside it");
				const width = await b.evaluate<number>(
					`document.querySelector('${GROUP} [data-rail-bot="Mara"] [data-rail-line]').clientWidth`,
				);
				assert.ok(width > 100, `the job's title is seen: ${width}`);
				await b.wait(`${lineOf("Tess")} === "Paused"`);
				await shot(`${size}-${scheme}-all`);

				for (const [name, session] of [
					["Goat", goat!.session],
					["Mara", total!],
					["Ivo", cart!],
				] as const) {
					await b.click(`${GROUP} [data-rail-bot="${name}"] [data-rail-chat]`);
					await b.wait(`location.pathname.includes("${session}")`);
					await b.wait(`document.querySelector('${GROUP} [data-rail-bot="${name}"] [data-current]') !== null`);
					assert.equal(await b.evaluate(`document.querySelectorAll('${GROUP} [aria-current]').length`), 0);
					if (size !== "390") continue;
					await b.wait("document.querySelector('[data-coding-drawer]') === null");
					if (name !== "Ivo") await open(size);
				}
				if (size === "390")
					await b.wait(`!(document.querySelector("${GROUP}")?.getBoundingClientRect().right > 0)`);
				await shot(`${size}-${scheme}-chat`);
			}
		assert.deepEqual(b.errors, []);
	} finally {
		await p.close(context);
	}
});

it("arranges the bots with the mouse, and shows the same on the phone", { skip, timeout: 170_000 }, async () => {
	const { p, b, notes, path } = await world();
	const shot = (name: string) => b.screenshot(join(SHOTS, `rail-arranged-${name}.png`));
	const row = (name: string) => `${GROUP} [data-rail-bot="${name}"]`;
	const still = () =>
		b.wait("document.getAnimations().every((one) => !(one instanceof CSSTransition) || one.playState !== 'running')");
	const openMenu = async (name: string) => {
		await b.evaluate(`document.querySelector('${row(name)} [data-rail-more]').click()`);
		await b.wait("document.querySelector('[data-rail-menu]') !== null");
		await still();
	};
	const pick = async (item: string) => {
		await b.click(`[data-rail-action="${item}"]`);
		await b.wait("document.querySelector('[data-rail-menu]') === null");
	};
	const mouse = (type: string, at: { x: number; y: number }, buttons: number) =>
		b.call("Input.dispatchMouseEvent", { type, ...at, button: "left", buttons, clickCount: 1 });
	const upper = (selector: string) =>
		b.evaluate<{ x: number; y: number }>(
			`(() => { const r = document.querySelector('${selector}').getBoundingClientRect(); return { x: r.left + 60, y: r.top + r.height * 0.3 }; })()`,
		);
	const listed = (label: string) =>
		`[...document.querySelectorAll('${GROUP} ul[aria-label="${label}"] [data-rail-bot]')].map((e) => e.dataset.railBot).join()`;
	try {
		await b.size(VIEWPORTS[0][1]);
		await p.open(path(notes));
		await b.wait(`${lineOf("Ivo")} === "Needs you: Fix the cart"`);
		await unfold({ b });
		await openMenu("Goat");
		await pick("pin");
		await b.wait(`${listed("Pinned")} === "Goat"`);
		await openMenu("Ivo");
		await pick("new");
		await b.wait("document.activeElement?.matches('[data-things-row-rename]')");
		await b.call("Input.insertText", { text: "Launch" });
		await b.evaluate("document.activeElement.blur()");
		await b.wait(`${listed("Launch")} === "Ivo"`);
		await b.wait("document.querySelector('[data-things-row-sheet]') === null");

		const from = await upper(`${row("Bea")} [data-rail-chat]`);
		const to = await upper(`${row("Ivo")} [data-rail-chat]`);
		await mouse("mouseMoved", from, 0);
		await mouse("mousePressed", from, 1);
		await mouse("mouseMoved", { x: from.x, y: from.y - 8 }, 1);
		await mouse("mouseMoved", { x: to.x, y: to.y + 1 }, 1);
		await mouse("mouseMoved", to, 1);
		await b.wait(`document.querySelector('${row("Ivo")} [data-drop=before]') !== null`);
		await shot("1280-drag");
		await mouse("mouseReleased", to, 0);
		await b.wait(`${listed("Launch")} === "Bea,Ivo"`);
		assert.equal(await b.evaluate("location.pathname"), path(notes), "a drag opens nothing");
		await openMenu("Bea");
		await shot("1280-menu");
		await pick("pin");
		await b.wait(`${listed("Pinned")} === "Goat,Bea"`);

		for (const [size, viewport] of VIEWPORTS)
			for (const scheme of ["light", "dark"] as const) {
				await b.size(viewport);
				await b.colorScheme(scheme);
				await p.open(path(notes));
				await b.wait("document.body.textContent.includes('Start of conversation')");
				if (size === "390") {
					await b.click("[data-coding-rail-open]");
					await b.wait(`document.querySelector("${GROUP}")?.getBoundingClientRect().left >= 0`);
				}
				await b.wait(`${listed("Pinned")} === "Goat,Bea" && ${listed("Launch")} === "Ivo"`);
				await b.wait(`${lineOf("Ivo")} === "Needs you: Fix the cart"`);
				await still();
				await shot(`${size}-${scheme}`);
			}
		await b.click(`${row("Ivo")} [data-rail-more]`);
		await b.wait("document.querySelector('[data-things-row-sheet] [data-rail-action=out]') !== null");
		await still();
		await shot("390-sheet");
		await b.click("[data-rail-action=out]");
		await b.wait(`${listed("Launch")} === "" && ${listed("Bots of projects")}.includes("Ivo")`);
		assert.deepEqual(b.errors, []);
	} finally {
		await p.close(context);
	}
});

it(
	"opens a bot's page by the keyboard, moves nothing where less motion is asked, and hides with the rail",
	{ skip, timeout: 110_000 },
	async () => {
		const { p, b, notes, path } = await world();
		const media = (value: string) =>
			b.call("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value }] });
		const moves = `[...document.querySelectorAll("${GROUP} [data-bot-avatar]")].filter((e) => getComputedStyle(e).animationName !== "none").length`;
		try {
			await p.open(path(notes));
			await b.wait(`${lineOf("Goat")} === "2 jobs at work"`);
			await unfold({ b });
			await b.wait(`${lineOf("Mara")} === "Working on Fix the total"`);
			await media("no-preference");
			assert.ok((await b.evaluate<number>(moves)) > 0);
			await media("reduce");
			assert.equal(await b.evaluate(moves), 0);

			const row = `${GROUP} [data-rail-bot="Mara"]`;
			await b.evaluate(`document.querySelector('${row} [data-rail-chat]').focus()`);
			const key = async (name: string, code: number) => {
				const of = { key: name, code: name, windowsVirtualKeyCode: code };
				await b.call("Input.dispatchKeyEvent", { type: "keyDown", ...of, ...(name === "Enter" && { text: "\r" }) });
				await b.call("Input.dispatchKeyEvent", { type: "keyUp", ...of });
			};
			await key("Tab", 9);
			assert.equal(await b.evaluate("document.activeElement.ariaLabel"), "Arrange Mara");
			assert.equal(await b.evaluate("getComputedStyle(document.activeElement).opacity"), "1");
			await b.screenshot(join(SHOTS, "rail-1280-keyboard.png"));
			await key("Enter", 13);
			await b.wait("document.querySelector('[data-rail-menu]')?.contains(document.activeElement)");
			await key("End", 35);
			await b.wait("document.activeElement?.textContent.includes('Whole page')");
			await key("Enter", 13);
			await b.wait("document.querySelector('[data-bot-page]')?.textContent.includes('Keeper of the shop')");

			await p.open(path(notes));
			await b.wait(`document.querySelector("${GROUP} [data-rail-bot]")?.checkVisibility() === true`);
			await b.evaluate("document.querySelector('[data-coding-rail-collapse]').click()");
			await b.wait("document.querySelector('[data-coding-compact-top]') !== null");
			const box = `document.querySelector("${GROUP}").getBoundingClientRect()`;
			assert.ok(
				await b.evaluate(
					`!document.querySelector("${GROUP}").checkVisibility({ visibilityProperty: true }) || ${box}.width === 0`,
				),
			);
			await b.screenshot(join(SHOTS, "rail-1280-collapsed.png"));
			assert.deepEqual(b.errors, []);
		} finally {
			await p.close(context);
		}
	},
);

it(
	"opens the bot's chat with the job beside it, for one that failed before it got a session",
	{
		skip,
		timeout: 60_000,
	},
	async () => {
		const { p, b, notes, projects, path } = await world();
		try {
			await p.open(path(notes));
			await b.wait(`${lineOf("Dot")} === "Needs you: Count the orders"`);
			await b.click(`${GROUP} [data-rail-bot="Dot"] [data-rail-chat]`);
			await b.wait("document.querySelector('[data-bot-side]')?.textContent.includes('Count the orders')");
			await b.wait("document.querySelector('[data-composer-field]')?.checkVisibility() === true");
			await b.screenshot(join(SHOTS, "rail-1280-failed-job.png"));
			// Where a notice about such a job leads.
			await p.open(`/at/w/${projects!.get("Data")!.project}?app=beowulf.bots.app`);
			const row =
				"[...document.querySelectorAll('[data-bot-job]')].find((e) => e.textContent.includes('Count the orders'))";
			await b.wait(`[...(${row}?.querySelectorAll("button") ?? [])].some((e) => e.textContent.trim() === "Accept")`);
			assert.deepEqual(b.errors, []);
		} finally {
			await p.close(context);
		}
	},
);

it("has each bot once in the rail, and opens it by the links made before", { skip, timeout: 110_000 }, async () => {
	const { p, b, notes, goat, projects, path } = await world();
	try {
		await p.open(path(notes));
		await b.wait(`${lineOf("Goat")} === "2 jobs at work"`);
		await b.wait("document.querySelector('[data-coding-places] [data-coding-item]') !== null");
		assert.deepEqual(
			await b.evaluate("[...document.querySelectorAll('[data-coding-thing]')].map((e) => e.textContent)"),
			[],
		);
		const { project, bot } = projects!.get("Shop")!;
		const root = path(notes).split("/")[2];
		for (const [at, view, role] of [
			[`/at/w/${root}/t/${goat!.thing}`, "coordinator", "Looks after every project"],
			[`/at/w/${project}/t/${bot}`, "bot", "Keeper of the shop"],
		] as const)
			for (const link of [at, `${at}?app=beowulf.bots.app`, `${at}/-/beowulf.bots.${view}?app=pi.coding.app`]) {
				await p.open(link);
				await b.wait(`document.querySelector('[data-bot-page]')?.textContent.includes("${role}")`);
			}
		assert.deepEqual(b.errors, []);
	} finally {
		await p.close(context);
	}
});

it("takes no room where there is no bot", { skip, timeout: 60_000 }, async () => {
	const { p, b, notes, path } = await world("owner", true);
	try {
		await p.open(path(notes));
		await b.wait("document.querySelector('[data-coding-places] [data-coding-item]') !== null");
		await b.wait("document.body.textContent.includes('Start of conversation')");
		assert.equal(await b.evaluate(`document.querySelector("${GROUP}").getBoundingClientRect().height`), 0);
		assert.deepEqual(b.errors, []);
	} finally {
		await p.close(context);
	}
});

it(
	"shows someone who is in one project alone that project's bot, and no other name",
	{ skip, timeout: 60_000 },
	async () => {
		const { p, b, projects, total, path } = await world("Gia");
		try {
			await p.open(path(total!, projects!.get("Shop")!.project));
			await b.click(`${GROUP} [data-rail-fold] button`);
			await b.wait(`${lineOf("Mara")} === "Working on Fix the total"`);
			assert.deepEqual(await b.evaluate(names), ["Mara"]);
			await b.screenshot(join(SHOTS, "rail-1280-one-project.png"));
			const text = await b.evaluate<string>(`document.querySelector('${GROUP}').textContent`);
			assert.doesNotMatch(text, /Goat|Ivo|Bea|Moss|Dot|Tess|Zed|cart|launch/);
			assert.deepEqual(b.errors, []);
		} finally {
			await p.close(context);
		}
	},
);

/** A row of the tree as the page shows it: what its start is made of, from left to right, and where that stands. */
type Row = {
	faces: number;
	hit: string;
	boxes: Record<"row" | "arrow" | "face" | "name" | "says" | "more" | "child", Box>;
};
type Box = { x: number; y: number; right: number; width: number; height: number } | null;
const rowIn = (project: string) => `(() => {
	const item = [...document.querySelectorAll("[data-coding-places] [data-coding-item]")].find((e) => e.querySelector("[data-coding-row-name]")?.textContent === ${JSON.stringify(project)});
	const row = item.firstElementChild;
	const box = (e) => { const r = e?.getBoundingClientRect(); return r === undefined || r.width === 0 ? null : { x: r.left, y: r.top, right: r.right, width: r.width, height: r.height }; };
	const faces = [...row.querySelectorAll("[data-bot-avatar]")].filter((e) => box(e) !== null);
	const fold = row.querySelector("[data-coding-fold]");
	const svgs = [...fold.querySelectorAll("svg")].filter((e) => box(e) !== null);
	const arrow = svgs.find((e) => e.closest("[aria-hidden]:not(svg)") !== null);
	const at = box(arrow ?? fold);
	const reach = (step) => { let n = 0; for (let x = at.x + at.width / 2; document.elementFromPoint(x, at.y + at.height / 2)?.closest("[data-coding-fold]") === fold; x += step) n += 1; return n; };
	return {
		faces: faces.length,
		hit: [reach(-1), reach(1)].join(),
		boxes: { row: box(row), arrow: box(arrow), face: box(svgs.find((e) => e !== arrow)), name: box(row.querySelector("[data-coding-row-name]")), says: box(row.querySelector("[data-rail-says]")), more: box(row.querySelector("[data-coding-more]")), child: box(item.querySelectorAll("[data-coding-row-name]")[1]) },
	};
})()`;

it("starts a project's row with its bot's face, on a phone after the arrow", { skip, timeout: 170_000 }, async () => {
	const { p, b, notes, goat, path } = await world();
	const long = "Chăm sóc khách hàng và theo dõi đơn hàng toàn quốc năm 2027";
	await p.server.host.root(async (ctx: Call) => {
		const by = { kind: "person", person: (p.as as PagePerson).person } as const;
		const things = await ctx.get(Things, {});
		const pi = await things.pi({}, ctx);
		const machine = await until((await ctx.get(OneThing, { kind: ThisDevice.name })).thing, (id) => id !== "", ctx);
		for (const name of [long, "Bare"]) {
			const folder = join(p.server.home, name);
			await mkdir(folder);
			const input = { machine, folder: folder as FolderPath } as never;
			const { workspace } = await makeWorkspace(things, Project, { workspace: pi, name, input, by }, ctx);
			const bots = await ctx.get(ThingsList, { workspace, kind: BotKind.name, from: "" });
			const bot = idOf(BotKind, (await until(bots.list, (now) => now.rows.length > 0, ctx)).rows[0]!)!;
			const held = withTicks(await ctx.get(BotKind.contract, { workspace, thing: bot }), "edit")!;
			await held.editProfile({ rev: 0, look: look("#168b75", "hexagon", "curious") }, ctx);
			if (name === "Bare") {
				await things.remove({ thing: bot }, ctx);
				continue;
			}
			const store = await ctx.get(JobStore, {});
			const job = {
				...{
					project: workspace,
					bot: bot as never,
					coordinator: goat!.thing,
					coordinatorName: "Goat",
					projectName: name,
				},
				...{ asker: goat!.session, title: "Fix it", goal: "Make it right.", doneWhen: "The tests pass." },
			};
			const { id } = await store.ask({ job, state: "opening" }, ctx);
			await store.step(
				{ id, from: ["opening"], to: { state: "failed", why: "run-failed", detail: "No model." } },
				ctx,
			);
		}
	}, context);
	const seen: { size: string; project: string; row: Row }[] = [];
	try {
		for (const [size, viewport] of VIEWPORTS)
			for (const language of ["en", "vi"] as const) {
				const { identifier } = (await b.call("Page.addScriptToEvaluateOnNewDocument", {
					source: `Object.defineProperty(navigator, "languages", { get: () => ["${language}"] });`,
				})) as { identifier: string };
				for (const scheme of ["light", "dark"] as const) {
					await b.size(viewport);
					const features = [
						{ name: "prefers-color-scheme", value: scheme },
						{ name: "prefers-reduced-motion", value: "reduce" },
					];
					await b.call("Emulation.setEmulatedMedia", { features });
					await p.open(path(notes));
					if (size === "390") {
						await b.click("[data-coding-rail-open]");
						await b.wait(`document.querySelector("${GROUP}")?.getBoundingClientRect().left >= 0`);
					}
					await b.wait(`${treeSays(long)} === "${language === "en" ? "Needs you" : "Cần bạn"}"`);
					assert.equal(await b.evaluate("matchMedia('(hover: none)').matches"), size === "390");
					const fold = (open: boolean) =>
						`[...document.querySelectorAll("[data-coding-places] [data-coding-fold][aria-expanded=${open}]")].find((e) => e.ariaLabel.includes("Shop"))`;
					await b.wait(
						"document.getAnimations().every((one) => !(one instanceof CSSTransition) || one.playState !== 'running')",
					);
					if (await b.evaluate(`${fold(false)} !== undefined`)) {
						const { arrow, face } = (await b.evaluate<Row>(rowIn("Shop"))).boxes;
						const { x, y, width, height } = (arrow ?? face)!;
						const at = { x: x + width / 2, y: y + height / 2, button: "left", buttons: 1, clickCount: 1 };
						for (const type of ["mouseMoved", "mousePressed", "mouseReleased"])
							await b.call("Input.dispatchMouseEvent", { type, ...at });
					}
					await b.wait(`${fold(true)} !== undefined && ${rowIn("Shop")}.boxes.child !== null`);
					await b.evaluate("document.querySelector('[data-coding-places]').scrollIntoView({ block: 'start' })");
					if (size === "1280")
						await b.call("Input.dispatchMouseEvent", {
							type: "mouseMoved",
							x: 900,
							y: 300,
							button: "none",
							buttons: 0,
						});
					await b.screenshot(join(SHOTS, `face-${size}-${language}-${scheme}.png`));
					for (const project of ["Shop", "Docs", "Bare", long])
						seen.push({ size, project, row: await b.evaluate<Row>(rowIn(project)) });
				}
				await b.call("Page.removeScriptToEvaluateOnNewDocument", { identifier });
			}
		if (process.env.FACE_OUT) await writeFile(process.env.FACE_OUT, JSON.stringify(seen, null, 1));
		for (const { size, project, row } of seen) {
			const { arrow, face, name, says, more, child } = row.boxes;
			assert.equal(row.faces, project === "Bare" ? 0 : 1, project);
			assert.ok(face !== null && name !== null && face.width === 20);
			assert.ok(face.right < name.x);
			assert.ok(
				says === null || (name.right <= says.x && says.right <= more!.x + (size === "390" ? 0 : more!.width)),
			);
			assert.equal(says === null, project === "Bare" || project === "Docs");
			if (size === "390") assert.ok(arrow !== null && arrow.right <= face.x);
			else assert.equal(arrow, null);
			if (project === "Shop") assert.ok(child !== null && child.x >= face.x);
		}
	} finally {
		await p.close(context);
	}
});
