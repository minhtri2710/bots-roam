// The Bots app on a page of a real browser with a real server: who is there and what they do, and every change a person can
// make. What agents and other people did is written on the server (./world.node.ts); no session here has run.
import assert from "node:assert/strict";
import { it } from "node:test";
import {
	type EpochMs,
	invalid,
	type PersonId,
	type SessionId,
	Workspace,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	type ComponentPage,
	type ComponentPageOptions,
	componentPage,
} from "@earendil-works/pi-roam/v1/testing/component";
import type { AppProps, Target } from "@earendil-works/pi-roam/v1/web";
import { waitFor, within } from "@testing-library/dom";
import {
	BotKind,
	type CoordinatorId,
	type DreamRun,
	type EntryDraft,
	FIRST_SETTINGS,
	JobsForMe,
	type Look,
	PERSONAL,
	type SpecialRole,
} from "../contract.ts";
import { BACK_UNSENT } from "../jobs/contract.ts";
import type { Step } from "../jobs/store.ts";
import { BotsAppView, type BotsRoute, botsRoute } from "../view/app.tsx";
import { dreamsIdle, lookOf } from "../view/data.ts";
import { JobsPart } from "../view/jobs.tsx";
import { lookFrom } from "../view/look.ts";
import { RAIL_ACTIONS } from "../view/rail.tsx";
import { JobForm, ProfileForm } from "../view/requests.tsx";
import { Settings } from "../view/settings.tsx";
import { unfollowed } from "./unfollowed.ts";
import {
	ask,
	askCall,
	askJob,
	dreamt,
	editBot,
	editCoordinator,
	type JobOf,
	jobNow,
	memoryOf,
	moveSession,
	newCoordinator,
	newJob,
	newProject,
	newSession,
	newWorktree,
	pauseCoordinator,
	propose,
	remember,
	rememberUnchecked,
	type Shop,
	sendBackToNobody,
	setRole,
	setSettings,
	settle,
	stepJob,
} from "./world.node.ts";

const DAY = 86_400_000;
const BY = { kind: "plugin", plugin: "beowulf.bots" } as never;
const LOOK: Look = { color: "#e44f67", shape: "cloud", expression: "happy", motion: "calm" };
const TEXT = { role: "Keeper of the shop", soul: "Terse." };
const FRESH: EntryDraft = { text: "Prices are in cents.", section: "facts", confidence: "high" };
const OLD: EntryDraft = { text: "Use a fresh cart.", section: "lessons", confidence: "high" };
const ROLE: Pick<SpecialRole, "name" | "icon" | "color" | "instruction" | "prompt"> = {
	...{ name: "Lander", icon: "merge", color: "#f59e0b" },
	...{ instruction: "Ask Lander to merge.", prompt: "You land." },
};
const REPORTED: Step = {
	state: "reported",
	report: { outcome: "done", summary: "The cart is fast.", evidence: "npm test: 12 passed" },
};
const STOPPED: Step = {
	state: "stopped",
	why: "no-report",
	report: { outcome: "none", summary: "I think it works.", evidence: "" },
};
const dropped = (outcome: "accepted" | "dropped"): Step => ({
	state: "closed",
	closed: { outcome, by: { kind: "plugin" }, note: "" },
});

type Place = { focus?: Target | null; path?: AppProps["path"]; route?: BotsRoute };
const row = (workspace: WorkspaceId, kind: string, name: string) =>
	({ workspace, kind, name, present: true, opensWith: null }) as unknown as AppProps["path"][number];
const asPlace = (session: SessionId) => session as unknown as WorkspaceId;
const bot = ({ project, bot }: Shop) => ({ workspace: project, bot });

/** Team with a project Shop, whose bot is Mara. */
type At = ComponentPage & {
	shop: Shop;
	inShop: Place;
	/** Otto, a coordinator of Team that the session of his own took on. */
	otto: () => Promise<JobOf>;
	session: (name: string) => Promise<SessionId>;
	draw: (place?: Place) => void;
};
async function world(options: ComponentPageOptions = {}): Promise<At> {
	const page = await componentPage(options);
	const shop = await newProject(page.team, "Shop");
	await editBot(bot(shop), { rev: 0, name: "Mara", ...TEXT, look: LOOK });
	const TEAM = row(page.team, "pi.testing.places.place", "Team");
	const inShop: Place = {
		focus: { kind: "workspace", workspace: shop.project },
		path: [TEAM, row(shop.project, Project.name, "Shop")],
	};
	return {
		...{ ...page, shop, inShop },
		otto: async () => {
			const asker = await newSession(page.team, "Otto's");
			return {
				...{ ...shop, asker, coordinatorName: "Otto" },
				coordinator: await newCoordinator(page.team, "Otto", [asker]),
			};
		},
		session: (name) => newSession(shop.project, name),
		draw: ({ focus = null, path = [TEAM], route = "bot" } = {}) => {
			const nav = { value: route, inner: [], go: () => {}, replace: () => {} };
			page.render(<BotsAppView focus={focus} path={path} root={null} route={nav as never} />);
		},
	};
}
/** The page with everything on it, to press what stays where it is. */
async function opened(at: At, place?: Place): Promise<At> {
	at.draw(place);
	await at.loaded();
	return at;
}
const calls = (from: ComponentPage, name: string) =>
	from.calls.log.filter(({ method }) => method === name).map(({ args }) => args[0]);
const rowOf = async (from: ComponentPage, name: string) =>
	within((await from.screen.findByRole("link", { name: new RegExp(`^${name}`) })).closest("li") as HTMLElement);
const button = (from: ComponentPage, name: string | RegExp) => from.screen.findByRole("button", { name });
const region = async (from: ComponentPage, name: string) => within(await from.screen.findByRole("region", { name }));
const hrefOf = (link: HTMLElement) => link.getAttribute("href")!;
const closedSheet = (at: ComponentPage) => waitFor(() => assert.ok(at.screen.queryByRole("dialog") === null));

