// The bots in the coding app's rail, on a page of a real browser with a real server: which rows there are, what each says, where
// a press leads, and that nothing is told of a place its reader can't open.
import assert from "node:assert/strict";
import { it } from "node:test";
import type { SessionId, WorkspaceId } from "@earendil-works/pi-roam/v1";
import {
	type ComponentPage,
	type ComponentPageOptions,
	componentPage,
} from "@earendil-works/pi-roam/v1/testing/component";
import { type RailRow, SessionFrame } from "@earendil-works/pi-roam/v1/web/coding";
import { waitFor, within } from "@testing-library/dom";
import type { Step } from "../../jobs/store.ts";
import { SIDE_PIECE } from "../../side/side.tsx";
import { clockOfPage } from "../../test/clock.ts";
import {
	archivePlace,
	ask,
	askJob,
	editBot,
	editCoordinator,
	newCoordinator,
	newJob,
	newProject,
	newSession,
	pauseBot,
	pauseCoordinator,
	setSettings,
	stepJob,
} from "../../test/world.node.ts";
import { BotsRail } from "../rail.tsx";
import { PROJECT_ROWS } from "../tree.tsx";

const MINUTE = 60_000;
const closed = (outcome: "accepted" | "dropped"): Step => ({
	state: "closed",
	closed: { outcome, by: { kind: "plugin" }, note: "" },
});
const NO_TREE = { kind: "unavailable" } as const;
/** What the group takes of the rail's own model. */
const MODEL = { rootPath: [], state: { useSelected: () => false }, source: { useLevel: () => NO_TREE } } as never;

