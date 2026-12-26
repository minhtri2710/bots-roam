// Arranging the bots in the rail, on a page of a real browser with a real server: pins, sections, moves with the menu, the keys
// and the mouse, what a folded section still shows, and that an arrangement tells nothing its reader can't open.
import assert from "node:assert/strict";
import { it } from "node:test";
import { BACKGROUND_CONTEXT as context, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { MyPreferences } from "@earendil-works/pi-roam/v1/preferences";
import { PHONE } from "@earendil-works/pi-roam/v1/testing";
import {
	type ComponentPage,
	type ComponentPageOptions,
	componentPage,
} from "@earendil-works/pi-roam/v1/testing/component";
import { waitFor, within } from "@testing-library/dom";
import { ask, editBot, newCoordinator, newJob, newProject, newSession } from "../../test/world.node.ts";
import { type Arrangement, RailArrangement } from "../contract.ts";
import { BotsRail } from "../rail.tsx";

const LOADING = { kind: "loading" } as const;
const MODEL = { rootPath: [], state: { useSelected: () => false }, source: { useLevel: () => LOADING } } as never;

const draw = (at: ComponentPage, root: WorkspaceId = at.team) =>
	at.render(
		<section data-group="" style={{ width: 300 }}>
			<BotsRail model={MODEL} root={root} />
		</section>,
	);
const all = (selector: string) => [...document.querySelectorAll<HTMLElement>(selector)];
const names = (within = "[data-group]") => all(`${within} [data-rail-bot]`).map((one) => one.dataset.railBot);
const rowOf = (name: string) => document.querySelector<HTMLElement>(`[data-rail-bot="${name}"]`)!;
const lists = () =>
	Object.fromEntries(
		all("[data-group] ul:not(ul ul)").map((list) => [
			list.getAttribute("aria-label"),
			[...list.querySelectorAll<HTMLElement>("[data-rail-bot]")].map((one) => one.dataset.railBot).join(" "),
		]),
	);
const has = (expected: Record<string, string>) => waitFor(() => assert.deepEqual(lists(), expected));
const linkOf = (name: string) => rowOf(name).querySelector<HTMLElement>("[data-rail-chat]")!;

/** Opens the menu of a bot or a section and picks. */
async function pick(at: ComponentPage, name: string, item: string) {
	await at.user.click(await at.screen.findByRole("button", { name: `Arrange ${name}` }));
	await at.user.click(await at.screen.findByRole("menuitem", { name: item }));
	await waitFor(() => assert.ok(at.screen.queryByRole("menu") === null));
}
const mine = { key: RailArrangement.name };
const stored = (at: ComponentPage) =>
	at.host.root(async (ctx) => (await ctx.get(MyPreferences, mine)).current.value.value as Arrangement, context);
const store = (at: ComponentPage, value: Arrangement) =>
	at.host.root(async (ctx) => (await ctx.get(MyPreferences, mine)).set({ version: 1, value }, ctx), context);
async function newSectionOf(at: ComponentPage, bot: string, name: string) {
	await pick(at, bot, "New section…");
	const field = await at.screen.findByRole("textbox", { name: "New section" });
	await waitFor(() => assert.equal(document.activeElement, field));
	await at.user.keyboard(`${name}{Enter}`);
	await waitFor(() => assert.ok(at.screen.queryByRole("dialog") === null));
	await at.screen.findByRole("list", { name });
}

/** The coordinators Ann and Otto, who has a session, and the projects Ada, Bob, Cid and Dot. */
async function world(options: ComponentPageOptions = {}) {
	const at = await componentPage(options);
	const chat = await newSession(at.team, "Otto's");
	const ann = await newCoordinator(at.team, "Ann");
	const otto = await newCoordinator(at.team, "Otto", [chat]);
	const [ada, bob, cid, dot] = [
		await newProject(at.team, "Ada"),
		await newProject(at.team, "Bob"),
		await newProject(at.team, "Cid"),
		await newProject(at.team, "Dot"),
	];
	const by = { asker: chat, coordinator: otto, coordinatorName: "Otto" };
	return { at, chat, ann, otto, ada, bob, cid, dot, by };
}
const COORDINATORS = "Coordinators";
const BOTS = "Bots of projects";
const FIRST = { [COORDINATORS]: "Ann Otto", [BOTS]: "Ada Bob Cid Dot" };

it("pins a bot above all others and takes it back, and keeps that for its reader", async () => {
	const { at } = await world();
	draw(at);
	await has(FIRST);
	assert.ok(at.screen.queryByText("Other bots") === null, "nothing is arranged yet");
	await pick(at, "Cid", "Pin");
	await has({ Pinned: "Cid", [COORDINATORS]: "Ann Otto", [BOTS]: "Ada Bob Dot" });
	await waitFor(() => assert.equal(document.activeElement, rowOf("Cid").querySelector("[data-rail-more]")));
	await pick(at, "Otto", "Pin");
	await has({ Pinned: "Cid Otto", [COORDINATORS]: "Ann", [BOTS]: "Ada Bob Dot" });
	at.render(null);
	draw(at);
	await has({ Pinned: "Cid Otto", [COORDINATORS]: "Ann", [BOTS]: "Ada Bob Dot" });
	await pick(at, "Cid", "Unpin");
	await pick(at, "Otto", "Unpin");
	await has(FIRST);
});

it("makes a section with a bot, moves others there, renames and removes it, and loses no bot", async () => {
	const { at } = await world();
	draw(at);
	await has(FIRST);
	await newSectionOf(at, "Bob", "Work");
	await pick(at, "Otto", "Move to Work");
	await has({ Work: "Bob Otto", [COORDINATORS]: "Ann", [BOTS]: "Ada Cid Dot" });
	await pick(at, "Bob", "Take out of Work");
	await has({ Work: "Otto", [COORDINATORS]: "Ann", [BOTS]: "Ada Bob Cid Dot" });

	await pick(at, "Work", "Rename");
	const typed = await at.screen.findByRole("textbox", { name: "Work" });
	await waitFor(() => assert.equal(document.activeElement, typed));
	await at.user.keyboard("{End} at home{Enter}");
	await has({ "Work at home": "Otto", [COORDINATORS]: "Ann", [BOTS]: "Ada Bob Cid Dot" });
	const more = at.screen.getByRole("button", { name: "Arrange Work at home" });
	await waitFor(() => assert.equal(document.activeElement, more));

	await pick(at, "Work at home", "Remove section");
	const question = within(await at.screen.findByRole("dialog", { name: "Remove Work at home?" }));
	await at.user.click(question.getByRole("button", { name: "Remove section" }));
	await has(FIRST);
	assert.deepEqual(await stored(at), RailArrangement.default);
});

it("moves the focused bot with the keys inside its list, and keeps the focus on it", async () => {
	const { at } = await world();
	draw(at);
	await has(FIRST);
	const press = async (key: string) => at.user.keyboard(`{Alt>}{${key}}{/Alt}`);
	linkOf("Cid").focus();
	await press("ArrowUp");
	await has({ ...FIRST, [BOTS]: "Ada Cid Bob Dot" });
	assert.equal(document.activeElement, linkOf("Cid"));
	await press("ArrowUp");
	await press("ArrowUp");
	await has({ ...FIRST, [BOTS]: "Cid Ada Bob Dot" });
	await press("ArrowDown");
	await press("ArrowDown");
	await has({ ...FIRST, [BOTS]: "Ada Bob Cid Dot" });
	assert.equal(document.activeElement, linkOf("Cid"));
	linkOf("Otto").focus();
	await press("ArrowUp");
	await has({ [COORDINATORS]: "Otto Ann", [BOTS]: "Ada Bob Cid Dot" });
	await waitFor(async () => assert.equal((await stored(at)).rest.length, 4));
});

it("offers a move up or down only where there is a bot on that side", async () => {
	const { at } = await world();
	draw(at);
	await has(FIRST);
	const offered = async (name: string) => {
		await at.user.click(await at.screen.findByRole("button", { name: `Arrange ${name}` }));
		await at.screen.findByRole("menu");
		const items = at.screen.getAllByRole("menuitem").map((one: HTMLElement) => one.textContent);
		await at.user.keyboard("{Escape}");
		await waitFor(() => assert.ok(at.screen.queryByRole("menu") === null));
		return items;
	};
	assert.deepEqual(await offered("Ada"), ["Pin", "Move down", "New section…"]);
	assert.deepEqual(await offered("Bob"), ["Pin", "Move up", "Move down", "New section…"]);
	assert.deepEqual(await offered("Dot"), ["Pin", "Move up", "New section…"]);
	await pick(at, "Dot", "Move up");
	await has({ ...FIRST, [BOTS]: "Ada Bob Dot Cid" });
});

it("still shows in a folded section who needs its reader, and nobody else", async () => {
	const { at, chat, bob, cid, dot, by, ada, otto, ann } = await world();
	const bots = [ada, bob, cid, dot].map(({ bot, project }) => ({ bot, project }));
	const folded = {
		id: "one",
		name: "Work",
		folded: false,
		bots: [...bots, { coordinator: ann }, { coordinator: otto }],
	};
	await store(at, { pinned: [], sections: [folded], rest: [] });
	draw(at);
	await has({ Work: "Ada Bob Cid Dot Ann Otto" });
	await at.user.click(await at.screen.findByRole("button", { name: "Work", expanded: true }));
	await has({ Work: "" });
	await waitFor(async () => assert.equal((await stored(at)).sections[0]!.folded, true));
	await newJob({ ...by, ...ada }, "Fix Ada", { state: "running" });
	await ask(await newSession(bob.project, "Fix Bob"), "Which?");
	await has({ Work: "Bob" });
	await newJob({ ...by, ...dot }, "Fix Dot", { state: "failed", why: "run-failed" });
	await has({ Work: "Bob Dot" });
	await ask(chat, "Which one?");
	await has({ Work: "Bob Dot Otto" });
	await at.user.click(await at.screen.findByRole("button", { name: "Work", expanded: false }));
	await has({ Work: "Ada Bob Cid Dot Ann Otto" });
});

it("tells nothing of an arranged bot its reader can't open, and has it again once they can", async () => {
	const { at, ada, ann } = await world({ as: "viewer" });
	const secret = await newProject(at.pi, "Secret");
	await editBot({ workspace: secret.project, bot: secret.bot }, { rev: 0, name: "Hidden", role: "Of the few" });
	const boss = await newCoordinator(at.pi, "Boss");
	const refs = [
		{ bot: secret.bot, project: secret.project },
		{ coordinator: boss },
		{ bot: ada.bot, project: ada.project },
		{ coordinator: ann },
	];
	await store(at, {
		pinned: refs.slice(0, 2),
		sections: [{ id: "one", name: "Work", folded: false, bots: refs.slice(2) }],
		rest: [],
	});
	draw(at);
	await has({ Pinned: "", Work: "Ada Ann", [COORDINATORS]: "Otto", [BOTS]: "Bob Cid Dot" });
	await at.loaded();
	assert.doesNotMatch(document.body.textContent!, /Secret|Hidden|Of the few|Boss/);
	assert.ok(!at.screen.getByText("Pinned").checkVisibility(), "no name above nothing");
	await at.setRole("none");
	await waitFor(() => assert.deepEqual(names(), []));
	await at.setRole("viewer");
	await has({ Pinned: "", Work: "Ada Ann", [COORDINATORS]: "Otto", [BOTS]: "Bob Cid Dot" });
});

it("leaves an arranged bot out where its project was archived, or isn't below the rail's place", async () => {
	const { at, ada, bob } = await world({ as: "owner" });
	const away = await newProject(at.pi, "Away");
	const pinned = [ada, away, bob].map(({ bot, project }) => ({ bot, project }));
	await store(at, { pinned, sections: [], rest: [] });
	draw(at, at.pi);
	await has({ Pinned: "Ada Away Bob", [COORDINATORS]: "Ann Otto", [BOTS]: "Cid Dot" });
	await at.things.setArchived({ parent: at.team, workspace: ada.project, archived: true });
	await has({ Pinned: "Away Bob", [COORDINATORS]: "Ann Otto", [BOTS]: "Cid Dot" });
	draw(at);
	await has({ Pinned: "Bob", [COORDINATORS]: "Ann Otto", [BOTS]: "Cid Dot" });
});

it("goes back to what was kept, and says so, where a move can't be saved", async () => {
	const { at } = await world();
	draw(at);
	await has(FIRST);
	at.calls.refuse(MyPreferences, "set", new Error("No room."));
	await pick(at, "Cid", "Pin");
	await waitFor(() => assert.ok(at.screen.queryAllByRole("alert").length > 0));
	await has(FIRST);
});

it("moves a bot by drag and drop: beside another, onto a section's name, and home again", async () => {
	const { at } = await world();
	draw(at);
	await has(FIRST);
	await newSectionOf(at, "Bob", "Work");
	const drag = async (name: string, to: HTMLElement, share: number) => {
		const from = linkOf(name).getBoundingClientRect();
		const data = new DataTransfer();
		const fire = (type: string, on: HTMLElement, y: number) => {
			const event = new DragEvent(type, {
				...{ bubbles: true, cancelable: true, dataTransfer: data },
				...{ clientX: from.left + 20, clientY: y },
			});
			on.dispatchEvent(event);
			return event.defaultPrevented;
		};
		fire("dragstart", linkOf(name), from.top + 5);
		await waitFor(() => assert.ok(document.querySelector("[data-dragged]") !== null));
		const { top, height } = to.getBoundingClientRect();
		const taken = fire("dragover", to, top + height * share);
		if (taken) {
			await waitFor(() => assert.ok(document.querySelector("[data-drop]") !== null, "it shows where"));
			fire("drop", to, top + height * share);
		}
		fire("dragend", linkOf(name), 0);
		await waitFor(() => assert.ok(document.querySelector("[data-dragged], [data-drop]") === null));
		return taken;
	};
	const line = (name: string) => linkOf(name).parentElement!;
	const head = (name: string) => at.screen.getByRole("button", { name }).parentElement!;
	await drag("Dot", line("Ada"), 0.2);
	await has({ Work: "Bob", [COORDINATORS]: "Ann Otto", [BOTS]: "Dot Ada Cid" });
	await drag("Cid", line("Bob"), 0.2);
	await has({ Work: "Cid Bob", [COORDINATORS]: "Ann Otto", [BOTS]: "Dot Ada" });
	await drag("Ann", line("Cid"), 0.8);
	await has({ Work: "Cid Ann Bob", [COORDINATORS]: "Otto", [BOTS]: "Dot Ada" });
	await drag("Dot", head("Work"), 0.5);
	await has({ Work: "Cid Ann Bob Dot", [COORDINATORS]: "Otto", [BOTS]: "Ada" });
	// A coordinator dropped among the projects' bots goes to its own list.
	await drag("Ann", line("Ada"), 0.5);
	await has({ Work: "Cid Bob Dot", [COORDINATORS]: "Ann Otto", [BOTS]: "Ada" });
	assert.equal(await drag("Ann", line("Ada"), 0.5), false, "it is there already");
	await drag("Dot", at.screen.getByText("Other bots"), 0.5);
	await has({ Work: "Cid Bob", [COORDINATORS]: "Ann Otto", [BOTS]: "Ada Dot" });
});

it("arranges on a phone through a sheet", async () => {
	const { at } = await world({ viewport: PHONE });
	draw(at);
	await has(FIRST);
	const tap = async (name: string, item: string) => {
		await at.user.click(await at.screen.findByRole("button", { name: `Arrange ${name}` }));
		const sheet = within(await at.screen.findByRole("dialog", { name }));
		await at.user.click(await sheet.findByRole("button", { name: item }));
	};
	assert.equal(linkOf("Bob").parentElement!.draggable, false, "a finger scrolls");
	await tap("Bob", "Pin");
	await has({ Pinned: "Bob", [COORDINATORS]: "Ann Otto", [BOTS]: "Ada Cid Dot" });
	await tap("Dot", "Move up");
	await has({ Pinned: "Bob", [COORDINATORS]: "Ann Otto", [BOTS]: "Ada Dot Cid" });
	await tap("Otto", "New section…");
	const field = await at.screen.findByRole("textbox", { name: "New section" });
	await waitFor(() => assert.equal(document.activeElement, field));
	await at.user.keyboard("Work{Enter}");
	await has({ Pinned: "Bob", Work: "Otto", [COORDINATORS]: "Ann", [BOTS]: "Ada Dot Cid" });
});