it("lists coordinators and projects with what their sessions do, in words", async () => {
	const at = await world();
	const docs = await newProject(at.team, "Docs");
	await at.things.remove({ workspace: docs.project, thing: docs.bot });
	const [fix, land] = [await at.session("Fix the cart"), await at.session("Landing")];
	await setRole(bot(at.shop), { session: land, ...ROLE });
	await ask(fix, "Which cart?");
	await at.things.setFacts({ row: asPlace(land), kind: SessionWorkspace.name, attention: "working" });
	await pauseCoordinator(at.team, (await at.otto()).coordinator);
	await opened(at);
	await (await rowOf(at, "Mara")).findByText("Shop · 1 waiting for you, 1 working");
	await (await rowOf(at, "Otto")).findByText("Paused · 1 session");
	await (await rowOf(at, "Docs")).findByText("No bot · No sessions");
	await at.user.click(await button(at, "Sessions of Mara"));
	const mara = await rowOf(at, "Mara");
	await mara.findByText("Lander");
	const sessions = mara.getAllByRole("link").slice(1);
	assert.match(sessions[0]!.textContent!, /Lander.*Landing · Working/);
	assert.equal(sessions[0]!.querySelectorAll("[data-role-icon=merge]").length, 1);
	assert.match(sessions[1]!.textContent!, /Fix the cart.*Waiting for you/);
	assert.match(hrefOf(sessions[1]!), /pi\.coding\.app/);
});

it("lists a session as stopping, not as working, while its job was stopped and hasn't ended", async () => {
	const at = await world();
	const session = await at.session("Fix the total");
	await at.things.setFacts({ row: asPlace(session), kind: SessionWorkspace.name, attention: "working" });
	const job = await newJob(await at.otto(), "Fix the total", { state: "running", session });
	await opened(at);
	await (await rowOf(at, "Mara")).findByText("Shop · 1 working");
	await at.user.click(await button(at, "Sessions of Mara"));
	const state = async () => (await rowOf(at, "Mara")).getAllByRole("link")[1]!.textContent;
	assert.match((await state())!, /Working/);
	await stepJob(job, { state: "stopping", why: "run-stopped", stopAt: Date.now() } as Step);
	await (await rowOf(at, "Mara")).findByText("Shop · 1 stopping");
	assert.match((await state())!, /Stopping/);
	await ask(session, "Which total?");
	await (await rowOf(at, "Mara")).findByText("Shop · 1 waiting for you");
});

it("edits a bot at the revision read, and pauses it", async () => {
	const at = await world();
	await opened(at, at.inShop);
	await at.user.click(await button(at, "Edit"));
	const name = await at.screen.findByRole("textbox", { name: "Name" });
	await at.user.clear(name);
	await at.user.type(name, "Mia");
	await at.user.click(await button(at, "Hexagon"));
	await at.user.click(await button(at, "Teal"));
	await at.user.click(await button(at, "Save"));
	await closedSheet(at);
	assert.deepEqual(calls(at, "editProfile"), [
		{ rev: 1, name: "Mia", ...TEXT, look: { ...LOOK, shape: "hexagon", color: "#168b75" } },
	]);
	await at.screen.findByRole("heading", { name: "Mia" });
	await at.user.click(await button(at, "Pause"));
	await at.screen.findByText(/^Paused\. /);
	assert.deepEqual(calls(at, "pause"), [{ paused: true }]);
});

for (const who of ["a bot", "a coordinator"])
	it(`keeps what another person saved to ${who} meanwhile, and what was typed`, async () => {
		const at = await world();
		const { coordinator } = await at.otto();
		const isBot = who === "a bot";
		await opened(at, isBot ? at.inShop : { focus: { kind: "thing", workspace: at.team, thing: coordinator } });
		await at.user.click(await button(at, "Edit"));
		const role = await at.screen.findByRole("textbox", { name: "Role" });
		await at.user.clear(role);
		await at.user.type(role, "Mine");
		const rev = isBot ? 1 : 0;
		if (isBot) await editBot(bot(at.shop), { rev, soul: "Theirs." });
		else await editCoordinator(at.team, coordinator, { rev, soul: "Theirs." });
		await at.screen.findByText("Theirs.");
		await at.user.click(await button(at, "Save"));
		await at.screen.findByText(/changed while you were editing.*Nothing was saved.*open it again/);
		const sent = calls(at, "editProfile") as { rev: number; name?: string }[];
		assert.deepEqual(
			sent.map(({ rev, name }) => [rev, name]),
			[[rev, undefined]],
		);
		assert.equal((at.screen.getByRole("textbox", { name: "Role" }) as HTMLInputElement).value, "Mine");
	});

it("forgets why a form was not saved once it is closed", async () => {
	const at = await world();
	await opened(at, at.inShop);
	const cancelled = async (
		open: string,
		[Type, method]: readonly [{ readonly name: string }, string],
		fill?: () => Promise<void>,
	) => {
		at.calls.refuse(Type, method, invalid("args", "bots: refused"));
		await at.user.click(await button(at, open));
		await fill?.();
		await at.user.click(await button(at, "Save"));
		await at.screen.findByText(/refused/);
		await at.user.click(await button(at, "Cancel"));
		await closedSheet(at);
		assert.ok(at.screen.queryByText(/refused/) === null, `${open}, closed`);
		await at.user.click(await button(at, open));
		await button(at, "Cancel");
		assert.ok(at.screen.queryByText(/refused/) === null, `${open}, opened again`);
		await at.user.click(await button(at, "Cancel"));
		await closedSheet(at);
	};
	await cancelled("Edit", [BotKind, "editProfile"]);
	await cancelled("Add an entry", [BotKind, "changeMemory"], async () =>
		at.user.type(await at.screen.findByRole("textbox", { name: "Text" }), "Ship."),
	);
	await cancelled("New coordinator", [Workspace, "makeThing"], async () =>
		at.user.type(await at.screen.findByRole("textbox", { name: "Name" }), "Ann"),
	);
});

it("says so when another person changed the role that is being edited", async () => {
	const at = await world();
	const session = await at.session("Landing");
	const { rev } = await setRole(bot(at.shop), { session, ...ROLE });
	await opened(at, at.inShop);
	await at.user.click(await button(at, "Edit Lander"));
	await at.user.type(await at.screen.findByRole("textbox", { name: "Name" }), " two");
	await setRole(bot(at.shop), { session, ...ROLE, rev, instruction: "Theirs." });
	await at.screen.findByText("Theirs.");
	await at.user.click(await button(at, "Save"));
	await at.screen.findByText(/changed while you were editing/);
	assert.equal((at.screen.getByRole("textbox", { name: "Name" }) as HTMLInputElement).value, "Lander two");
});

