// The bots in the coding app's rail, on a page of a real browser with a real server: which rows there are, what each says, where
// a press leads, and that nothing is told of a place its reader can't open.
import assert from "node:assert/strict";
import { it } from "node:test";
import { BACKGROUND_CONTEXT as context, type SessionId, Workspace, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { MyPreferences } from "@earendil-works/pi-roam/v1/preferences";
import {
	type ComponentPage,
	type ComponentPageOptions,
	componentPage,
} from "@earendil-works/pi-roam/v1/testing/component";
import { useHeld } from "@earendil-works/pi-roam/v1/web";
import { type RailRow, SessionFrame } from "@earendil-works/pi-roam/v1/web/coding";
import { waitFor, within } from "@testing-library/dom";
import { AsksForMe, type BotId } from "../../contract.ts";
import { FailuresSeen } from "../../jobs/contract.ts";
import type { Step } from "../../jobs/store.ts";
import { jobKey } from "../../notices/contract.ts";
import { SIDE_PIECE } from "../../side/side.tsx";
import { clockOfPage } from "../../test/clock.ts";
import {
	allowOnRow,
	archivePlace,
	ask,
	askJob,
	askLeave,
	askLeaveAtProject,
	coordinatorProfileOf,
	editBot,
	editCoordinator,
	jobNow,
	newCoordinator,
	newJob,
	newProject,
	newSession,
	pauseBot,
	pauseCoordinator,
	profileOf,
	setSettings,
	shareBotAlone,
	stepJob,
} from "../../test/world.node.ts";
import { RAIL_ACTIONS } from "../../view/rail.tsx";
import { RailArrangement } from "../contract.ts";
import { Faces } from "../faces.ts";
import { BotsRail, RailWithToday } from "../rail.tsx";
import { PROJECT_ROWS } from "../tree.tsx";

const MINUTE = 60_000;
const closed = (outcome: "accepted" | "dropped"): Step => ({
	state: "closed",
	closed: { outcome, by: { kind: "plugin" }, note: "" },
});
const NO_TREE = { kind: "unavailable" } as const;
/** What the group takes of the rail's own model. */
const MODEL = { rootPath: [], state: { useSelected: () => false }, source: { useLevel: () => NO_TREE } } as never;

function draw(at: ComponentPage, root: WorkspaceId = at.team) {
	at.render(
		<section data-group="">
			<BotsRail model={MODEL} root={root} />
		</section>,
	);
}
type At = { readonly bot: BotId; readonly project: WorkspaceId };
/** Gives these bots a row whatever they do. */
const pin = (at: ComponentPage, ...bots: readonly At[]) =>
	at.host.root(async (ctx) => {
		const pinned = bots.map(({ bot, project }) => ({ bot, project }));
		const value = { pinned, sections: [], rest: [] };
		await (await ctx.get(MyPreferences, { key: RailArrangement.name })).set({ version: 1, value }, ctx);
	}, context);
const rowOf = (name: string) => document.querySelector<HTMLElement>(`[data-rail-bot="${name}"]`);
const lineOf = (name: string) => rowOf(name)?.querySelector("[data-rail-line]")?.textContent;
const says = (name: string, line: string | undefined) => waitFor(() => assert.equal(lineOf(name), line));
const linkOf = (name: string) =>
	rowOf(name)?.querySelector<HTMLAnchorElement>("a[data-rail-chat]")?.getAttribute("href");
const leadsTo = (name: string, id: string) =>
	waitFor(() => assert.ok(linkOf(name)?.includes(id), `${name} leads to ${linkOf(name)}`));
const names = () => [...document.querySelectorAll<HTMLElement>("[data-rail-bot]")].map((one) => one.dataset.railBot);

/** Team with the coordinator Otto, who has a session, and a project Shop whose bot is Mara. */
async function world(options: ComponentPageOptions = {}) {
	const at = await componentPage(options);
	const chat = await newSession(at.team, "Otto's");
	const otto = await newCoordinator(at.team, "Otto", [chat]);
	const shop = await newProject(at.team, "Shop");
	await editBot({ workspace: shop.project, bot: shop.bot }, { rev: 0, name: "Mara", role: "Keeper of the shop" });
	const by = { ...shop, asker: chat, coordinator: otto, coordinatorName: "Otto" };
	return { at, chat, otto, shop, by };
}
/** What none of the states looks like. */
const PICKED = { color: "#e44f67", shape: "cloud", expression: "curious", motion: "still" } as const;
/** The same, with Mara pinned. */
async function pinned(options?: ComponentPageOptions) {
	const made = await world(options);
	await pin(made.at, made.shop);
	return made;
}

it("takes no room where there is no bot", async () => {
	const at = await componentPage();
	await newSession(at.team, "Alone");
	draw(at);
	await at.loaded();
	assert.equal(document.querySelector("[data-group]")!.childElementCount, 0);
});

it("has the heading Bots over them, no link, once there is a bot", async () => {
	const at = await componentPage();
	await newSession(at.team, "Alone");
	draw(at);
	await at.loaded();
	assert.equal(at.screen.queryByRole("heading"), null);
	await newProject(at.team, "Shop");
	await at.loaded();
	assert.equal(at.screen.queryByRole("heading"), null, "its project's row shows it");
	await newCoordinator(at.team, "Otto");
	const heading = await at.screen.findByRole("heading", { name: "Bots" });
	assert.equal(heading.closest("a, button") ?? heading.querySelector("a, button"), null);
	await waitFor(() => assert.deepEqual(names(), ["Otto"]));
	assert.equal(at.screen.getAllByRole("heading").length, 1);
	assert.ok(heading.compareDocumentPosition(rowOf("Otto")!) & Node.DOCUMENT_POSITION_FOLLOWING);
});

it("has a pinned bot and the coordinators, those with the larger face, and no other bot", async () => {
	const { at } = await pinned();
	await newProject(at.team, "Atlas");
	draw(at);
	await waitFor(() => assert.deepEqual(names(), ["Mara", "Otto"]));
	await at.loaded();
	assert.deepEqual(names(), ["Mara", "Otto"]);
	assert.equal(at.screen.queryByText(/Bots of projects/), null);
	const size = (name: string) => rowOf(name)!.querySelector("[data-bot-avatar]")!.getBoundingClientRect().width;
	assert.ok(size("Otto") > size("Mara"));
});

it("says a bot's project beside its name where the two differ", async () => {
	const { at, shop } = await world();
	await pin(at, shop, await newProject(at.team, "Atlas"));
	draw(at);
	const nameOf = (name: string) => rowOf(name)?.querySelector<HTMLElement>("[data-rail-chat] [title]")?.textContent;
	await waitFor(() => assert.deepEqual(["Mara", "Atlas", "Otto"].map(nameOf), ["Mara · Shop", "Atlas", "Otto"]));
});

it("cuts a long bot name off so that its project stays readable", async () => {
	const { at, shop } = await pinned();
	const name = "Looks after every customer and follows each order in the country";
	await editBot({ workspace: shop.project, bot: shop.bot }, { rev: 1, name });
	at.render(
		<section style={{ inlineSize: "18rem" }}>
			<BotsRail model={MODEL} root={at.team} />
		</section>,
	);
	const project = await at.screen.findByText("· Shop");
	const whole = project.closest("[title]")!;
	assert.equal(whole.textContent, `${name} · Shop`);
	assert.ok(
		project.getBoundingClientRect().right <= whole.getBoundingClientRect().right + 1,
		"its project is in sight",
	);
	assert.ok(project.scrollWidth <= project.clientWidth + 1, "and whole");
	const cut = whole.firstElementChild!;
	assert.ok(cut.scrollWidth > cut.clientWidth, "the name gives way");
	assert.equal(getComputedStyle(cut).textOverflow, "ellipsis");
});

it("says of a project's bot the first that is true: needs you, failed, paused, works, last done, its role", async () => {
	const { at, by, shop } = await pinned();
	draw(at);
	await says("Mara", "Keeper of the shop");
	await newJob(by, "Old prices", closed("accepted"), 5 * MINUTE);
	await newJob(by, "Not wanted", closed("dropped"));
	await says("Mara", "Last done: Old prices");
	await setSettings({ paused: true });
	await says("Mara", "Paused");
	await setSettings({ paused: false });
	const job = await newJob(by, "Fix the total", { state: "running" }, 5 * MINUTE);
	await says("Mara", "Working on Fix the total");
	// The page's clock goes by the minute.
	assert.match(rowOf("Mara")!.querySelector("[data-rail-time]")!.textContent!, /^[45]m$/);
	await setSettings({ paused: true });
	await says("Mara", "Paused · Working on Fix the total");
	await setSettings({ paused: false });
	const cart = await newSession(shop.project, "Fix the cart");
	await ask(cart, "Which cart?");
	await says("Mara", "Needs you: Fix the cart");
	await leadsTo("Mara", cart);
	await stepJob(job, { state: "failed", why: "run-failed" });
	await says("Otto", "1 job failed");
	await says("Mara", "Needs you: Fix the cart");
	const marked = () => [...document.querySelectorAll("[data-needs]")].map(({ textContent }) => textContent);
	assert.deepEqual(marked(), ["Needs you: Fix the cart", "1 job failed"], "they stand out");
	const waits = document.querySelectorAll("[data-rail-waits]");
	assert.deepEqual(
		[...waits].map((one) => [one.textContent, one.getAttribute("aria-label")]),
		[["2", "2 waiting for you"]],
	);
	assert.ok(rowOf("Otto")!.contains(waits[0]!));
});

const faceOf = (at: Element | null | undefined) =>
	at?.querySelector<SVGElement>("[data-bot-avatar]")?.getAttribute("data-expression");

it("shows in every face what the words beside it say, small and large, and keeps the look that was picked", async () => {
	const { at, by, chat, otto, shop } = await world();
	const look = PICKED;
	await editBot({ workspace: shop.project, bot: shop.bot }, { rev: 1, look });
	await editCoordinator(at.team, otto, { rev: 0, role: "Looks after all", look });
	await pin(at, shop);
	drawWithTree(at, [shop]);
	const shows = async (face: string, mara: string, tree: string, ottos: string) => {
		await waitFor(() =>
			assert.deepEqual(
				[lineOf("Mara"), treeOf("Shop").querySelector("[data-rail-says]")?.textContent, lineOf("Otto")],
				[mara, tree, ottos],
			),
		);
		const faces = [rowOf("Mara"), treeOf("Shop"), rowOf("Otto")].map(faceOf);
		assert.deepEqual(faces, [face, face, face], mara);
	};
	await shows("curious", "Keeper of the shop", "Mara", "Looks after all");
	const job = await newJob(by, "Fix the total", { state: "running" });
	await shows("focused", "Working on Fix the total", "Working", "1 job at work");
	await pauseBot({ workspace: shop.project, bot: shop.bot });
	await pauseCoordinator(at.team, otto);
	await shows("sleepy", "Paused · Working on Fix the total", "Paused", "Paused · 1 job at work");
	await stepJob(job, { state: "failed", why: "run-failed" });
	await shows("sad", "Failed: Fix the total", "Failed", "1 job failed");
	await ask(await newSession(shop.project, "Fix the cart"), "Which cart?");
	await ask(chat, "Which one?");
	await shows("surprised", "Needs you: Fix the cart", "Needs you", "Needs you: Otto's");
	for (const face of document.querySelectorAll("[data-bot-avatar]")) assert.equal(face.ariaHidden, "true");
	const stored = [
		await profileOf({ workspace: shop.project, bot: shop.bot }),
		await coordinatorProfileOf(at.team, otto),
	];
	assert.deepEqual(
		stored.map((one) => one.look),
		[look, look],
	);
});

it("is glad for about 4 seconds of a job done before the reader's eyes, and never again of that one", async () => {
	const { at, by, shop } = await pinned();
	await editBot({ workspace: shop.project, bot: shop.bot }, { rev: 1, look: PICKED });
	await newJob(by, "Old prices", closed("accepted"));
	const job = await newJob(by, "Fix the total", { state: "reported" });
	drawWithTree(at, [shop]);
	await says("Mara", "Needs you: Fix the total");
	await stepJob(job, closed("accepted"));
	await says("Mara", "Just done: Fix the total");
	const since = performance.now();
	assert.deepEqual([rowOf("Mara"), treeOf("Shop"), rowOf("Otto")].map(faceOf), ["happy", "happy", "happy"]);
	assert.equal(treeOf("Shop").querySelector("[data-rail-says]")?.textContent, "Just done");
	assert.equal(lineOf("Otto"), "Just done: Fix the total");
	await waitFor(() => assert.equal(lineOf("Mara"), "Last done: Fix the total"), { timeout: 8_000 });
	const lasted = performance.now() - since;
	assert.ok(lasted > 3_000 && lasted < 6_000, `${lasted} ms`);
	assert.equal(faceOf(rowOf("Mara")), "curious");
	// As a page that is loaded again: nothing of the one before is left.
	const seen: unknown[] = [];
	at.render(<div />);
	await at.loaded();
	const watch = new MutationObserver(() => seen.push(lineOf("Mara")));
	watch.observe(document.body, { subtree: true, childList: true, characterData: true });
	draw(at);
	await says("Mara", "Last done: Fix the total");
	await at.loaded();
	watch.disconnect();
	assert.ok(!seen.some((line) => String(line).startsWith("Just done")), String(seen));
	const dropped = await newJob(by, "Not wanted", { state: "reported" });
	await says("Mara", "Needs you: Not wanted");
	await stepJob(dropped, closed("dropped"));
	await says("Mara", "Last done: Fix the total");
});

it("is sad of a job that failed until it is closed, sent back or looked at, and again when it fails again", async () => {
	const { at, by, shop } = await pinned();
	await editBot({ workspace: shop.project, bot: shop.bot }, { rev: 1, look: PICKED });
	const failed = { state: "failed", why: "run-failed" } as const;
	const first = await newJob(by, "Fix the total", failed);
	draw(at);
	await says("Mara", "Failed: Fix the total");
	assert.equal(faceOf(rowOf("Mara")), "sad");
	await stepJob(first, closed("dropped"));
	await says("Mara", "Keeper of the shop");
	assert.equal(faceOf(rowOf("Mara")), "curious");
	const second = await newJob(by, "Fix the cart", failed);
	await says("Mara", "Failed: Fix the cart");
	await stepJob(second, { state: "running" });
	await says("Mara", "Working on Fix the cart");
	await stepJob(second, failed);
	await says("Mara", "Failed: Fix the cart");
	const lookAt = async () => {
		const { changedAt } = await jobNow(second);
		await at.host.root(async (ctx) => {
			const held = await ctx.get(MyPreferences, { key: FailuresSeen.name });
			await held.set({ version: 1, value: [jobKey({ id: second, changedAt })] }, ctx);
		}, context);
	};
	await lookAt();
	await says("Mara", "Needs you: Fix the cart");
	assert.equal(faceOf(rowOf("Mara")), "surprised", "it still waits for a decision");
	await stepJob(second, { state: "running" });
	await says("Mara", "Working on Fix the cart");
	await stepJob(second, failed);
	await says("Mara", "Failed: Fix the cart");
});

it("never looks at rest while a job goes from one step to the next", async () => {
	const { at, by, shop } = await pinned();
	await editBot({ workspace: shop.project, bot: shop.bot }, { rev: 1, look: PICKED });
	const job = await newJob(by, "Fix the total", { state: "running" });
	draw(at);
	await says("Mara", "Working on Fix the total");
	await says("Otto", "1 job at work");
	const seen: string[] = [];
	const watch = new MutationObserver(() =>
		seen.push(...["Mara", "Otto"].map((name) => `${lineOf(name)} ${faceOf(rowOf(name))}`)),
	);
	watch.observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true });
	await stepJob(job, { state: "reported" });
	await says("Mara", "Needs you: Fix the total");
	await says("Otto", "1 job needs you");
	await stepJob(job, { state: "running" });
	await says("Mara", "Working on Fix the total");
	await stepJob(job, { state: "failed", why: "run-failed" });
	await says("Mara", "Failed: Fix the total");
	await says("Otto", "1 job failed");
	await stepJob(job, { state: "running" });
	await says("Mara", "Working on Fix the total");
	await stepJob(job, { state: "waiting" });
	await says("Mara", "Needs you: Fix the total");
	await stepJob(job, closed("accepted"));
	await says("Mara", "Just done: Fix the total");
	watch.disconnect();
	assert.deepEqual(
		seen.filter((line) => /Keeper|undefined|Waits|waits|Last done/.test(line)),
		[],
	);
});

