// Arranging the bots in the rail, on a page of a real browser with a real server: pins, sections, moves with the menu, the keys
// and the mouse, what a folded section still shows, and that an arrangement tells nothing its reader can't open.
import assert from "node:assert/strict";
import { it } from "node:test";
import { BACKGROUND_CONTEXT as context, NAME_MAX, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { MyPreferences } from "@earendil-works/pi-roam/v1/preferences";
import { PHONE } from "@earendil-works/pi-roam/v1/testing";
import {
	type ComponentPage,
	type ComponentPageOptions,
	componentPage,
} from "@earendil-works/pi-roam/v1/testing/component";
import type { RailRow } from "@earendil-works/pi-roam/v1/web/coding";
import { waitFor, within } from "@testing-library/dom";
import type { BotId } from "../../contract.ts";
import { ask, editBot, newCoordinator, newJob, newProject, newSession, stepJob } from "../../test/world.node.ts";
import { RAIL_ACTIONS } from "../../view/rail.tsx";
import { type Arrangement, RailArrangement } from "../contract.ts";
import { BotsRail } from "../rail.tsx";
import { PROJECT_ROWS } from "../tree.tsx";
import { arrangedOf, arrangeFor } from "./arranging.node.ts";

const DONE = { state: "closed", closed: { outcome: "accepted", by: { kind: "plugin" }, note: "" } } as const;
const NO_TREE = { kind: "unavailable" } as const;
const MODEL = { rootPath: [], state: { useSelected: () => false }, source: { useLevel: () => NO_TREE } } as never;

/** The rows of the tree with the menus of these projects, by name. */
let tree: Readonly<Record<string, { readonly bot: BotId; readonly project: WorkspaceId }>> = {};
const rowIn = (name: string) =>
	({
		...{ kind: "workspace", workspace: tree[name]!.project, workspaceKind: Project.name, name },
		presence: { kind: "present" },
	}) as RailRow;
const { icon: Face, line: Line } = PROJECT_ROWS;
const draw = (at: ComponentPage, root: WorkspaceId = at.team) =>
	at.render(
		<>
			<section data-group="" style={{ width: 300 }}>
				<BotsRail model={MODEL} root={root} />
			</section>
			{Object.keys(tree).map((name) => (
				<div key={name}>
					<button data-tree={name} type="button">
						{Face && <Face row={rowIn(name)} />}
					</button>
					{Line && <Line row={rowIn(name)} />}
				</div>
			))}
		</>,
	);
const all = (selector: string) => [...document.querySelectorAll<HTMLElement>(selector)];
const names = (within = "[data-group]") => all(`${within} [data-rail-bot]`).map((one) => one.dataset.railBot);
const rowOf = (name: string) => document.querySelector<HTMLElement>(`[data-rail-bot="${name}"]`)!;
const lists = () =>
	Object.fromEntries(
		all("[data-group] ul:not(ul ul)")
			.map((list) => [
				list.getAttribute("aria-label"),
				[...list.querySelectorAll<HTMLElement>("[data-rail-bot]")].map((one) => one.dataset.railBot).join(" "),
			])
			// Without a row it isn't shown; a section's name still is.
			.filter(([name, rows]) => name !== BOTS || rows !== ""),
	);
/** What the reader sees. The rail draws a change before it is saved: `at.loaded()` waits for that, also before a case ends. */
const has = (expected: Record<string, string>) => waitFor(() => assert.deepEqual(lists(), expected));
const linkOf = (name: string) => rowOf(name).querySelector<HTMLElement>("[data-rail-chat]")!;

/** Opens what the menu of the project's row in the tree has to arrange its bot. */
async function sheetOf(at: ComponentPage, name: string) {
	const item = RAIL_ACTIONS.find(({ id }) => id.endsWith("arrange-bot"))!;
	await waitFor(() => assert.ok(item.appliesTo!(rowIn(name))));
	await item.run(rowIn(name), context, { open: () => {} });
	return within(await at.screen.findByRole("dialog", { name }));
}
/** Opens the menu of a section or of a bot, at its project's row where it has none above, and picks. */
async function pick(at: ComponentPage, name: string, item: string) {
	// What the last change saved may still move the rows.
	await at.loaded();
	if (rowOf(name) === null && name in tree) {
		await at.user.click((await sheetOf(at, name)).getByRole("button", { name: item }));
		return await waitFor(() => assert.ok(at.screen.queryByRole("dialog", { name }) === null));
	}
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
	tree = { Ada: ada, Bob: bob, Cid: cid, Dot: dot };
	return { at, chat, ann, otto, ada, bob, cid, dot, by };
}
const COORDINATORS = "Coordinators";
const BOTS = "Bots without a line below";
const FIRST = { [COORDINATORS]: "Ann Otto" };
const PINNED = { Pinned: "Ada Bob Cid Dot", ...FIRST };
const pinAll = (at: ComponentPage) => {
	const pinned = Object.values(tree).map(({ bot, project }) => ({ bot, project }));
	return store(at, { pinned, sections: [], rest: [] });
};

it("pins a bot above all others and takes it back, and keeps that for its reader", async () => {
	const { at } = await world();
	draw(at);
	await has(FIRST);
	assert.ok(at.screen.queryByText("Other bots") === null, "nothing is arranged yet");
	await pick(at, "Cid", "Pin");
	await has({ Pinned: "Cid", [COORDINATORS]: "Ann Otto" });
	await waitFor(() => assert.equal(document.activeElement, rowOf("Cid").querySelector("[data-rail-more]")));
	await pick(at, "Otto", "Pin");
	await has({ Pinned: "Cid Otto", [COORDINATORS]: "Ann" });
	at.render(null);
	draw(at);
	await has({ Pinned: "Cid Otto", [COORDINATORS]: "Ann" });
	await pick(at, "Cid", "Unpin");
	await has({ Pinned: "Otto", [COORDINATORS]: "Ann" });
	const row = document.querySelector('[data-tree="Cid"]');
	await waitFor(() => assert.equal(document.activeElement, row, "where the bot is now"));
	await pick(at, "Otto", "Unpin");
	await has(FIRST);
	await pick(at, "Dot", "Pin");
	await has({ Pinned: "Dot", ...FIRST });
	// Folded away in the tree: the focus stays in the group.
	tree = {};
	draw(at);
	await pick(at, "Dot", "Unpin");
	await has(FIRST);
	await waitFor(() => assert.equal(document.activeElement, linkOf("Ann")));
	await at.loaded();
});

it("has one heading Bots above the pinned, the sections and the others, also where all are folded away", async () => {
	const { at, ann, otto, ada, bob, cid, dot } = await world();
	const refs = [ada, bob, cid, dot].map(({ bot, project }) => ({ bot, project }));
	const work = { id: "one", name: "Work", folded: false, bots: refs.slice(1, 2) };
	await store(at, { pinned: refs.slice(0, 1), sections: [work], rest: [] });
	draw(at);
	await has({ Pinned: "Ada", Work: "Bob", [COORDINATORS]: "Ann Otto" });
	const heading = at.screen.getByRole("heading", { name: "Bots" });
	for (const group of all("[data-rail-head]"))
		assert.ok(heading.compareDocumentPosition(group) & Node.DOCUMENT_POSITION_FOLLOWING, group.textContent!);
	const everyone = [...refs, { coordinator: ann }, { coordinator: otto }];
	await store(at, { pinned: [], sections: [{ ...work, folded: true, bots: everyone }], rest: [] });
	await waitFor(() => assert.deepEqual(names(), []));
	at.screen.getByRole("button", { name: "Work", expanded: false });
	at.screen.getByRole("heading", { name: "Bots" });
});

it("makes a section with a bot, moves others there, renames and removes it, and loses no bot", async () => {
	const { at } = await world();
	draw(at);
	await has(FIRST);
	await newSectionOf(at, "Bob", "Work");
	await pick(at, "Otto", "Move to Work");
	await has({ Work: "Bob Otto", [COORDINATORS]: "Ann" });
	await pick(at, "Bob", "Take out of Work");
	await has({ Work: "Otto", [COORDINATORS]: "Ann" });

	await pick(at, "Work", "Rename");
	const typed = await at.screen.findByRole("textbox", { name: "Work" });
	await waitFor(() => assert.equal(document.activeElement, typed));
	await at.user.keyboard("{End} at home{Enter}");
	await has({ "Work at home": "Otto", [COORDINATORS]: "Ann" });
	const more = at.screen.getByRole("button", { name: "Arrange Work at home" });
	await waitFor(() => assert.equal(document.activeElement, more));

	await pick(at, "Work at home", "Remove section");
	const question = within(await at.screen.findByRole("dialog", { name: "Remove Work at home?" }));
	await at.user.click(question.getByRole("button", { name: "Remove section" }));
	await has(FIRST);
	await at.loaded();
	assert.deepEqual(await stored(at), RailArrangement.default);
});

it("cuts a section's name that is too long to be kept, where the field let it through", async () => {
	const { at } = await world();
	draw(at);
	await has(FIRST);
	await newSectionOf(at, "Bob", "Work");
	await pick(at, "Work", "Rename");
	const field = (await at.screen.findByRole("textbox", { name: "Work" })) as HTMLInputElement;
	await waitFor(() => assert.equal(document.activeElement, field));
	// Past the field's own limit, which holds for typing alone.
	Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(field, "x".repeat(NAME_MAX + 1));
	field.dispatchEvent(new Event("input", { bubbles: true }));
	await at.user.keyboard("{Enter}");
	const kept = "x".repeat(NAME_MAX);
	await has({ [kept]: "Bob", [COORDINATORS]: "Ann Otto" });
	await waitFor(async () => assert.equal((await stored(at)).sections[0]!.name, kept));
});

it("says to a screen reader where a moved bot is now", async () => {
	const { at, dot } = await world();
	const work = { id: "one", name: "Work", folded: true, bots: [{ bot: dot.bot, project: dot.project }] };
	await store(at, { pinned: [], sections: [work], rest: [] });
	draw(at);
	await has({ Work: "", [COORDINATORS]: "Ann Otto" });
	const said = (text: string) =>
		waitFor(() => assert.equal(document.querySelector('[role="status"][aria-live="polite"]')?.textContent, text));
	linkOf("Otto").focus();
	await at.user.keyboard("{Alt>}{ArrowUp}{/Alt}");
	await said("Otto: Other bots, 1 of 2");
	await pick(at, "Cid", "Pin");
	await said("Cid: Pinned, 1 of 1");
	await pick(at, "Otto", "Pin");
	await said("Otto: Pinned, 2 of 2");
	// Folded, it shows no row to count.
	await pick(at, "Cid", "Move to Work");
	await said("Cid: Work");
	await at.loaded();
});

it("moves the focused bot with the keys inside its list, and keeps the focus on it", async () => {
	const { at } = await world();
	await pinAll(at);
	draw(at);
	await has(PINNED);
	const press = async (key: string) => at.user.keyboard(`{Alt>}{${key}}{/Alt}`);
	linkOf("Cid").focus();
	await press("ArrowUp");
	await has({ ...PINNED, Pinned: "Ada Cid Bob Dot" });
	assert.equal(document.activeElement, linkOf("Cid"));
	await press("ArrowUp");
	await press("ArrowUp");
	await has({ ...PINNED, Pinned: "Cid Ada Bob Dot" });
	await press("ArrowDown");
	await press("ArrowDown");
	await has(PINNED);
	assert.equal(document.activeElement, linkOf("Cid"));
	linkOf("Otto").focus();
	await press("ArrowUp");
	await has({ ...PINNED, [COORDINATORS]: "Otto Ann" });
	await waitFor(async () => assert.equal((await stored(at)).rest.length, 1));
});

it("offers a move up or down only where there is a bot on that side", async () => {
	const { at } = await world();
	await pinAll(at);
	draw(at);
	await has(PINNED);
	const offered = async (name: string) => {
		await at.user.click(await at.screen.findByRole("button", { name: `Arrange ${name}` }));
		await at.screen.findByRole("menu");
		const items = at.screen.getAllByRole("menuitem").map((one: HTMLElement) => one.textContent);
		await at.user.keyboard("{Escape}");
		await waitFor(() => assert.ok(at.screen.queryByRole("menu") === null));
		return items;
	};
	assert.deepEqual(await offered("Ada"), ["Unpin", "Move down", "New section…", "Whole page"]);
	assert.deepEqual(await offered("Bob"), ["Unpin", "Move up", "Move down", "New section…", "Whole page"]);
	assert.deepEqual(await offered("Dot"), ["Unpin", "Move up", "New section…", "Whole page"]);
	await pick(at, "Dot", "Move up");
	await has({ ...PINNED, Pinned: "Ada Bob Dot Cid" });
	await at.loaded();
});

it("puts a bot into a section and takes it back from its project's row", async () => {
	const { at, bob } = await world();
	const work = { id: "one", name: "Work", folded: true, bots: [] };
	await store(at, { pinned: [], sections: [work], rest: [] });
	draw(at);
	await has({ Work: "", ...FIRST });
	const items = async () => (await sheetOf(at, "Bob")).getAllByRole("button").map((one) => one.textContent);
	const offers = async (expected: string[]) => {
		const found = await items();
		assert.deepEqual(
			found.filter((one) => one !== ""),
			expected,
		);
		await at.user.keyboard("{Escape}");
		await waitFor(() => assert.ok(at.screen.queryByRole("dialog") === null));
	};
	await offers(["Pin", "Move to Work", "New section…"]);
	await pick(at, "Bob", "Move to Work");
	await waitFor(async () => assert.equal((await stored(at)).sections[0]!.bots.length, 1));
	// Its section is folded, so it has no row above.
	await has({ Work: "", ...FIRST });
	await offers(["Pin", "New section…", "Take out of Work"]);
	await pick(at, "Bob", "Take out of Work");
	await waitFor(async () => assert.deepEqual((await stored(at)).sections[0]!.bots, []));
	assert.ok(bob.bot);
	await at.loaded();
});

it("still shows in a folded section who needs its reader or has a job at work, and nobody else", async () => {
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
	await ask(await newSession(bob.project, "Fix Bob"), "Which?");
	// Otto, the one with a chat, carries the number of all that waits.
	await has({ Work: "Bob Otto" });
	assert.equal(rowOf("Otto").querySelector("[data-rail-waits]")?.textContent, "1");
	await newJob({ ...by, ...dot }, "Fix Dot", { state: "failed", why: "run-failed" });
	await has({ Work: "Bob Dot Otto" });
	await ask(chat, "Which one?");
	await waitFor(() => assert.equal(lineOf("Otto"), "Needs you: Otto's"));
	await has({ Work: "Bob Dot Otto" });
	const others = { asker: chat, coordinator: ann, coordinatorName: "Ann" };
	const job = await newJob({ ...others, ...ada }, "Fix Ada", { state: "running" });
	await has({ Work: "Ada Bob Dot Ann Otto" });
	await stepJob(job, DONE);
	await has({ Work: "Bob Dot Otto" });
	await at.user.click(await at.screen.findByRole("button", { name: "Work", expanded: false }));
	await has({ Work: "Ada Bob Cid Dot Ann Otto" });
	await at.loaded();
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
	await has({ Pinned: "", Work: "Ada Ann", [COORDINATORS]: "Otto" });
	await at.loaded();
	assert.doesNotMatch(document.body.textContent!, /Secret|Hidden|Of the few|Boss/);
	assert.ok(!at.screen.getByText("Pinned").checkVisibility(), "no name above nothing");
	await at.setRole("none");
	await waitFor(() => assert.deepEqual(names(), []));
	await at.setRole("viewer");
	await has({ Pinned: "", Work: "Ada Ann", [COORDINATORS]: "Otto" });
});

it("leaves an arranged bot out where its project was archived, or isn't below the rail's place", async () => {
	const { at, ada, bob } = await world({ as: "owner" });
	const away = await newProject(at.pi, "Away");
	const pinned = [ada, away, bob].map(({ bot, project }) => ({ bot, project }));
	await store(at, { pinned, sections: [], rest: [] });
	draw(at, at.pi);
	await has({ Pinned: "Ada Away Bob", [COORDINATORS]: "Ann Otto" });
	await at.things.setArchived({ parent: at.team, workspace: ada.project, archived: true });
	await has({ Pinned: "Away Bob", [COORDINATORS]: "Ann Otto" });
	draw(at);
	await has({ Pinned: "Bob", [COORDINATORS]: "Ann Otto" });
});

/** Team with more bots than the rail reads at once: P10 to P61, and after them Z1 to Z5. */
async function crowd() {
	const at = await componentPage();
	const chat = await newSession(at.team, "Otto's");
	const otto = await newCoordinator(at.team, "Otto", [chat]);
	for (let n = 10; n < 62; n++) await newProject(at.team, `P${n}`);
	const late = [];
	for (let n = 1; n < 6; n++) late.push(await newProject(at.team, `Z${n}`));
	const by = { asker: chat, coordinator: otto, coordinatorName: "Otto" };
	const refs = late.map(({ bot, project }) => ({ bot, project }));
	return { at, by, late, refs };
}
const lineOf = (name: string) => rowOf(name).querySelector("[data-rail-line]")?.textContent;

it("has a busy bot beyond the first fifty once, pinned or in a folded section, and keeps it when its work ends", async () => {
	const { at, by, late, refs } = await crowd();
	const [z1, z2, z3, z4] = late as [(typeof late)[0], (typeof late)[0], (typeof late)[0], (typeof late)[0]];
	const work = { id: "one", name: "Work", folded: true, bots: refs.slice(1, 3) };
	await store(at, { pinned: refs.slice(0, 1), sections: [work], rest: [] });
	const jobs = [];
	for (const one of [z1, z2, z4]) jobs.push(await newJob({ ...by, ...one }, "Fix it", { state: "running" }));
	await newJob({ ...by, ...z3 }, "Try it", { state: "failed", why: "run-failed" });
	tree = {};
	draw(at);
	await has({ Pinned: "Z1", Work: "Z2 Z3", [COORDINATORS]: "Otto", [BOTS]: "Z4" });
	await at.loaded();
	assert.equal(new Set(names()).size, names().length, "each once");
	await waitFor(() => assert.equal(lineOf("Z1"), "Working on Fix it"));
	const href = linkOf("Z3").getAttribute("href")!;
	assert.ok(
		href.includes(by.asker) && !href.includes("beowulf.bots.app"),
		`beside its coordinator's chat, not ${href}`,
	);

	for (const one of [z1, z2])
		await editBot({ workspace: one.project, bot: one.bot }, { rev: 0, name: `New ${one.projectName}` });
	await waitFor(() =>
		assert.deepEqual(
			names().filter((name) => /[Z]/.test(name!)),
			["New Z1", "New Z2", "Z3", "Z4"],
		),
	);
	for (const job of jobs) await stepJob(job, DONE);
	await waitFor(() => assert.equal(lineOf("New Z1"), "Last done: Fix it"));
	// Folded away as any bot of the section that does nothing now; still there.
	await waitFor(() =>
		assert.deepEqual(
			names().filter((name) => /[Z]/.test(name!)),
			["New Z1", "Z3"],
		),
	);
	assert.deepEqual(Object.keys(lists()).slice(2), [COORDINATORS]);
	await at.user.click(await at.screen.findByRole("button", { name: "Work", expanded: false }));
	await waitFor(() =>
		assert.deepEqual(
			names().filter((name) => /[Z]/.test(name!)),
			["New Z1", "New Z2", "Z3"],
		),
	);

	await at.loaded();
});

it("gives a bot that is above for a while only no place in an order", async () => {
	const { at, ada, bob, by } = await world();
	tree = {};
	// The newest first: two of the same millisecond would have no order.
	await newJob({ ...by, ...ada }, "Fix it", { state: "running" }, 1_000);
	await newJob({ ...by, ...bob }, "Fix it", { state: "running" });
	draw(at);
	await has({ ...FIRST, [BOTS]: "Bob Ada" });
	linkOf("Ada").focus();
	await at.user.keyboard("{Alt>}{ArrowUp}{/Alt}");
	await at.user.click(await at.screen.findByRole("button", { name: "Arrange Ada" }));
	await at.screen.findByRole("menu");
	const items = at.screen.getAllByRole("menuitem").map((one: HTMLElement) => one.textContent);
	assert.deepEqual(items, ["Pin", "New section…", "Whole page"]);
	await at.user.click(at.screen.getByRole("menuitem", { name: "Pin" }));
	await has({ Pinned: "Ada", ...FIRST, [BOTS]: "Bob" });
	await at.loaded();
});

it("takes a pinned bot away as its reader loses the right to see it, and nothing else", async () => {
	const { at, ada, bob } = await world({ as: "viewer" });
	await store(at, { pinned: [ada, bob].map(({ bot, project }) => ({ bot, project })), sections: [], rest: [] });
	draw(at);
	await has({ Pinned: "Ada Bob", [COORDINATORS]: "Ann Otto" });
	await at.things.setPrivate({ workspace: ada.project, private: true });
	await has({ Pinned: "Bob", [COORDINATORS]: "Ann Otto" });
	assert.doesNotMatch(document.body.textContent!, /Ada/);
});

it("shows a guest of one project alone its bot where they pinned it", async () => {
	const { at, ada, bob } = await world({ as: "outsider" });
	const party = { kind: "person", person: at.person } as const;
	const source = { kind: "manual" } as const;
	await at.things.setRole({
		workspace: ada.project,
		party,
		role: "viewer",
		source,
		by: { kind: "plugin", plugin: "test" },
	} as never);
	await store(at, { pinned: [ada, bob].map(({ bot, project }) => ({ bot, project })), sections: [], rest: [] });
	draw(at);
	await waitFor(() => assert.deepEqual(names(), ["Ada"]));
});

it("keeps two people's arrangements apart", async () => {
	const { at, ada, bob, cid } = await world();
	const pin = ({ bot, project }: typeof ada) => ({ bot, project });
	const hers = {
		pinned: [pin(bob)],
		sections: [{ id: "x", name: "Hers", folded: false, bots: [pin(cid)] }],
		rest: [],
	};
	const gia = await arrangeFor("Gia", at.team, hers);
	draw(at);
	await has(FIRST);
	await pick(at, "Ada", "Pin");
	await has({ Pinned: "Ada", [COORDINATORS]: "Ann Otto" });
	await waitFor(async () => assert.deepEqual((await stored(at)).pinned, [pin(ada)]));
	assert.deepEqual(await arrangedOf(gia), hers);
	assert.doesNotMatch(document.body.textContent!, /Hers/);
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
	await pinAll(at);
	draw(at);
	await has(PINNED);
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
	await has({ Pinned: "Dot Ada Cid", Work: "Bob", [COORDINATORS]: "Ann Otto" });
	await drag("Cid", line("Bob"), 0.2);
	await has({ Pinned: "Dot Ada", Work: "Cid Bob", [COORDINATORS]: "Ann Otto" });
	await drag("Ann", line("Cid"), 0.8);
	await has({ Pinned: "Dot Ada", Work: "Cid Ann Bob", [COORDINATORS]: "Otto" });
	await drag("Dot", head("Work"), 0.5);
	await has({ Pinned: "Ada", Work: "Cid Ann Bob Dot", [COORDINATORS]: "Otto" });
	const others = () => at.screen.getByText("Other bots");
	await drag("Ann", others(), 0.5);
	await has({ Pinned: "Ada", Work: "Cid Bob Dot", [COORDINATORS]: "Ann Otto" });
	assert.equal(await drag("Ann", others(), 0.5), false, "it is there already");
	await drag("Dot", others(), 0.5);
	await has({ Pinned: "Ada", Work: "Cid Bob", [COORDINATORS]: "Ann Otto" });
	// Also where nobody is left among the others: their name is there while a bot can be dropped on it.
	await pick(at, "Ann", "Pin");
	await pick(at, "Otto", "Pin");
	await has({ Pinned: "Ada Ann Otto", Work: "Cid Bob" });
	assert.ok(!others().checkVisibility());
	await drag("Ada", others(), 0.5);
	await has({ Pinned: "Ann Otto", Work: "Cid Bob" });
	assert.ok(!others().checkVisibility());
	await at.loaded();
});

it("arranges on a phone through a sheet", async () => {
	const { at } = await world({ viewport: PHONE });
	draw(at);
	await has(FIRST);
	await pick(at, "Bob", "Pin");
	await has({ Pinned: "Bob", ...FIRST });
	assert.equal(linkOf("Bob").parentElement!.draggable, false, "a finger scrolls");
	await pick(at, "Dot", "Pin");
	await has({ Pinned: "Bob Dot", ...FIRST });
	const tap = async (name: string, item: string) => {
		await at.user.click(await at.screen.findByRole("button", { name: `Arrange ${name}` }));
		const sheet = within(await at.screen.findByRole("dialog", { name }));
		await at.user.click(await sheet.findByRole("button", { name: item }));
	};
	await tap("Dot", "Move up");
	await has({ Pinned: "Dot Bob", ...FIRST });
	await tap("Dot", "Unpin");
	await has({ Pinned: "Bob", ...FIRST });
	await tap("Otto", "New section…");
	const field = await at.screen.findByRole("textbox", { name: "New section" });
	await waitFor(() => assert.equal(document.activeElement, field));
	await at.user.keyboard("Work{Enter}");
	await has({ Pinned: "Bob", Work: "Otto", [COORDINATORS]: "Ann" });
	await at.loaded();
});

it("keeps a hidden project's focus away from the coordinator fold", async () => {
	const { at, dot } = await world();
	for (const name of ["Pia", "Quin"]) await newCoordinator(at.team, name);
	await store(at, { pinned: [{ bot: dot.bot, project: dot.project }], sections: [], rest: [] });
	tree = {};
	draw(at);
	await at.loaded();
	assert.ok(document.querySelector("[data-rail-fold] button"));
	await pick(at, "Dot", "Unpin");
	await at.loaded();
	assert.ok(document.activeElement === linkOf("Ann"));
});

it("focuses the fold a coordinator went into", async () => {
	const { at } = await world();
	for (const name of ["Pia", "Quin", "Rex"]) await newCoordinator(at.team, name);
	draw(at);
	const fold = () => document.querySelector<HTMLElement>("[data-rail-fold] button");
	await waitFor(() => assert.ok(fold() !== null));
	await at.user.click(fold()!);
	await waitFor(() => assert.ok(rowOf("Rex") !== null));
	await pick(at, "Rex", "Pin");
	await waitFor(() => assert.ok(lists().Pinned === "Rex"));
	await at.loaded();
	await at.user.click(fold()!);
	await pick(at, "Rex", "Unpin");
	await waitFor(() => assert.ok(rowOf("Rex") === null));
	await at.loaded();
	assert.ok(fold());
	assert.ok(document.activeElement === fold());
});