it("adds, confirms, removes and clears memory, and takes a change back", async () => {
	const at = await world();
	await remember(bot(at.shop), { add: [OLD] }, 20 * DAY);
	await remember(bot(at.shop), { add: [FRESH] });
	const now = async () => (await memoryOf(bot(at.shop))).entries;
	const only = ({ id, rev }: { id: string; rev: number }) => ({ id, rev });
	const first = await now();
	const [old, fresh] = [OLD, FRESH].map(({ text }) => only(first.find((one) => one.text === text)!));
	await opened(at, at.inShop);
	await at.screen.findByText(/Stale: check it/);
	await at.user.click(await button(at, "Still true"));
	await waitFor(() => assert.ok(at.screen.queryByText(/Stale: check it/) === null));
	await at.loaded();
	await at.user.click((await at.screen.findAllByRole("button", { name: "Remove" }))[0]!);
	await waitFor(() => assert.ok(at.screen.queryByText(FRESH.text) === null));
	await at.user.click(await button(at, "Add an entry"));
	await at.user.type(await at.screen.findByRole("textbox", { name: "Text" }), "Ship on Monday.");
	await at.user.click(await button(at, "Save"));
	await closedSheet(at);
	await at.screen.findByText("Ship on Monday.");
	const left = await now();
	await at.user.click(await button(at, "Clear memory"));
	const sheet = within(await at.screen.findByRole("dialog"));
	await at.user.click(sheet.getByRole("button", { name: "Clear memory" }));
	await closedSheet(at);
	await at.screen.findByText("Nothing remembered yet.");
	const sent = calls(at, "changeMemory") as { remove?: { id: string }[] }[];
	assert.deepEqual(sent.slice(0, 3), [
		{ update: [old] },
		{ remove: [fresh] },
		{ add: [{ text: "Ship on Monday.", section: "facts", confidence: "high" }] },
	]);
	const byId = (all: readonly { id: string }[]) => all.toSorted((a, b) => a.id.localeCompare(b.id));
	assert.deepEqual(
		sent.slice(3).map(({ remove }) => byId(remove!)),
		[byId(left.map(only))],
	);
	const [cleared] = (await memoryOf(bot(at.shop))).changes;
	await at.user.click(await button(at, "Changes"));
	await at.screen.findAllByText(/· Dream Mode$/);
	await at.loaded();
	await at.user.click((await at.screen.findAllByRole("button", { name: "Undo" }))[0]!);
	await waitFor(() => assert.ok(at.screen.queryByText("Nothing remembered yet.") === null));
	assert.deepEqual(calls(at, "undoMemory"), [{ change: cleared!.id }]);
	assert.deepEqual((await now()).map(({ text }) => text).sort(), left.map(({ text }) => text).sort());
});

it("says after the undo of a clear how many entries stay out because they look like a secret, and why", async () => {
	const at = await world();
	const PIN = "Pin: 2600";
	const { memory } = await rememberUnchecked(bot(at.shop), { add: [OLD, { ...FRESH, text: PIN }, FRESH] }, PIN);
	await remember(bot(at.shop), { remove: memory.entries.map(({ id, rev }) => ({ id, rev })) });
	await opened(at, at.inShop);
	await at.user.click(await button(at, "Changes"));
	const undo = (await at.screen.findAllByRole("button", { name: "Undo" }))[0]!;
	await at.loaded();
	await at.user.click(undo);
	await at.screen.findByText("Undone, except 1 that looks like a secret: a memory keeps none");
	assert.deepEqual(
		(await memoryOf(bot(at.shop))).entries.map(({ text }) => text).sort(),
		[OLD.text, FRESH.text].sort(),
	);
});

it("says how sure an entry is only when it isn't, never calls a preference stale, and keeps an entry's confidence", async () => {
	const at = await world();
	const guess: EntryDraft = { text: "Tests need a database.", section: "facts", confidence: "medium" };
	const taste: EntryDraft = { text: "Short answers.", section: "preferences", confidence: "high" };
	await remember(bot(at.shop), { add: [OLD, taste] }, 20 * DAY);
	await remember(bot(at.shop), { add: [FRESH, guess] });
	await opened(at, at.inShop);
	const entry = async (text: string) => (await at.screen.findByText(text)).closest("li") as HTMLElement;
	const says = async (text: string) => (await entry(text)).textContent!;
	assert.match(await says(guess.text), /Medium confidence/);
	assert.doesNotMatch(await says(FRESH.text), /confidence/i);
	assert.match(await says(OLD.text), /Stale: check it/);
	assert.doesNotMatch(await says(taste.text), /Stale/);
	assert.ok(within(await entry(taste.text)).queryByRole("button", { name: "Still true" }) === null);
	await at.user.click(within(await entry(guess.text)).getByRole("button", { name: "Edit entry" }));
	const text = await at.screen.findByRole("textbox", { name: "Text" });
	assert.ok(within(at.screen.getByRole("dialog")).queryByText("Confidence") === null);
	await at.user.type(text, " Always.");
	await at.user.click(await button(at, "Save"));
	await closedSheet(at);
	assert.match(await says("Tests need a database. Always."), /Medium confidence/);
	const kept = (await memoryOf(bot(at.shop))).entries.find(({ text }) => text.endsWith("Always."));
	assert.deepEqual([kept!.confidence, kept!.by.kind], ["medium", "person"]);
});