it("says of a bot that is paused or failed nothing until it is known whether it needs its reader", async () => {
	const { at, by, shop, otto } = await pinned();
	await pauseBot({ workspace: shop.project, bot: shop.bot });
	await pauseCoordinator(at.team, otto);
	await newJob(by, "Fix the total", { state: "failed", why: "run-failed" });
	await ask(await newSession(shop.project, "Fix the cart"), "Which cart?");
	const seen: unknown[] = [];
	const told = () => [lineOf("Mara"), lineOf("Otto"), treeOf("Shop").querySelector("[data-rail-says]")?.textContent];
	const watch = new MutationObserver(() => document.querySelector("[data-tree]") && seen.push(...told()));
	watch.observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true });
	const open = at.calls.hold(AsksForMe, "open");
	drawWithTree(at, [shop]);
	await open.made;
	await waitFor(() => assert.ok(rowOf("Mara") && treeOf("Shop").querySelector("[data-bot-avatar]")));
	// The page may ask again meanwhile, and that isn't held: from then on all is known.
	await new Promise((done) => setTimeout(done, 300));
	open.release();
	await says("Mara", "Needs you: Fix the cart");
	await says("Otto", "1 job failed");
	watch.disconnect();
	assert.deepEqual(
		seen.filter((line) => /^(Paused|Failed)/.test(String(line))),
		[],
	);
});