function drawFolded(at: ComponentPage, root: WorkspaceId = at.team) {
	at.render(
		<section data-group="">
			<BotsRail model={MODEL} root={root} />
		</section>,
	);
}
/** With every bot in sight, where some are folded. */
async function draw(at: ComponentPage, root?: WorkspaceId) {
	drawFolded(at, root);
	await unfold(at);
}
async function unfold(at: ComponentPage) {
	await at.loaded();
	const fold = at.screen.queryByRole("button", { name: /^Bots of projects \(/ });
	if (fold !== null) await at.user.click(fold);
}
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

it("takes no room where there is no bot", async () => {
	const at = await componentPage();
	await newSession(at.team, "Alone");
	drawFolded(at);
	await at.loaded();
	assert.equal(document.querySelector("[data-group]")!.childElementCount, 0);
});

it("has the heading Bots over them, no link, once there is a bot", async () => {
	const at = await componentPage();
	await newSession(at.team, "Alone");
	drawFolded(at);
	await at.loaded();
	assert.equal(at.screen.queryByRole("heading"), null);
	await newProject(at.team, "Shop");
	const heading = await at.screen.findByRole("heading", { name: "Bots" });
	assert.equal(heading.closest("a, button") ?? heading.querySelector("a, button"), null);
	await unfold(at);
	assert.ok(heading.compareDocumentPosition(rowOf("Shop")!) & Node.DOCUMENT_POSITION_FOLLOWING);
	await newCoordinator(at.team, "Otto");
	await waitFor(() => assert.deepEqual(names(), ["Otto", "Shop"]));
	assert.equal(at.screen.getAllByRole("heading").length, 1);
	assert.ok(heading.compareDocumentPosition(rowOf("Otto")!) & Node.DOCUMENT_POSITION_FOLLOWING);
});

it("has the coordinators first, with the larger face, then the projects' bots by name", async () => {
	const { at } = await world();
	await newProject(at.team, "Atlas");
	await draw(at);
	await waitFor(() => assert.deepEqual(names(), ["Otto", "Atlas", "Mara"]));
	const size = (name: string) => rowOf(name)!.querySelector("[data-bot-avatar]")!.getBoundingClientRect().width;
	assert.ok(size("Otto") > size("Mara"));
});

it("says a bot's project beside its name where the two differ", async () => {
	const { at } = await world();
	await newProject(at.team, "Atlas");
	await draw(at);
	const nameOf = (name: string) => rowOf(name)?.querySelector<HTMLElement>("[data-rail-chat] [title]")?.textContent;
	await waitFor(() => assert.deepEqual(["Mara", "Atlas", "Otto"].map(nameOf), ["Mara · Shop", "Atlas", "Otto"]));
});

it("cuts a long bot name off so that its project stays readable", async () => {
	const { at, shop } = await world();
	const name = "Looks after every customer and follows each order in the country";
	await editBot({ workspace: shop.project, bot: shop.bot }, { rev: 1, name });
	at.render(
		<section style={{ inlineSize: "18rem" }}>
			<BotsRail model={MODEL} root={at.team} />
		</section>,
	);
	await unfold(at);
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

it("says of a project's bot the first that is true: needs you, works, paused, last done, its role", async () => {
	const { at, by, shop } = await world();
	await draw(at);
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
	const cart = await newSession(shop.project, "Fix the cart");
	await ask(cart, "Which cart?");
	await says("Mara", "Needs you: Fix the cart");
	await leadsTo("Mara", cart);
	await stepJob(job, { state: "failed", why: "run-failed" });
	await says("Mara", "Needs you: Fix the total");
	const marked = () => [...document.querySelectorAll("[data-needs]")].map(({ textContent }) => textContent);
	assert.deepEqual(marked(), ["Needs you: Fix the total"], "it stands out");
	const waits = document.querySelectorAll("[data-rail-waits]");
	assert.deepEqual(
		[...waits].map((one) => [one.textContent, one.getAttribute("aria-label")]),
		[["2", "2 waiting for you"]],
	);
	assert.ok(rowOf("Otto")!.contains(waits[0]!));
});

it("says what was last done for 24 hours, also on a page that stays open", async () => {
	const { at, by } = await world();
	await newJob(by, "Old prices", closed("accepted"), 23 * 60 * MINUTE);
	const later = clockOfPage();
	await draw(at);
	await says("Mara", "Last done: Old prices");
	later(60 * MINUTE);
	await says("Mara", "Keeper of the shop");
});

it("says that a session works, by its name, where no job does", async () => {
	const { at, shop } = await world();
	const row = (await newSession(shop.project, "Fix the cart")) as unknown as WorkspaceId;
	await draw(at);
	await says("Mara", "Keeper of the shop");
	await at.things.setFacts({ row, kind: "pi.sessions.session", attention: "working", summary: undefined } as never);
	await says("Mara", "Working on Fix the cart");
	assert.ok(rowOf("Mara")!.querySelector("[data-rail-time]") === null, "since when isn't known");
});

it("says of a coordinator what is true of it, and names nothing it isn't doing", async () => {
	const { at, by, chat, otto } = await world();
	await draw(at);
	await says("Otto", undefined);
	await editCoordinator(at.team, otto, { rev: 0, role: "Looks after all" });
	await says("Otto", "Looks after all");
	await pauseCoordinator(at.team, otto);
	await says("Otto", "Paused");
	await newJob(by, "Fix the total", { state: "running" });
	await says("Otto", "1 job at work");
	await ask(chat, "Which one?");
	await says("Otto", "Needs you: Otto's");
});

it("opens the coordinator's session: the one picked in the door, else its first, and starts one where it has none", async () => {
	const { at, chat } = await world();
	await newCoordinator(at.team, "Ann");
	await draw(at);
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
	await draw(at);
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
	const { at, shop } = await world();
	await draw(at);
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
	const { at, chat } = await world();
	const model = {
		...(MODEL as object),
		state: { useSelected: ({ workspace }: { workspace: string }) => workspace === chat },
	} as never;
	at.render(<BotsRail model={model} root={at.team} />);
	await unfold(at);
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
	const { at, by, shop } = await world();
	const other = await newSession(shop.project, "Something else");
	await draw(at);
	await leadsTo("Mara", other);
	const beside = () => {
		assert.ok(linkOf("Mara")!.includes(other));
		assert.ok(linkOf("Mara")!.includes(SIDE_PIECE.map(encodeURIComponent).join("/")), linkOf("Mara")!);
	};
	const job = await newJob(by, "Fix the total", { state: "opening" });
	await says("Mara", "Opening Fix the total");
	beside();
	await stepJob(job, { state: "failed", why: "run-failed" });
	await says("Mara", "Needs you: Fix the total");
	beside();
	const own = await newSession(shop.project, "Fix the total");
	await stepJob(job, { state: "failed", why: "run-failed", session: own });
	await leadsTo("Mara", own);
});

it("leads a request to open a job to where it is answered", async () => {
	const { at, by } = await world();
	const request = await askJob(by, "Fix the total");
	await draw(at);
	await says("Mara", "Needs you");
	await leadsTo("Mara", request);
});

it("has a bot once, also while it works for a coordinator, whose row counts its jobs", async () => {
	const { at, by, chat } = await world();
	const session = await newSession(by.project, "Fix the total");
	await newJob(by, "Fix the total", { state: "running", session, openedAt: Date.now() - 7 * MINUTE } as Step);
	await draw(at);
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
		await draw(at);
		await says("Mara", "Needs you: Job that failed");
		await says("Otto", "4 jobs at work");
		// From here Mara has no row.
		await draw(at, blog.project);
		await waitFor(() => assert.deepEqual(names(), ["Otto", "Blog"]));
		await says("Otto", "4 jobs at work");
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
		(await jobIn("Needs you", "Job that failed")).getByRole("button", { name: "Accept" });
	});

it("says of a job that it waits, not that it is worked on", async () => {
	const { at, by } = await world({ as: "viewer" });
	const job = await newJob(by, "Fix the total", { state: "waiting" });
	await draw(at);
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
	await draw(at);
	await says("Mara", "Working on Fix the total");
	await stepJob(job, { state: "stopping", why: "run-stopped", stopAt: Date.now() } as Step);
	await says("Mara", "Stopping Fix the total");
	await says("Otto", "1 job stopping");
	await newJob(by, "Fix the cart", { state: "running" });
	await says("Otto", "1 job at work, 1 job stopping");
});

it("folds the projects' bots, but none that has a job no row in the tree tells of", async () => {
	const { at, by } = await world();
	const made = [];
	for (const name of ["A", "B", "C", "D", "E", "F", "Z"]) made.push(await newProject(at.team, name));
	await newJob({ ...by, ...made.at(-1)! }, "Fix Z", { state: "running" });
	drawFolded(at);
	await waitFor(() => assert.deepEqual(names(), ["Otto", "Z"]));
	await at.loaded();
	await at.user.click(await at.screen.findByRole("button", { name: "Bots of projects (8)" }));
	await waitFor(() => assert.deepEqual(names(), ["Otto", "A", "B", "C", "D", "E", "F", "Mara", "Z"]));
	await at.user.click(await at.screen.findByRole("button", { name: "Show fewer bots" }));
	assert.deepEqual(names(), ["Otto", "Z"]);
});

/** The group, and below it the rows the tree has of these projects. */
function drawWithTree(at: ComponentPage, projects: readonly { project: WorkspaceId; projectName: string }[]) {
	const { icon: Icon, line: Line } = PROJECT_ROWS;
	at.render(
		<>
			<BotsRail model={MODEL} root={at.team} />
			{projects.map(({ project, projectName }) => {
				const row = { kind: "workspace", workspace: project, name: projectName } as RailRow;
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
const treeOf = (name: string) => document.querySelector<HTMLElement>(`[data-tree="${name}"]`)!;
const treeSays = (name: string, word: string | undefined) =>
	waitFor(() => assert.equal(treeOf(name).querySelector("[data-rail-says]")?.textContent, word));

it("shows in a project's own row its bot's face and in a word how it is", async () => {
	const { at, by, shop } = await world();
	const atlas = await newProject(at.team, "Atlas");
	drawWithTree(at, [shop, atlas]);
	await treeSays("Shop", "Mara");
	await treeSays("Atlas", undefined);
	assert.ok(treeOf("Atlas").querySelector("[data-bot-avatar]") !== null);
	await pauseBot({ workspace: shop.project, bot: shop.bot });
	await treeSays("Shop", "Paused");
	const job = await newJob(by, "Fix the total", { state: "running" });
	await treeSays("Shop", "Working");
	assert.equal(treeOf("Shop").querySelector("[title]")!.getAttribute("title"), "Mara: Working on Fix the total");
	await waitFor(() => assert.deepEqual(names(), ["Otto"], "its row in the tree tells of it"));
	await stepJob(job, { state: "failed", why: "run-failed" });
	await treeSays("Shop", "Needs you");
	await waitFor(() => assert.deepEqual(names(), ["Otto", "Mara"], "who needs you is above too"));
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
	await treeSays("Shop", "Cần bạn");
	await says("Mara", "Cần bạn: Fix the total");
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

it("folds no bot whose session asks its reader something", async () => {
	const { at } = await world();
	const made = [];
	for (const name of ["A", "B", "C", "D", "E", "F", "Z"]) made.push(await newProject(at.team, name));
	await ask(await newSession(made.at(-1)!.project, "Fix Z"), "Which?");
	drawFolded(at);
	await waitFor(() => assert.deepEqual(names(), ["Otto", "Z"]));
	await says("Z", "Needs you: Fix Z");
});

it("folds many coordinators, but none that needs its reader or has a job at work", async () => {
	const { at, by } = await world();
	for (const name of ["A", "B", "C", "D"]) await newCoordinator(at.team, name);
	const chat = await newSession(at.team, "Zoe's");
	await newCoordinator(at.team, "Zoe", [chat]);
	await ask(chat, "Which?");
	await newJob(by, "Fix the total", { state: "running" });
	await draw(at);
	await waitFor(() => assert.deepEqual(names(), ["A", "B", "C", "Otto", "Zoe", "Mara"]));
	await at.user.click(await at.screen.findByRole("button", { name: "1 more bot" }));
	await waitFor(() => assert.deepEqual(names(), ["A", "B", "C", "D", "Otto", "Zoe", "Mara"]));
});

it("folds no bot that needs its reader or has a job at work, also where the list's first page doesn't have it", async () => {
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
	drawFolded(at);
	const busy = ["Z1", "Z2", "Z3", "Z4"];
	await waitFor(() => assert.deepEqual([names()[0], names().slice(1).sort()], ["Otto", busy]));
	await says("Z1", "Working on Fix it");
	await says("Z2", "Needs you: Try it");
	await says("Z3", "Needs you: Look at it");
	await says("Z4", "Needs you");
	await at.user.click(await at.screen.findByRole("button", { name: "Bots of projects (50+)" }));
	await waitFor(() => assert.deepEqual([names().length, names().slice(51).sort()], [55, busy]));
	await at.user.click(await at.screen.findByRole("button", { name: "Show more bots" }));
	await waitFor(() => assert.deepEqual(names().slice(-6), ["P61", ...busy, "Z5"]));
	assert.equal(new Set(names()).size, names().length, "each once");
	assert.equal(names().includes("Elsewhere"), false);
});

it("says that a session asks which isn't among the project's last fifty", async () => {
	const { at, shop } = await world();
	const old = await newSession(shop.project, "Fix the cart");
	await ask(old, "Which cart?");
	await at.things.setFacts({ row: old, kind: "pi.sessions.session", touchedAt: 1 } as never);
	for (let n = 0; n < 51; n++) await newSession(shop.project, `Session ${n}`);
	await draw(at);
	await says("Mara", "Needs you: Fix the cart");
	await leadsTo("Mara", old);
});

it("tells a reader nothing of a project they can't open, nor of a job there", async () => {
	const { at, by } = await world({ as: "viewer" });
	const secret = await newProject(at.pi, "Secret");
	await newJob({ ...by, ...secret }, "Hidden job", { state: "running" });
	await newJob(by, "Fix the total", { state: "running" });
	await draw(at);
	await says("Mara", "Working on Fix the total");
	await says("Otto", "1 job at work");
	await at.loaded();
	assert.deepEqual(names(), ["Otto", "Mara"]);
	assert.doesNotMatch(document.body.textContent!, /Secret|Hidden/);
});

it("tells someone who is in nothing here nothing at all", async () => {
	const { at, by } = await world({ as: "outsider" });
	await newJob(by, "Fix the total", { state: "running" });
	await draw(at);
	await at.loaded();
	assert.deepEqual(names(), []);
	assert.doesNotMatch(document.body.textContent!, /Otto|Mara|Fix the total/);
});