it("forgets a removed text for good once a person confirms, and offers it for nothing still remembered", async () => {
	const at = await world();
	const { memory } = await remember(bot(at.shop), { add: [OLD, FRESH], note: "Both." });
	const { id, rev } = memory.entries.find(({ text }) => text === OLD.text)!;
	const gone = await remember(bot(at.shop), { remove: [{ id, rev }], note: "Not the cart." });
	await opened(at, at.inShop);
	await at.user.click(await button(at, "Changes"));
	await at.screen.findByText("Not the cart.", { exact: false });
	await at.loaded();
	const all = at.screen.getAllByRole("button", { name: "Forget for good" });
	assert.equal(all.length, 1, "once, though it was added and removed");
	const sheet = async () => {
		await at.user.click(at.screen.getAllByRole("button", { name: "Forget for good" })[0]!);
		const open = within(await at.screen.findByRole("dialog"));
		open.getByText(/can't be undone\. The chat it came from still has it/);
		return open;
	};
	await at.user.click((await sheet()).getByRole("button", { name: "Cancel" }));
	await closedSheet(at);
	assert.deepEqual(calls(at, "forgetText"), []);
	await at.user.click((await sheet()).getByRole("button", { name: "Forget for good" }));
	await closedSheet(at);
	await waitFor(() => assert.ok(at.screen.queryByText(OLD.text) === null));
	assert.deepEqual(calls(at, "forgetText"), [{ change: gone.change, entry: id, side: "removed" }]);
	assert.ok(at.screen.queryByRole("button", { name: "Forget for good" }) === null);
	assert.equal(at.screen.getAllByRole("button", { name: "Undo" }).length, 1, "none where nothing is left to undo");
	assert.ok(!JSON.stringify(await memoryOf(bot(at.shop))).includes(OLD.text));
});

it("says why an undo is refused that would make the memory too large, and what to do", async () => {
	const at = await world();
	const long = { ...FRESH, text: "x".repeat(2_000) };
	const { memory } = await remember(bot(at.shop), { add: Array.from({ length: 12 }, () => long) });
	await remember(bot(at.shop), { remove: memory.entries.map(({ id, rev }) => ({ id, rev })) });
	await remember(bot(at.shop), { add: [FRESH] });
	await opened(at, at.inShop);
	await at.user.click(await button(at, "Changes"));
	await at.screen.findAllByRole("button", { name: "Undo" });
	await at.loaded();
	await at.user.click(at.screen.getAllByRole("button", { name: "Undo" })[1]!);
	await at.screen.findByText(
		"Not undone: the memory would be larger than 24,000 characters. Shorten or remove entries first, then undo this.",
	);
	const { entries, changes } = await memoryOf(bot(at.shop));
	assert.deepEqual(
		entries.map(({ text }) => text),
		[FRESH.text],
	);
	assert.deepEqual([changes.length, changes[1]!.removed.length, changes[1]!.undone], [3, 12, false]);
});

const run = (id: string, at: number): DreamRun => ({
	id,
	at: at as EpochMs,
	by: { kind: "plugin" },
	sessions: ["s1" as SessionId],
	tokens: 10,
	error: "",
});

it("says when the last five dreams changed nothing, and what to do", async () => {
	const at = await world();
	await setSettings({ dream: { on: true } });
	await dreamt(
		at.shop.bot,
		Array.from({ length: 5 }, () => ({ sessions: ["s1" as SessionId], error: "" })),
	);
	await opened(at, at.inShop);
	await at.screen.findByText(/^The last 5 dreams changed nothing\. To save tokens, turn Dream Mode off/);
});

it("says that the last dreams failed and why, and doesn't advise to turn Dream Mode off for it", async () => {
	const at = await world({ expectErrors: "the rest of the page speaks English alone" });
	await setSettings({ dream: { on: true } });
	await dreamt(at.shop.bot, [
		{ sessions: ["s1" as SessionId], error: "" },
		...Array.from({ length: 5 }, () => ({ sessions: ["s1" as SessionId], error: "no credit" })),
	]);
	await opened(at, at.inShop);
	await at.screen.findByText(/Failed: no credit$/);
	await at.screen.findByText("The last 5 dreams failed.");
	assert.ok(at.screen.queryByText(/changed nothing|turn Dream Mode off/) === null);
	at.setLanguage("vi");
	await at.screen.findByText(/Thất bại: no credit$/);
	await at.screen.findByText("5 lần Dream gần nhất đều thất bại.");
});

it("says why a dream read nothing where sessions may hold what is known about a person", async () => {
	const at = await world();
	await dreamt(
		at.shop.bot,
		Array.from({ length: 5 }, () => ({ sessions: [], error: PERSONAL })),
	);
	await opened(at, at.inShop);
	await at.screen.findByText(/Read nothing: every session with news may hold what is known about a person/);
	assert.ok(at.screen.queryByText(/changed nothing/) === null);
});

it("counts a dream as idle only when that is sure", () => {
	const runs = [14, 13, 12, 11, 10].map((when) => run(`r${when}`, when));
	const change = (id: string, at: number, undone = false) => ({ id, at: at as EpochMs, undone });
	assert.equal(dreamsIdle(runs, [], 0), true);
	assert.equal(dreamsIdle(runs.slice(1), [], 0), false, "only four");
	const failed = runs.map((one, n) => (n === 2 ? { ...one, error: "no credit" } : one));
	assert.equal(dreamsIdle(failed, [], 0), false, "one failed");
	assert.equal(dreamsIdle(runs, [change("r12", 12)], 1), false, "one changed the memory");
	assert.equal(dreamsIdle(runs, [change("r12", 12, true)], 2), false, "also when it was undone");
	assert.equal(dreamsIdle(runs, [change("other", 13)], 1), true, "someone else did");
	assert.equal(dreamsIdle(runs, [change("other", 13)], 9), false, "older changes are no longer kept");
	assert.equal(dreamsIdle(runs, [change("other", 9)], 9), true, "all since the first dream are");
});

it("puts what needs the reader on top: requests with their place, and jobs to accept or drop", async () => {
	const at = await world();
	const otto = await at.otto();
	const fix = await at.session("Fix the cart");
	await ask(fix, "Which cart?");
	const may = await askJob(otto, "Speed");
	const cut = await newJob(otto, "Job cut", STOPPED);
	const done = await newJob(otto, "Job done", REPORTED);
	await opened(at);
	const needs = await region(at, "Needs you");
	assert.match(hrefOf(await needs.findByRole("link", { name: "Which cart?" })), new RegExp(fix));
	// At its own place: a guest of that project can't open Pi's root.
	const open = needs.getByRole("link", { name: "Otto wants to open a job in Shop: Speed" });
	assert.match(hrefOf(open), new RegExp(`${at.shop.project}.*~inbox/${may}`));
	needs.getByText(/^A question in .*Shop › Fix the cart$/);
	needs.getByText(/^Reported done, not accepted yet · Shop/);
	needs.getByText("The cart is fast.");
	needs.getByText("Its last answer, without evidence");
	const ofJob = (id: string) => within(document.querySelector<HTMLElement>(`[data-bot-job="${id}"]`)!);
	await at.user.click(ofJob(done).getByRole("button", { name: "Accept" }));
	await waitFor(() => assert.ok(needs.queryByText("Job done") === null));
	await at.loaded();
	await at.user.click(ofJob(cut).getByRole("button", { name: "Drop" }));
	const sheet = within(await at.screen.findByRole("dialog"));
	await at.user.click(sheet.getByRole("button", { name: "Drop" }));
	await waitFor(() => assert.ok(needs.queryByText("Job cut") === null));
	assert.deepEqual(calls(at, "closeJob"), [
		{ job: done, outcome: "accepted" },
		{ job: cut, outcome: "dropped" },
	]);
});

it("sends a reported job back with a note, and shows the earlier report under Details", async () => {
	const at = await world();
	const otto = await at.otto();
	const done = await newJob(otto, "Job done", { ...REPORTED, session: await at.session("Done") });
	const { changedAt } = await jobNow(done);
	await opened(at, at.inShop);
	const jobs = await region(at, "Jobs");
	await at.user.click(await jobs.findByRole("button", { name: "Send back" }));
	const sheet = within(await at.screen.findByRole("dialog"));
	const send = sheet.getByRole<HTMLButtonElement>("button", { name: "Send back" });
	assert.ok(send.disabled || send.getAttribute("aria-disabled") === "true", "without a note nothing is sent");
	await at.user.type(sheet.getByLabelText("What is still missing?"), "It is still slow.");
	await at.user.click(send);
	await closedSheet(at);
	assert.deepEqual(calls(at, "send"), [{ reportedAt: changedAt, note: "It is still slow." }]);
	await waitFor(() => assert.ok(jobs.queryByRole("button", { name: "Send back" }) === null));
	await at.user.click(jobs.getByRole("button", { name: "Details" }));
	await jobs.findByText(/^Earlier report, sent back by/);
	jobs.getByText("The cart is fast.");
	jobs.getByText("It is still slow.");
});

it("names the branch of a job's own worktree, with a link to the diff", async () => {
	const at = await world();
	const session = await at.session("Done");
	const job = await newJob(await at.otto(), "Job done", { ...REPORTED, session });
	const own = await newWorktree(at.team, "Shop");
	await opened(at, at.inShop);
	const jobs = await region(at, "Jobs");
	await jobs.findByText(/^What it changed can't be told apart/);
	assert.equal(jobs.queryByRole("link", { name: /^Changes/ }), null);
	await moveSession(session, own);
	const link = await jobs.findByRole("link", { name: "Changes on job-fix" });
	assert.match(hrefOf(link), /~side\/pi\.vcs\.changes/);
	await stepJob(job, dropped("accepted"));
	await waitFor(() => assert.equal(jobs.queryByRole("link", { name: /^Changes on/ }), null));
});

it("says of a job closed before its note could be sent that the note was not sent", async () => {
	const at = await world();
	const gone: Step = { ...dropped("dropped"), why: "gone", detail: BACK_UNSENT };
	await newJob(await at.otto(), "Job gone", { ...gone, session: await at.session("Gone") });
	await opened(at, at.inShop);
	const jobs = await region(at, "Jobs");
	await at.user.click(await jobs.findByRole("button", { name: /closed/i }));
	await jobs.findByText(/^The note this job was sent back with was not sent/);
});

it("shows a note that was not sent to its writer alone once the session is deleted", async () => {
	const at = await world();
	const otto = await at.otto();
	for (const [title, writer, note] of [
		["Job mine", at.person, "My own words."],
		["Job theirs", "someone" as PersonId, "Their words."],
	] as const)
		await sendBackToNobody(
			await newJob(otto, title, { ...REPORTED, session: await at.session(title) }),
			writer,
			note,
		);
	await opened(at, at.inShop);
	const jobs = await region(at, "Jobs");
	await at.user.click(await jobs.findByRole("button", { name: /closed/i }));
	const said = async (title: string) => {
		const li = (await jobs.findByText(title)).closest("li")!;
		await at.user.click(within(li).getByRole("button", { name: "Details" }));
		await at.loaded();
		return li.textContent!;
	};
	const mine = await said("Job mine");
	assert.match(mine, /was not sent\. It is under Details.*Note, not sentMy own words\./);
	const theirs = await said("Job theirs");
	assert.doesNotMatch(theirs, /not sent|Their words|sent back/);
	for (const text of [mine, theirs]) {
		assert.match(text, /You can't open its session/);
		assert.doesNotMatch(text, /The cart is fast|12 passed/);
	}
});

it("keeps the note when the job changed while it was written, and says so", async () => {
	const at = await world();
	const done = await newJob(await at.otto(), "Job done", { ...REPORTED, session: await at.session("Done") });
	await opened(at, at.inShop);
	const jobs = await region(at, "Jobs");
	await at.user.click(await jobs.findByRole("button", { name: "Send back" }));
	const sheet = within(await at.screen.findByRole("dialog"));
	const note = sheet.getByLabelText<HTMLTextAreaElement>("What is still missing?");
	await at.user.type(note, "Too slow.");
	await stepJob(done, { state: "reported", report: { outcome: "done", summary: "Newer.", evidence: "x" } });
	await jobs.findByText("Newer.");
	await at.user.click(sheet.getByRole("button", { name: "Send back" }));
	await sheet.findByText(/The job changed since you opened this/);
	assert.equal(note.value, "Too slow.");
	assert.equal((await jobNow(done)).report!.summary, "Newer.");
});

it("lists a bot's jobs with what can be done, the closed ones folded, and the project's rule", async () => {
	const at = await world();
	const otto = await at.otto();
	const asker = await newSession(at.pi, "Ann's");
	const above = { ...otto, asker, coordinatorName: "Ann", coordinator: await newCoordinator(at.pi, "Ann", [asker]) };
	await newJob(otto, "Job old", dropped("accepted"));
	await newJob(above, "Job theirs", { state: "running" });
	const busy = await newJob(otto, "Job busy", { state: "running", session: await at.session("Busy") });
	const { request } = await jobNow(await newJob(otto, "Job new", { state: "asked" }));
	await opened(at, at.inShop);
	const jobs = await region(at, "Jobs");
	assert.match(
		hrefOf(await jobs.findByRole("link", { name: "Answer" })),
		new RegExp(`${at.shop.project}.*~inbox/${request}`),
	);
	jobs.getByText(/^Working · Otto/);
	jobs.getByText(/^Working · A coordinator/);
	const own = jobs.getByText("Job busy").closest("li")!;
	await at.user.click(within(own).getByRole("button", { name: "Stop" }));
	await jobs.findByText(/^Stopped/);
	assert.deepEqual(calls(at, "stopJob"), [{ job: busy }]);
	assert.ok(jobs.queryByText("Job old") === null);
	await at.user.click(jobs.getByRole("button", { name: "1 closed job" }));
	await jobs.findByText("Job old");
	jobs.getByText("Ask first");
});

it("offers what can be done with a job only where the server says that the reader may", async () => {
	const at = await world();
	const otto = await at.otto();
	const jobs = await Promise.all(
		["Job busy", "Job theirs"].map(async (title) => ({
			...(await jobNow(await newJob(otto, title, { state: "running" }))),
			state: "running" as const,
			canAct: title === "Job busy",
			hidden: false,
		})),
	);
	// The reader is Editor of the bot of both.
	at.render(<JobsPart hold={{ kind: "ready", held: { data: { jobs } } }} names="coordinator" />);
	await button(at, "Stop");
	await at.loaded();
	at.screen.getByText("Job theirs");
	assert.deepEqual(
		at.screen.getAllByRole("button").map((one: HTMLElement) => one.textContent),
		["Stop", "Drop", "Details", "Details"],
	);
});

it("shows a job that was stopped or dropped as stopping, with the agents still at work, until all have ended", async () => {
	const at = await world();
	const otto = await at.otto();
	const still = { state: "running", why: "run-stopped", detail: "helper", canAct: true, hidden: false } as const;
	const jobs = [
		{ ...(await jobNow(await newJob(otto, "Job stopped", { state: "running" }))), ...still },
		{ ...(await jobNow(await newJob(otto, "Job dropped", dropped("dropped")))), ...still },
	];
	at.render(<JobsPart hold={{ kind: "ready", held: { data: { jobs } } }} names="coordinator" />);
	await button(at, "Drop");
	await at.loaded();
	assert.equal(at.screen.getAllByText(/^Stopping/).length, 2);
	assert.equal(at.screen.getAllByText("Not ended yet: helper. It is tried again until it ends.").length, 2);
	assert.ok(at.screen.queryByText(/^(Stopped|Dropped)/) === null);
	assert.deepEqual(
		at.screen.getAllByRole("button").map((one: HTMLElement) => one.textContent),
		["Drop", "Details", "Details"],
	);
});

it("keeps the requests in sight when the jobs can't be read, and says so", async () => {
	const at = await world();
	await ask(await at.session("Fix the cart"), "Which cart?");
	at.calls.refuseHolds(JobsForMe, "The jobs can't be read.");
	await opened(at);
	const needs = await region(at, "Needs you");
	await needs.findByRole("link", { name: "Which cart?" });
	needs.getByText("The jobs can't be read.");
});

for (const [who, name] of [
	["a bot", "Mara"],
	["a coordinator", "Otto"],
] as const)
	it(`shows ${who} to a person who may not follow its jobs`, async () => {
		const at = await world();
		const otto = await at.otto();
		await newJob(otto, "Job done", { state: "running" });
		unfollowed(at);
		const thing = otto.coordinator;
		await opened(at, who === "a bot" ? at.inShop : { focus: { kind: "thing", workspace: at.team, thing } });
		await at.screen.findByRole("heading", { name });
		await button(at, "Edit");
		assert.ok(at.screen.queryByText("Job done") === null);
	});

it("lets a guest of one project go from its bot to the list, which a phone shows alone, and back", async () => {
	const at = await world({ as: "outsider" });
	const party = { kind: "person", person: at.person } as const;
	await at.things.setRole({ workspace: at.shop.project, party, role: "editor", source: BY, by: BY });
	await at.otto();
	await ask(await at.session("Fix the cart"), "Which cart?");
	const guest: Place = { focus: at.inShop.focus!, path: at.inShop.path!.slice(1) };
	const picked = () => document.querySelector("[data-picked]") !== null;
	await opened(at, guest);
	const back = hrefOf((await at.screen.findByText("All bots")).closest("a")!);
	const toBot = hrefOf((await rowOf(at, "Mara")).getAllByRole("link")[0]!);
	assert.ok(picked());
	assert.notEqual(back, toBot);
	assert.match(back, /\/~list\?/);
	assert.deepEqual(botsRoute.parse(["~list"]), { value: "list", inner: [] });
	await opened(at, { ...guest, route: "list" });
	await region(at, "Needs you");
	assert.ok(!picked());
	await rowOf(at, "Mara");
	assert.ok(at.screen.queryByText("Otto") === null, "a coordinator above the project is not named");
});

it("leaves out only the question a job waits for, not what else its session asks", async () => {
	const at = await world();
	const otto = await at.otto();
	const session = await at.session("Fix the cart");
	await askJob(otto, "Speed");
	await propose(bot(at.shop), session, "Kind.");
	await ask(session, "Which cart?");
	await askCall(session, "bash");
	const [other, text, question, call] = [
		"Otto wants to open a job in Shop: Speed",
		"An agent proposes a new role or soul for Mara",
		"Which cart?",
		"A coordinator wants to use bash",
	] as const;
	const job = await newJob(otto, "Job wait", { state: "waiting", session });
	await opened(at);
	const needs = await region(at, "Needs you");
	const shown = () => [call, question, text, other].filter((one) => needs.queryByText(one) !== null);
	needs.getByText("Job wait");
	assert.deepEqual(shown(), [call, text, other]);
	await stepJob(job, { state: "stopped" });
	await waitFor(() => assert.deepEqual(shown(), [call, question, text, other]));
	needs.getByText("Job wait");
});

it("shows five of all that needs the reader, and the rest with a press", async () => {
	const at = await world();
	const otto = await at.otto();
	for (const title of ["7", "6", "5", "4", "3", "2"]) await askJob(otto, title);
	await askJob({ ...otto, ...(await newProject(at.team, "Docs")) }, "1");
	await opened(at);
	await newJob(otto, "Failed", { state: "failed", why: "run-failed" });
	const rows = async () => (await region(at, "Needs you")).getAllByRole("listitem").length;
	const more = await at.screen.findByRole("button", { name: "3 more" });
	assert.equal(await rows(), 5);
	await at.user.click(more);
	assert.equal(await rows(), 8);
	(await region(at, "Needs you")).getByText("Failed");
	await at.user.click(await at.screen.findByRole("button", { name: "Show less" }));
	assert.equal(await rows(), 5);
});

it("shows no section when nothing needs the reader", async () => {
	const at = await world();
	await opened(at);
	await rowOf(at, "Mara");
	assert.ok(at.screen.queryByText("Needs you") === null);
});

it("says that an agent proposes a text", async () => {
	const at = await world();
	const { request } = await propose(bot(at.shop), await at.session("Fix the cart"), "Kind.");
	await opened(at, at.inShop);
	const look = await at.screen.findByRole("link", { name: "Look at it" });
	assert.match(hrefOf(look), new RegExp(`${at.shop.project}.*~inbox/${request}`));
});

it("says that a proposed text was not applied", async () => {
	const at = await world();
	const proposal = await propose(bot(at.shop), await at.session("Fix the cart"), "Kind.");
	await settle(at.shop.bot, { ...proposal, request: null, state: "changed" });
	await opened(at, at.inShop);
	await at.screen.findByText(/not applied: the bot had changed meanwhile/);
});

/** A form as Pi's Inbox shows it. */
const formProps = <P,>(input: unknown, sent: unknown[]) =>
	({
		input,
		canAnswer: true,
		compact: false,
		pending: false,
		refreshing: false,
		failed: false,
		answer: async (value: unknown) => void sent.push(value),
		decline: async () => void sent.push("declined"),
	}) as P;

it("writes out on a job's request what would hide in its goal or turn it round", async () => {
	const at = await world();
	const text = { title: "T", goal: "One\u202e two\u{e0101}\rthree\nfour é", doneWhen: "Seen\u2066." };
	const input = {
		job: "x",
		workspace: at.shop.project,
		bot: at.shop.bot,
		coordinator: "Otto",
		project: "Shop",
		...text,
	};
	at.render(<JobForm {...formProps<Parameters<typeof JobForm>[0]>(input, [])} />);
	await at.loaded();
	const shown = [...document.querySelectorAll("dd")].map(({ textContent }) => textContent);
	assert.deepEqual(shown, ["One\\u{202e} two\\u{e0101}\\u{d}three\nfour é", "Seen\\u{2066}."]);
});

const drawJob = async (at: At, job: string, sent: unknown[]) => {
	const { project: workspace, projectName: project, bot, coordinatorName: coordinator, ...rest } = await jobNow(job);
	const { title, goal, doneWhen } = rest;
	const input = { job, workspace, bot, coordinator, project, title, goal, doneWhen };
	at.render(<JobForm {...formProps<Parameters<typeof JobForm>[0]>(input, sent)} />);
	await at.loaded();
};

it("offers only Decline for a job that no longer waits for an answer", async () => {
	const at = await world();
	const job = await newJob(await at.otto(), "Job new", { state: "asked" });
	await stepJob(job, { ...dropped("dropped"), request: null });
	const sent: unknown[] = [];
	await drawJob(at, job, sent);
	await at.screen.findByText("This job no longer waits for an answer. Approving it would open nothing.");
	for (const name of ["Approve", "Always allow in this project"])
		assert.equal(((await button(at, name)) as HTMLButtonElement).disabled, true, name);
	await at.user.click(await button(at, "Decline"));
	assert.deepEqual(sent, ["declined"]);
});

it("frames Open session, not Accept, for a job that nothing proves", async () => {
	const at = await world();
	const otto = await at.otto();
	const session = await at.session("Landing");
	await newJob(otto, "Job done", { ...REPORTED, session });
	await newJob(otto, "Job bad", { state: "failed", why: "run-failed", request: "q2" as never, session });
	await newJob(otto, "Job cut", { ...STOPPED, session });
	await opened(at, at.inShop);
	const all = await at.screen.findByRole("region", { name: "Jobs" });
	const jobs = within(all);
	await waitFor(() => assert.equal(jobs.getAllByRole("button", { name: "Accept" }).length, 3));
	const order = [...all.querySelectorAll("[data-bot-job]")].map((row) =>
		[...row.querySelectorAll("a, button")].map((x) => x.textContent).filter((x) => /Accept|Open session/.test(x!)),
	);
	assert.ok(jobs.queryByRole("link", { name: "Answer" }) === null, "its request was answered");
	const unproven = ["Open session", "Accept"];
	assert.deepEqual(order, [unproven, unproven, ["Accept", "Open session"]]);
});

it("says of a job closed because its session was taken away that nothing was stopped there", async () => {
	const at = await world();
	const session = await at.session("Landing");
	await newJob(await at.otto(), "Job gone", { ...dropped("dropped"), why: "gone", session });
	await opened(at, at.inShop);
	await at.user.click(await button(at, "1 closed job"));
	await at.screen.findByText(
		/made private\. Its agents were not stopped: where the session is still there, they may go on\./,
	);
});

it("asks whether a coordinator may open a job, with its goal and when it is done", async () => {
	const at = await world();
	const sent: unknown[] = [];
	await drawJob(at, await newJob(await at.otto(), "Job new", { state: "asked" }), sent);
	await at.screen.findByText("Make the cart fast.");
	await at.screen.findByText("The cart opens within a second.");
	await at.screen.findByText(
		/^Approving also allows a push, publish, deploy, merge or delete that the goal asks for\./,
	);
	for (const name of ["Approve", "Always allow in this project", "Decline"])
		await at.user.click(await button(at, name));
	assert.deepEqual(sent, [{ choice: "approve" }, { choice: "always" }, "declined"]);
});

/** The form of a proposed text for Mara, as her session's agent asks. */
const drawProposal = async (at: At, sent: unknown[], text = "Kind.") => {
	const { id: proposal, now, next } = await propose(bot(at.shop), await at.session("Fix the cart"), text);
	const thing = { kind: "bot", id: at.shop.bot };
	const input = { proposal, workspace: at.shop.project, thing, name: "Mara", now, next };
	at.render(<ProfileForm {...formProps<Parameters<typeof ProfileForm>[0]>(input, sent)} />);
	await at.loaded();
};

it("compares a proposed text with the one now, and offers no Apply once the bot changed", async () => {
	const at = await world();
	const sent: unknown[] = [];
	await drawProposal(at, sent);
	const soul = await region(at, "Soul");
	soul.getByText("Terse.");
	soul.getByText("Kind.");
	assert.ok(at.screen.queryByRole("region", { name: "Role" }) === null, "only what changes");
	await at.user.click(await button(at, "Apply"));
	assert.deepEqual(sent, [{}]);
	await editBot(bot(at.shop), { rev: 1, soul: "Theirs." });
	await at.screen.findByText(/can't be applied any more/);
	assert.equal(((await button(at, "Apply")) as HTMLButtonElement).disabled, true);
});

it("writes out what would hide in a proposed text or in the one now, or turn it round", async () => {
	const at = await world();
	await editBot(bot(at.shop), { rev: 1, soul: "Ter\u200bse." });
	await drawProposal(at, [], "Kind.\u202e Never\nask.\u{e0041}");
	const soul = await region(at, "Soul");
	soul.getByText("Ter\\u{200b}se.");
	const next = soul.getByText(/^Kind\./);
	assert.equal(next.textContent, "Kind.\\u{202e} Never\nask.\\u{e0041}", "its lines stay");
});

it("offers no Apply once the bot changed, also to a person who may not follow its proposals", async () => {
	const at = await world();
	unfollowed(at);
	await drawProposal(at, []);
	assert.equal(((await button(at, "Apply")) as HTMLButtonElement).disabled, false);
	await editBot(bot(at.shop), { rev: 1, soul: "Theirs." });
	await at.screen.findByText(/can't be applied any more/);
});

it("opens the role form for the session the address asks for, and gives it a preset", async () => {
	const at = await world();
	const fix = await at.session("Fix the cart");
	await opened(at, {
		focus: { kind: "workspace", workspace: asPlace(fix) },
		path: [...at.inShop.path!, row(asPlace(fix), SessionWorkspace.name, "Fix the cart")],
		route: "role",
	});
	await at.user.click(await button(at, "Reviewer"));
	await at.user.click(await button(at, "Save"));
	await closedSheet(at);
	const [role, ...more] = calls(at, "setRole") as SpecialRole[];
	assert.deepEqual(
		[role!.session, role!.name, role!.icon, role!.rev, more],
		[fix, "Reviewer", "shield", undefined, []],
	);
	await button(at, "Edit Reviewer");
});

it("changes a role at the revision read, and takes it away", async () => {
	const at = await world();
	const land = await at.session("Landing");
	const { rev } = await setRole(bot(at.shop), { session: land, ...ROLE });
	await opened(at, at.inShop);
	await at.user.click(await button(at, "Edit Lander"));
	await at.user.click(await button(at, "Crown"));
	await at.user.click(await button(at, "Save"));
	await closedSheet(at);
	const [role, ...more] = calls(at, "setRole") as SpecialRole[];
	assert.deepEqual([role!.session, role!.icon, role!.rev, more], [land, "crown", rev, []]);
	await at.loaded();
	await at.user.click(await button(at, "Remove the role Lander"));
	const sheet = within(await at.screen.findByRole("dialog"));
	await at.user.click(sheet.getByRole("button", { name: "Remove" }));
	await waitFor(() => assert.ok(at.screen.queryByRole("button", { name: "Edit Lander" }) === null));
	assert.deepEqual(calls(at, "removeRole"), [{ session: land }]);
});

it("shows a coordinator and lets a session go", async () => {
	const at = await world();
	const fix = await at.session("Fix the cart");
	const thing: CoordinatorId = await newCoordinator(at.team, "Otto", [fix]);
	await opened(at, { focus: { kind: "thing", workspace: at.team, thing } });
	await at.screen.findByRole("heading", { name: "Otto" });
	await at.user.click(await button(at, "Let Fix the cart go"));
	await waitFor(() => assert.ok(at.screen.queryByRole("button", { name: "Let Fix the cart go" }) === null));
	assert.deepEqual(calls(at, "letGo"), [{ session: fix }]);
});

it("shows a reader everything and offers no change", async () => {
	const at = await world({ as: "viewer" });
	await remember(bot(at.shop), { add: [FRESH] });
	await setRole(bot(at.shop), { session: await at.session("Landing"), ...ROLE });
	const otto = await at.otto();
	await newJob(otto, "Job done", REPORTED);
	await newJob(otto, "Job busy", { state: "running" });
	await opened(at, at.inShop);
	await at.screen.findByText("Prices are in cents.");
	const main = within(at.screen.getByRole("main"));
	await main.findByText("Job done");
	await main.findByText("Job busy");
	await main.findByText("Lander");
	assert.deepEqual(
		main.getAllByRole("button").map((one) => one.textContent),
		["Details", "Details", "Changes"],
		"each job's and the memory's",
	);
});

it("says that a project's bot was deleted, and offers a new one", async () => {
	const at = await world();
	await at.things.remove({ workspace: at.shop.project, thing: at.shop.bot });
	await opened(at, at.inShop);
	await at.screen.findByText(/has no bot/);
	await button(at, "Make its bot");
});

it("gives an unedited bot a look of its own, the same each time, and keeps one that was picked", () => {
	const first: Look = { color: "#6366f1", shape: "round", expression: "curious", motion: "calm" };
	assert.deepEqual(lookOf("a", { edited: false, look: first }), lookFrom("a"));
	assert.notDeepEqual(lookFrom("a"), lookFrom("b"));
	assert.deepEqual(lookOf("a", { edited: false, look: LOOK }), LOOK);
	assert.deepEqual(lookOf("a", { edited: true, look: first }), first);
});

it("sends only the setting that was changed, not the ones beside it", async () => {
	const at = await componentPage();
	const sent: unknown[] = [];
	const held = {
		data: {
			settings: { ...FIRST_SETTINGS, dream: { ...FIRST_SETTINGS.dream, model: { provider: "p", model: "m" } } },
		},
		can: { edit: { set: async (next: unknown) => void sent.push(next) } },
	};
	at.render(
		<Settings {...({ held, readOnly: false, workspace: at.team } as unknown as Parameters<typeof Settings>[0])} />,
	);
	for (const name of [
		...[/^Pause every bot/, /^Look at projects/, /^Try a failed job/, /^Microphone/, /^Read answers/],
		...[/^Dream Mode/, /^Use the model of/, /^Archive idle sessions/],
	]) {
		const before = sent.length;
		await at.user.click(await at.screen.findByRole("switch", { name }));
		await waitFor(() => assert.equal(sent.length, before + 1));
	}
	assert.deepEqual(sent, [
		{ paused: true },
		{ looks: { on: true } },
		{ retries: 0 },
		{ voice: { listen: true } },
		{ voice: { speak: true } },
		{ dream: { on: true } },
		{ dream: { model: null } },
		{ archive: { on: true } },
	]);
});

it("reads its piece of the address, and offers the rail's items where they apply", () => {
	assert.deepEqual(botsRoute.parse(botsRoute.format("role")), { value: "role", inner: [] });
	assert.equal(botsRoute.parse(["else"]), undefined);
	const on = (workspaceKind: string, kind = "present") =>
		RAIL_ACTIONS.filter((one) =>
			one.appliesTo!({ kind: "workspace", workspaceKind, presence: { kind } } as never),
		).map(({ id }) => id);
	assert.deepEqual(on(Project.name), ["beowulf.bots.open-bot"]);
	assert.deepEqual(on(SessionWorkspace.name), ["beowulf.bots.set-role"]);
	assert.deepEqual(on(Project.name, "inert"), []);
});