it("lets go of a job that is over also while others change without a pause", async () => {
	const { at, by } = await pinned();
	const atlas = await newProject(at.team, "Atlas");
	const job = await newJob(by, "Fix the total", { state: "running" });
	const other = await newJob({ ...by, ...atlas }, "Count", { state: "running" });
	draw(at);
	await says("Mara", "Working on Fix the total");
	await at.loaded();
	const since = performance.now();
	await stepJob(job, closed("dropped"));
	for (let n = 0; lineOf("Mara") !== "Keeper of the shop"; n++) {
		assert.ok(performance.now() - since < 3_000, "it is still told of");
		await stepJob(other, { state: n % 2 === 0 ? "reported" : "running" });
		await new Promise((done) => setTimeout(done, 50));
	}
});

it("says what was last done for 24 hours, also on a page that stays open", async () => {
	const { at, by } = await pinned();
	await newJob(by, "Old prices", closed("accepted"), 23 * 60 * MINUTE);
	const later = clockOfPage();
	draw(at);
	await says("Mara", "Last done: Old prices");
	later(60 * MINUTE);
	await says("Mara", "Keeper of the shop");
});

it("says that a session works, by its name, where no job does", async () => {
	const { at, shop } = await pinned();
	const row = (await newSession(shop.project, "Fix the cart")) as unknown as WorkspaceId;
	draw(at);
	await says("Mara", "Keeper of the shop");
	await at.things.setFacts({ row, kind: "pi.sessions.session", attention: "working", summary: undefined } as never);
	await says("Mara", "Working on Fix the cart");
	assert.ok(rowOf("Mara")!.querySelector("[data-rail-time]") === null, "since when isn't known");
});

it("says of a coordinator what is true of it, and names nothing it isn't doing", async () => {
	const { at, by, chat, otto } = await world();
	draw(at);
	await says("Otto", undefined);
	await editCoordinator(at.team, otto, { rev: 0, role: "Looks after all" });
	await says("Otto", "Looks after all");
	await pauseCoordinator(at.team, otto);
	await says("Otto", "Paused");
	await newJob(by, "Fix the total", { state: "running" });
	await says("Otto", "Paused · 1 job at work");
	await pauseCoordinator(at.team, otto, false);
	await says("Otto", "1 job at work");
	await ask(chat, "Which one?");
	await says("Otto", "Needs you: Otto's");
});

it("opens the coordinator's session: the one picked in the door, else its first, and starts one where it has none", async () => {
	const { at, chat } = await world();
	await newCoordinator(at.team, "Ann");
	draw(at);
	await leadsTo("Otto", chat);
	await says("Ann", "Press to start a chat");
	assert.equal(linkOf("Ann"), undefined);
	await at.loaded();
	await at.user.click(rowOf("Ann")!.querySelector("[data-rail-chat]")!);
	await waitFor(() => assert.match(linkOf("Ann") ?? "", /\/w\//));
	assert.doesNotMatch(linkOf("Ann")!, /beowulf\.bots/);
});

it("starts another chat once the one it started was archived, and one alone however often it is pressed", async () => {
	const { at } = await world();
	await newCoordinator(at.team, "Ann");
	draw(at);
	const made = () => at.calls.log.filter(({ method }) => method === "makeWorkspace").length;
	const press = async () => {
		await says("Ann", "Press to start a chat");
		await at.loaded();
		const row = rowOf("Ann")!.querySelector<HTMLElement>("[data-rail-chat]")!;
		row.click();
		await new Promise((resolve) => setTimeout(resolve));
		row.click();
		await waitFor(() => assert.match(linkOf("Ann") ?? "", /\/w\//));
		await at.loaded();
		return linkOf("Ann")!;
	};
	const first = await press();
	assert.equal(made(), 1);
	const session = decodeURIComponent(first.split("?")[0]!.split("/").filter(Boolean).at(-1)!) as WorkspaceId;
	await archivePlace(at.team, session);
	assert.notEqual(await press(), first);
	assert.equal(made(), 2);
});

it("opens the project bot's last active session, and where there is none the project, to start one", async () => {
	const { at, shop } = await pinned();
	draw(at);
	await leadsTo("Mara", shop.project);
	const touch = (session: SessionId, touchedAt: number) =>
		at.things.setFacts({ row: session, kind: "pi.sessions.session", touchedAt } as never);
	const first = await newSession(shop.project, "First");
	const second = await newSession(shop.project, "Second");
	await touch(first, Date.now() + MINUTE);
	await leadsTo("Mara", first);
	await touch(second, Date.now() + 2 * MINUTE);
	await leadsTo("Mara", second);
});

it("marks the bot whose chat is open by a bar and its name, without the fill of the rail's own row", async () => {
	const { at, chat } = await pinned();
	const model = {
		...(MODEL as object),
		state: { useSelected: ({ workspace }: { workspace: string }) => workspace === chat },
	} as never;
	at.render(<BotsRail model={model} root={at.team} />);
	const link = (name: string) => rowOf(name)!.querySelector<HTMLElement>("[data-rail-chat]")!;
	const weight = (name: string) => Number(getComputedStyle(link(name).querySelector("[title]")!).fontWeight);
	await leadsTo("Otto", chat);
	await says("Mara", "Keeper of the shop");
	assert.ok(weight("Otto") > weight("Mara"), `${weight("Otto")} and ${weight("Mara")}`);
	const bar = (name: string) => getComputedStyle(link(name).parentElement!, "::before");
	assert.equal(bar("Otto").width, "3px");
	assert.notEqual(bar("Otto").backgroundColor, "rgba(0, 0, 0, 0)");
	assert.equal(bar("Mara").content, "none");
	assert.equal(document.querySelector("[aria-current]"), null);
	assert.equal(link("Otto").getAttribute("aria-description"), "Open now");
	assert.equal(link("Mara").getAttribute("aria-description"), null);
	assert.equal(getComputedStyle(link("Otto").parentElement!).backgroundColor, "rgba(0, 0, 0, 0)");
});

it("leads a job without a session its reader can open to the view beside the bot's chat", async () => {
	const { at, by, shop } = await pinned();
	const other = await newSession(shop.project, "Something else");
	draw(at);
	await leadsTo("Mara", other);
	const beside = () => {
		assert.ok(linkOf("Mara")!.includes(other));
		assert.ok(linkOf("Mara")!.includes(SIDE_PIECE.map(encodeURIComponent).join("/")), linkOf("Mara")!);
	};
	const job = await newJob(by, "Fix the total", { state: "opening" });
	await says("Mara", "Opening Fix the total");
	beside();
	await stepJob(job, { state: "failed", why: "run-failed" });
	await says("Mara", "Failed: Fix the total");
	beside();
	const own = await newSession(shop.project, "Fix the total");
	await stepJob(job, { state: "failed", why: "run-failed", session: own });
	await leadsTo("Mara", own);
});

it("leads a request to open a job to where it is answered", async () => {
	const { at, by } = await world();
	const request = await askJob(by, "Fix the total");
	draw(at);
	await says("Mara", "Needs you");
	await leadsTo("Mara", request);
});

it("has a bot once, also while it works for a coordinator, whose row counts its jobs", async () => {
	const { at, by, chat } = await world();
	const session = await newSession(by.project, "Fix the total");
	await newJob(by, "Fix the total", { state: "running", session, openedAt: Date.now() - 7 * MINUTE } as Step);
	draw(at);
	await says("Mara", "Working on Fix the total");
	await says("Otto", "1 job at work");
	await leadsTo("Mara", session);
	assert.match(rowOf("Mara")!.querySelector("[data-rail-time]")!.textContent!, /[67]m$/);
	assert.equal(at.screen.getAllByText("Mara").length, 1);
	assert.equal(at.screen.getAllByText(/Fix the total/).length, 1);
	const row = chat as unknown as WorkspaceId;
	await at.things.setFacts({ row, kind: "pi.sessions.session", attention: "working", summary: undefined } as never);
	await waitFor(() => assert.ok(rowOf("Otto")!.querySelector("[data-bot-avatar][data-working]") !== null));
	assert.equal(lineOf("Otto"), "1 job at work", "also while it works itself");
});

for (const viewport of [
	{ width: 1280, height: 900, phone: false },
	{ width: 390, height: 844, phone: true },
])
	it(`names every job a coordinator's row counts beside its chat, one press from there, at ${viewport.width}`, async () => {
		const { at, chat, by } = await world({ viewport });
		const blog = await newProject(at.team, "Blog");
		for (const title of ["Job one", "Job two"]) await newJob(by, title, { state: "running" });
		await newJob(by, "Job that failed", { state: "failed", why: "run-failed" });
		await newJob({ ...by, ...blog }, "Job of Blog", { state: "running" });
		await newJob({ ...by, ...blog }, "Job that waits", { state: "waiting" });
		draw(at);
		await says("Mara", "Failed: Job that failed");
		await says("Otto", "1 job needs you");
		// From here Mara has no row.
		draw(at, blog.project);
		await waitFor(() => assert.deepEqual(names(), ["Otto", "Blog"]));
		await says("Otto", "1 job needs you");
		assert.equal(rowOf("Otto")!.querySelector("[data-rail-waits]")!.textContent, "2");
		await leadsTo("Otto", chat);
		at.render(<SessionFrame session={chat} />);
		const face = await at.screen.findByRole("button", { name: "Show Otto beside the chat" });
		await at.loaded();
		await at.user.click(face);
		const jobIn = async (part: string, title: string) => {
			const side = within(await waitFor(() => document.querySelector<HTMLElement>("[data-bot-side]")!));
			const section = within(await side.findByRole("region", { name: part }));
			const job = (await section.findByText(title)).closest("li")!;
			job.scrollIntoView();
			assert.ok(job.checkVisibility(), title);
			return within(job);
		};
		for (const title of ["Job one", "Job two", "Job of Blog"]) {
			const job = await jobIn("Running", title);
			for (const name of ["Stop", "Details"]) job.getByRole("button", { name });
		}
		await jobIn("Needs you", "Job that waits");
		const failed = await jobIn("Needs you", "Job that failed");
		failed.getByRole("button", { name: "Accept" });
		await at.user.click(failed.getByRole("button", { name: "Details" }));
		draw(at);
		await says("Mara", "Needs you: Job that failed");
		await says("Otto", "2 jobs need you");
	});

it("says of a job that it waits, not that it is worked on", async () => {
	const { at, by } = await world({ as: "viewer" });
	const job = await newJob(by, "Fix the total", { state: "waiting" });
	draw(at);
	await says("Mara", "Waits for a person: Fix the total");
	await stepJob(job, { state: "running" });
	await says("Mara", "Working on Fix the total");
});

it("says of a job that was stopped or dropped that it is stopping, until all of it has ended", async () => {
	const { at, by } = await world();
	const session = await newSession(by.project, "Fix the total");
	const row = session as unknown as WorkspaceId;
	await at.things.setFacts({ row, kind: "pi.sessions.session", attention: "working", summary: undefined } as never);
	const job = await newJob(by, "Fix the total", { state: "running", session });
	draw(at);
	await says("Mara", "Working on Fix the total");
	await stepJob(job, { state: "stopping", why: "run-stopped", stopAt: Date.now() } as Step);
	await says("Mara", "Stopping Fix the total");
	await says("Otto", "1 job stopping");
	await newJob(by, "Fix the cart", { state: "running" });
	await says("Otto", "1 job at work, 1 job stopping");
});

it("has a row for a bot that has a job no row in the tree tells of, until it is done", async () => {
	const { at, by } = await world();
	await newProject(at.team, "A");
	const job = await newJob({ ...by, ...(await newProject(at.team, "Z")) }, "Fix Z", { state: "running" });
	draw(at);
	await waitFor(() => assert.deepEqual(names(), ["Otto", "Z"]));
	await stepJob(job, closed("accepted"));
	await waitFor(() => assert.deepEqual(names(), ["Otto"]));
});

/** The group, and below it the rows the tree has of these projects. */
function drawWithTree(
	at: ComponentPage,
	projects: readonly { project: WorkspaceId; projectName: string }[],
	kind: "present" | "inert" = "present",
) {
	const { icon: Icon, line: Line } = PROJECT_ROWS;
	at.render(
		<>
			<BotsRail model={MODEL} root={at.team} />
			{projects.map(({ project, projectName }) => {
				const row = { ...rowIn(project, kind), name: projectName } as RailRow;
				return (
					<div data-tree={projectName} key={project}>
						{Icon && <Icon row={row} />}
						{Line && <Line row={row} />}
					</div>
				);
			})}
		</>,
	);
}
const rowIn = (workspace: WorkspaceId, kind = "present") =>
	({ kind: "workspace", workspace, workspaceKind: Project.name, presence: { kind } }) as RailRow;
const treeOf = (name: string) => document.querySelector<HTMLElement>(`[data-tree="${name}"]`)!;
const treeSays = (name: string, word: string | undefined) =>
	waitFor(() => assert.equal(treeOf(name).querySelector("[data-rail-says]")?.textContent, word));

it("keeps focus on a pinned chat as Today arrives", async () => {
	const { at } = await pinned();
	const show = (ready: boolean) =>
		at.render(<RailWithToday model={MODEL} root={at.team} today={ready ? { running: [], done: [] } : undefined} />);
	show(false);
	await at.loaded();
	const target = rowOf("Mara")!.querySelector<HTMLElement>("[data-rail-chat]")!;
	assert.ok(!target.hasAttribute("href"));
	target.focus();
	show(true);
	await at.loaded();
	assert.ok(linkOf("Mara"));
	assert.ok(document.activeElement === rowOf("Mara")!.querySelector("[data-rail-chat]"));
});

it("shows a failed job once while Today is loading", async () => {
	const { at, by, shop, chat } = await world();
	await newJob(by, "Fix the total", { state: "failed", why: "run-failed" });
	const { icon: Icon, line: Line } = PROJECT_ROWS;
	const row = rowIn(shop.project);
	at.render(
		<>
			<RailWithToday model={MODEL} root={at.team} today={undefined} />
			<div data-tree="Shop">
				{Icon && <Icon row={row} />}
				{Line && <Line row={row} />}
			</div>
		</>,
	);
	await at.loaded();
	assert.equal(treeOf("Shop").querySelector("[data-rail-says]")?.textContent, "Failed");
	assert.deepEqual(names(), ["Otto"]);
	const [place, to] = await opens(shop.project);
	assert.deepEqual([place.workspace, to?.piece], [chat, SIDE_PIECE]);
});

it("says nothing of a bot at rest while Today is loading, for it may be at work", async () => {
	const { at, by, shop } = await world();
	await newJob(by, "Fix the total", { state: "running" });
	const { icon: Icon, line: Line } = PROJECT_ROWS;
	const row = rowIn(shop.project);
	at.render(
		<>
			<RailWithToday model={MODEL} root={at.team} today={undefined} />
			<div data-tree="Shop">
				{Icon && <Icon row={row} />}
				{Line && <Line row={row} />}
			</div>
		</>,
	);
	await waitFor(() => assert.ok(treeOf("Shop").querySelector("[data-bot-avatar]")));
	await at.loaded();
	assert.equal(treeOf("Shop").querySelector("[title]")!.getAttribute("title"), "Mara");
});

it("shows in a project's own row its bot's face and in a word how it is", async () => {
	const { at, by, shop } = await world();
	const atlas = await newProject(at.team, "Atlas");
	drawWithTree(at, [shop, atlas]);
	await treeSays("Shop", "Mara");
	await treeSays("Atlas", undefined);
	await waitFor(() =>
		assert.equal(treeOf("Shop").querySelector("[title]")!.getAttribute("title"), "Mara: Keeper of the shop"),
	);
	assert.ok(treeOf("Atlas").querySelector("[data-bot-avatar]") !== null);
	await pauseBot({ workspace: shop.project, bot: shop.bot });
	await treeSays("Shop", "Paused");
	const job = await newJob(by, "Fix the total", { state: "running" });
	const whole = () => treeOf("Shop").querySelector("[title]")!.getAttribute("title");
	await waitFor(() => assert.equal(whole(), "Mara: Paused · Working on Fix the total"));
	await pauseBot({ workspace: shop.project, bot: shop.bot }, false);
	await treeSays("Shop", "Working");
	assert.equal(whole(), "Mara: Working on Fix the total");
	await waitFor(() => assert.deepEqual(names(), ["Otto"], "its row in the tree tells of it"));
	await stepJob(job, { state: "failed", why: "run-failed" });
	await treeSays("Shop", "Failed");
	await at.loaded();
	assert.deepEqual(names(), ["Otto"], "it says so itself");
	await setSettings({ paused: true });
	await treeSays("Atlas", "Paused");
	await setSettings({ paused: false });
	await treeSays("Atlas", undefined);
	const row = (await newSession(atlas.project, "Look")) as unknown as WorkspaceId;
	await at.things.setFacts({ row, kind: "pi.sessions.session", attention: "working", summary: undefined } as never);
	await treeSays("Atlas", "Working");
});

it("is in Vietnamese too", async () => {
	const { at, by, shop } = await world({ language: "vi", expectErrors: "most texts here have no Vietnamese" });
	await newJob(by, "Fix the total", { state: "failed", why: "run-failed" });
	drawWithTree(at, [shop]);
	await treeSays("Shop", "Thất bại");
	drawWithTree(at, []);
	await says("Mara", "Thất bại: Fix the total");
	at.screen.getByRole("list", { name: "Bot không có dòng bên dưới" });
});

it("has a bot at work above while its project's row is folded away", async () => {
	const { at, by, shop } = await world();
	await newJob(by, "Fix the total", { state: "running" });
	drawWithTree(at, [shop]);
	await treeSays("Shop", "Working");
	await waitFor(() => assert.deepEqual(names(), ["Otto"]));
	drawWithTree(at, []);
	await waitFor(() => assert.deepEqual(names(), ["Otto", "Mara"]));
	await says("Mara", "Working on Fix the total");
});

it("has a bot that needs its reader above exactly while no row in the tree says so", async () => {
	const { at, shop } = await world();
	await ask(await newSession(shop.project, "Fix the cart"), "Which?");
	drawWithTree(at, [shop]);
	await treeSays("Shop", "Needs you");
	await waitFor(() => assert.deepEqual(names(), ["Otto"]));
	drawWithTree(at, []);
	await waitFor(() => assert.deepEqual(names(), ["Otto", "Mara"], "folded away"));
	await says("Mara", "Needs you: Fix the cart");
	drawWithTree(at, [shop]);
	await waitFor(() => assert.deepEqual(names(), ["Otto"]));
	// On the way to a place the reader is in: such a row has no words.
	drawWithTree(at, [shop], "inert");
	await waitFor(() => assert.deepEqual(names(), ["Otto", "Mara"]));
});

it("has a bot above whose project its reader can't open, which has no menu in the tree", async () => {
	const { at, shop } = await world({ as: "viewer" });
	await newProject(at.team, "Atlas");
	await shareBotAlone(shop, at.person);
	drawWithTree(at, [shop], "inert");
	await waitFor(() => assert.deepEqual(names(), ["Otto", "Mara"]));
	await says("Mara", "Keeper of the shop");
	assert.ok(treeOf("Shop").querySelector("[data-bot-avatar]") === null, "once alone");
	await pin(at, shop);
	await waitFor(() => assert.deepEqual(names(), ["Mara", "Otto"]));
});

it("has the bot above where the rail is its project's own, which has no row there", async () => {
	const { at, shop } = await world();
	draw(at, shop.project);
	await waitFor(() => assert.ok(names().includes("Mara")));
	await says("Mara", "Keeper of the shop");
	await ask(await newSession(shop.project, "Fix the cart"), "Which?");
	await says("Mara", "Needs you: Fix the cart");
	assert.equal(names().filter((name) => name === "Mara").length, 1);
});

it("says in the row of a guest's project that a session works there", async () => {
	const { at, shop } = await world({ as: "outsider" });
	const party = { kind: "person", person: at.person } as const;
	const by = { kind: "plugin", plugin: "test" } as const;
	const role = { workspace: shop.project, party, role: "viewer", source: { kind: "manual" }, by } as const;
	await at.things.setRole(role as never);
	drawWithTree(at, [shop]);
	await treeSays("Shop", "Mara");
	const row = (await newSession(shop.project, "Look")) as unknown as WorkspaceId;
	await at.things.setFacts({ row, kind: "pi.sessions.session", attention: "working", summary: undefined } as never);
	await treeSays("Shop", "Working");
	assert.deepEqual(names(), []);
});

it("tells who can't open a bot's project not that all work there is stopped", async () => {
	const { at, shop } = await world({ as: "viewer" });
	const atlas = await newProject(at.team, "Atlas");
	await shareBotAlone(shop, at.person);
	await setSettings({ paused: true });
	const Told = () => {
		const hold = useHeld(Faces, {}, ["faces"] as const);
		const faces = hold.kind === "ready" ? hold.held.data.faces : [];
		return <output>{faces.map(({ project, paused }) => `${project} ${paused}`).join()}</output>;
	};
	at.render(<Told />);
	const told = () => document.querySelector("output")!.textContent!;
	await waitFor(() => assert.ok(told().includes(`${atlas.project} true`)));
	assert.ok(told().includes(`${shop.project} false`), told());
});

const itemsOf = (row: RailRow) => RAIL_ACTIONS.filter((one) => one.appliesTo!(row));
/** What the item of a project's menu opens. */
async function opens(project: WorkspaceId) {
	const opened: unknown[] = [];
	const chat = itemsOf(rowIn(project)).find(({ id }) => id.endsWith("open-chat"))!;
	await chat.run(rowIn(project), context, { open: (...to) => void opened.push(...to) });
	return opened as [{ workspace: string }, { piece?: readonly string[] }];
}

it("settles superseded chat requests and cancels on unmount", async () => {
	const { at, shop } = await world();
	drawWithTree(at, [shop]);
	await treeSays("Shop", "Mara");
	const answered: unknown[] = [];
	for (let i = 0; i < 2; i++) void opens(shop.project).then((result) => answered.push(result));
	at.render(<div />);
	await at.loaded();
	assert.deepEqual(answered, [[], []]);
});

it("opens from a project's menu its bot's chat, and what waits there", async () => {
	const { at, by, shop } = await world();
	const atlas = await newProject(at.team, "Atlas");
	const ids = () => itemsOf(rowIn(shop.project)).map(({ id }) => id.split(".").at(-1));
	assert.deepEqual(ids(), ["open-bot"]);
	drawWithTree(at, [shop, atlas]);
	await waitFor(() => assert.deepEqual(ids(), ["open-chat", "open-bot", "arrange-bot"]));
	assert.deepEqual(itemsOf(rowIn(shop.project, "inert")), []);
	assert.deepEqual(itemsOf(rowIn(at.team)).length, 1, "no bot");
	const [start] = await opens(shop.project);
	assert.equal(start.workspace, shop.project);
	const first = await newSession(shop.project, "First");
	await waitFor(async () => assert.equal((await opens(shop.project))[0].workspace, first));
	assert.equal((await opens(atlas.project))[0].workspace, atlas.project);
	const cart = await newSession(shop.project, "Fix the cart");
	const touched = { row: first, kind: "pi.sessions.session", touchedAt: Date.now() + MINUTE };
	await at.things.setFacts(touched as never);
	await ask(cart, "Which cart?");
	await treeSays("Shop", "Needs you");
	assert.equal((await opens(shop.project))[0].workspace, cart);
	const request = await askJob({ ...by, ...atlas }, "Fix the total");
	await treeSays("Atlas", "Needs you");
	const [place, to] = await opens(atlas.project);
	assert.deepEqual([place.workspace, to.piece], [atlas.project, ["~inbox", request]]);
});

/** What the item answered so far; undefined while it waits. */
function opening(project: WorkspaceId) {
	const asked: { now?: Awaited<ReturnType<typeof opens>> } = {};
	void opens(project).then((opened) => {
		asked.now = opened;
	});
	return asked;
}
const waitsOf = (name: string) => rowOf(name)?.querySelector("[data-rail-waits]")?.textContent;

it("waits for the place of a session that asks before it opens another job's", async () => {
	const { at, by, shop } = await pinned();
	const works = await newSession(shop.project, "Job one");
	const asks = await newSession(shop.project, "Job two");
	await newJob(by, "Job one", { state: "running", session: works });
	drawWithTree(at, [shop]);
	await treeSays("Shop", "Working");
	await leadsTo("Mara", works);
	await at.loaded();
	at.frames.gate(asks);
	await ask(asks, "Which cart?");
	await waitFor(() => assert.equal(waitsOf("Otto"), "1"));
	const asked = opening(shop.project);
	await waitFor(() => assert.ok(at.frames.held().length > 0));
	await new Promise((resolve) => setTimeout(resolve, 300));
	assert.equal(asked.now, undefined, "the job at work isn't what waits");
	assert.equal(linkOf("Mara"), null);
	assert.equal(lineOf("Mara"), "Working on Job one", "its words stay meanwhile");
	at.frames.release();
	await waitFor(() => assert.equal(asked.now?.[0].workspace, asks));
	await leadsTo("Mara", asks);
});

it("opens the job at work where the session that asks can't be read", async () => {
	const { at, by, shop } = await pinned();
	const works = await newSession(shop.project, "Job one");
	const asks = await newSession(shop.project, "Job two");
	await newJob(by, "Job one", { state: "running", session: works });
	drawWithTree(at, [shop]);
	await leadsTo("Mara", works);
	await at.loaded();
	at.calls.refuseHolds(Workspace, "It can't be read.");
	await ask(asks, "Which cart?");
	await waitFor(() => assert.equal(waitsOf("Otto"), "1"));
	assert.equal((await opens(shop.project))[0].workspace, works);
	await leadsTo("Mara", works);
});

it("opens a waiting job's request where it was raised: in its session, else in the project's Inbox", async () => {
	const { at, by, shop } = await pinned();
	const atlas = await newProject(at.team, "Atlas");
	const inSession = await newSession(shop.project, "Fix the total");
	const alone = await newSession(atlas.project, "Fix the map");
	const running = (session: SessionId) => ({ state: "running", session, openedAt: Date.now() }) as Step;
	const first = await newJob(by, "Fix the total", running(inSession));
	const second = await newJob({ ...by, ...atlas }, "Fix the map", running(alone));
	await askLeave(first, ["push"]);
	const request = await askLeaveAtProject(second, ["push"]);
	drawWithTree(at, [shop, atlas]);
	await treeSays("Atlas", "Needs you");
	assert.deepEqual((await opens(atlas.project))[1].piece, ["~inbox", request]);
	for (const job of [first, second]) await stepJob(job, { state: "waiting" });
	await waitFor(() => assert.match(treeOf("Atlas").querySelector("[title]")!.getAttribute("title")!, /Fix the map$/));
	await at.loaded();
	assert.equal((await opens(shop.project))[0].workspace, inSession);
	const [place, to] = await opens(atlas.project);
	assert.deepEqual([place.workspace, to.piece], [atlas.project, ["~inbox", request]]);
});

it("tells of what a job at work asks once, in its own project, until it is allowed on the job's row", async () => {
	const { at, by, shop } = await world();
	const atlas = await newProject(at.team, "Atlas");
	const one = await newSession(shop.project, "Job one");
	const two = await newSession(shop.project, "Job two");
	await newJob(by, "Job one", { state: "running", session: one });
	const job = await newJob(by, "Job two", { state: "running", session: two });
	drawWithTree(at, [shop, atlas]);
	await treeSays("Shop", "Working");
	await askLeave(job, ["push"]);
	await treeSays("Shop", "Needs you");
	await waitFor(() => assert.equal(waitsOf("Otto"), "1"));
	assert.equal(treeOf("Shop").querySelector("[title]")!.getAttribute("title"), "Mara: Needs you: Job two");
	await treeSays("Atlas", undefined);
	assert.deepEqual(names(), ["Otto"], "its row in the tree tells of it");
	assert.equal((await opens(shop.project))[0].workspace, two);
	// The job then waits for it: one thing still, its row and its request.
	await stepJob(job, { state: "waiting" });
	await at.loaded();
	assert.equal(waitsOf("Otto"), "1");
	assert.equal((await opens(shop.project))[0].workspace, two);
	drawWithTree(at, [atlas]);
	await says("Mara", "Needs you: Job two");
	await leadsTo("Mara", two);
	drawWithTree(at, [shop, atlas]);
	await stepJob(job, { state: "running" });
	await allowOnRow(job, ["push"], at.person);
	await treeSays("Shop", "Working");
	await waitFor(() => assert.equal(waitsOf("Otto"), undefined));
	assert.deepEqual(names(), ["Otto"]);
});

it("says what a bot did last or is for where its project's menu arranges it", async () => {
	const { at, by, shop } = await world();
	drawWithTree(at, [shop]);
	await treeSays("Shop", "Mara");
	const open = () =>
		itemsOf(rowIn(shop.project))
			.find(({ id }) => id.endsWith("arrange-bot"))!
			.run(rowIn(shop.project), context, { open: () => {} });
	await open();
	within(await at.screen.findByRole("dialog", { name: "Mara" })).getByText("Keeper of the shop");
	await newJob(by, "Old prices", closed("accepted"));
	await within(at.screen.getByRole("dialog", { name: "Mara" })).findByText("Last done: Old prices");
});

it("folds many coordinators, but none that needs its reader or has a job at work", async () => {
	const { at, by } = await world();
	for (const name of ["A", "B", "C", "D"]) await newCoordinator(at.team, name);
	const chat = await newSession(at.team, "Zoe's");
	await newCoordinator(at.team, "Zoe", [chat]);
	await ask(chat, "Which?");
	await newJob(by, "Fix the total", { state: "running" });
	draw(at);
	await waitFor(() => assert.deepEqual(names(), ["A", "B", "C", "Otto", "Zoe", "Mara"]));
	await at.user.click(await at.screen.findByRole("button", { name: "1 more bot" }));
	await waitFor(() => assert.deepEqual(names(), ["A", "B", "C", "D", "Otto", "Zoe", "Mara"]));
});

it("has every bot that needs its reader or has a job no row tells of, however many projects there are", async () => {
	const { at, by } = await world();
	for (let n = 10; n < 62; n++) await newProject(at.team, `P${n}`);
	const [works, failed, asks, asked] = [
		await newProject(at.team, "Z1"),
		await newProject(at.team, "Z2"),
		await newProject(at.team, "Z3"),
		await newProject(at.team, "Z4"),
	];
	await newProject(at.team, "Z5");
	const elsewhere = await newProject(at.pi, "Elsewhere");
	await newJob({ ...by, ...works }, "Fix it", { state: "running" });
	await newJob({ ...by, ...elsewhere }, "Fix that", { state: "running" });
	await newJob({ ...by, ...failed }, "Try it", { state: "failed", why: "run-failed" });
	await ask(await newSession(asks.project, "Look at it"), "Which?");
	await askJob({ ...by, ...asked }, "Open it");
	draw(at);
	const busy = ["Z1", "Z2", "Z3", "Z4"];
	await waitFor(() => assert.deepEqual([names()[0], names().slice(1).sort()], ["Otto", busy]));
	await says("Z1", "Working on Fix it");
	await says("Z2", "Failed: Try it");
	await says("Z3", "Needs you: Look at it");
	await says("Z4", "Needs you");
	await at.loaded();
	assert.deepEqual(names().length, 5, "each once, and none from elsewhere");
});

it("says that a session asks which isn't among the project's last fifty", async () => {
	const { at, shop } = await world();
	const old = await newSession(shop.project, "Fix the cart");
	await ask(old, "Which cart?");
	await at.things.setFacts({ row: old, kind: "pi.sessions.session", touchedAt: 1 } as never);
	for (let n = 0; n < 51; n++) await newSession(shop.project, `Session ${n}`);
	draw(at);
	await says("Mara", "Needs you: Fix the cart");
	await leadsTo("Mara", old);
});

it("tells a reader nothing of a project they can't open, nor of a job there", async () => {
	const { at, by } = await world({ as: "viewer" });
	const secret = await newProject(at.pi, "Secret");
	await newJob({ ...by, ...secret }, "Hidden job", { state: "running" });
	await newJob(by, "Fix the total", { state: "running" });
	draw(at);
	await says("Mara", "Working on Fix the total");
	await says("Otto", "1 job at work");
	await at.loaded();
	assert.deepEqual(names(), ["Otto", "Mara"]);
	assert.doesNotMatch(document.body.textContent!, /Secret|Hidden/);
});

it("tells someone who is in nothing here nothing at all", async () => {
	const { at, by } = await world({ as: "outsider" });
	await newJob(by, "Fix the total", { state: "running" });
	draw(at);
	await at.loaded();
	assert.deepEqual(names(), []);
	assert.doesNotMatch(document.body.textContent!, /Otto|Mara|Fix the total/);
});
