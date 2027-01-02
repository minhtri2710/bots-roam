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
import { WHY_PASSED_ON } from "../calendar/text.ts";
import {
	AsksForMe,
	BotKind,
	type CoordinatorId,
	CoordinatorKind,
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
import { mark } from "../remind/test/page.node.ts";
import { BotsAppView, type BotsRoute, botsRoute } from "../view/app.tsx";
import { dreamsIdle, lookOf } from "../view/data.ts";
import { JobsPart } from "../view/jobs.tsx";
import { lookFrom } from "../view/look.ts";
import { QuestionForm } from "../view/questions.tsx";
import { QuietForm } from "../view/quiet.tsx";
import { RAIL_ACTIONS } from "../view/rail.tsx";
import { JobForm, LeaveForm, ProfileForm } from "../view/requests.tsx";
import { Settings } from "../view/settings.tsx";
import { unfollowed } from "./unfollowed.ts";
import {
	archivePlace,
	ask,
	askCall,
	askJob,
	askLeave,
	askQuestion,
	beginLeave,
	beQuiet,
	coordinatorProfileOf,
	dreamt,
	dreamtWithNews,
	editBot,
	editCoordinator,
	type JobOf,
	jobNow,
	letJobsBegin,
	lookAtJob,
	memoryOf,
	moveSession,
	nameLeave,
	needLeave,
	newCoordinator,
	newJob,
	newProject,
	newSession,
	newWorktree,
	pauseCoordinator,
	placeName,
	profileOf,
	propose,
	remember,
	rememberUnchecked,
	renamePlace,
	type Shop,
	sayProgress,
	sendBackAs,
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
	await (await rowOf(at, "Mara")).findByText("Shop · 1 waiting for you · 1 working");
	await (await rowOf(at, "Otto")).findByText("Paused · 1 session");
	await (await rowOf(at, "Docs")).findByText("No bot · No sessions");
	const faceIn = async (name: string) =>
		(await rowOf(at, name)).getByText(name).closest("li")!.querySelector<SVGElement>("[data-bot-avatar]")!.dataset;
	assert.deepEqual([(await faceIn("Mara")).expression, (await faceIn("Otto")).expression], ["surprised", "sleepy"]);
	await at.user.click(await button(at, "Sessions of Mara"));
	const mara = await rowOf(at, "Mara");
	await mara.findByText("Lander");
	const sessions = mara.getAllByRole("link").slice(1);
	assert.match(sessions[0]!.textContent!, /Lander.*Landing · Working/);
	assert.equal(sessions[0]!.querySelectorAll("[data-role-icon=merge]").length, 1);
	assert.match(sessions[1]!.textContent!, /Fix the cart.*Waiting for you/);
	assert.match(hrefOf(sessions[1]!), /pi\.coding\.app/);
});

it("says of a project all that is true of its bot, and by its face the first of it", async () => {
	const at = await world();
	const otto = await at.otto();
	await opened(at);
	const shows = async (words: string, expression: string) => {
		const row = await rowOf(at, "Mara");
		await row.findByText(words);
		const face = row.getByText(words).closest("li")!.querySelector<SVGElement>("[data-bot-avatar]");
		assert.equal(face!.dataset.expression, expression, words);
	};
	const first = await newJob(otto, "Fix the cart", { state: "failed", why: "run-failed" });
	await newJob(otto, "Fix the total", { state: "failed", why: "run-failed" });
	const works = await newJob(otto, "Fix the shelf", { state: "running" });
	await shows("Shop · 2 failed · 1 working · No sessions", "sad");
	const jobs = await region(at, "Needs you");
	const details = await jobs.findAllByRole("button", { name: "Details" });
	// Both in the same moment: neither look is lost.
	for (const one of details) one.click();
	await shows("Shop · 2 waiting for you · 1 working · No sessions", "surprised");
	await stepJob(first, { state: "closed", closed: { outcome: "dropped", by: { kind: "plugin" }, note: "" } });
	await shows("Shop · 1 waiting for you · 1 working · No sessions", "surprised");
	await stepJob(works, { state: "closed", closed: { outcome: "accepted", by: { kind: "plugin" }, note: "" } });
	await shows("Shop · 1 waiting for you · Just done · No sessions", "surprised");
});

it("counts a job and the session that is still at work in it once", async () => {
	const at = await world();
	const session = await at.session("Fix the cart");
	await at.things.setFacts({ row: asPlace(session), kind: SessionWorkspace.name, attention: "working" });
	const job = await newJob(await at.otto(), "Fix the cart", { state: "running", session });
	await opened(at);
	await (await rowOf(at, "Mara")).findByText("Shop · 1 working");
	await stepJob(job, REPORTED);
	await (await rowOf(at, "Mara")).findByText("Shop · 1 waiting for you");
	await stepJob(job, { state: "failed", why: "run-failed" });
	await (await rowOf(at, "Mara")).findByText("Shop · 1 failed");
});

it("says of a project only that it is read until it is known what needs its reader", async () => {
	const at = await world();
	await newJob(await at.otto(), "Fix the cart", { state: "failed", why: "run-failed" });
	await ask(await at.session("Fix the total"), "Which total?");
	const seen: (string | null)[] = [];
	const watch = new MutationObserver(() =>
		seen.push(...[...document.querySelectorAll("[data-bot-state]")].map(({ textContent }) => textContent)),
	);
	watch.observe(document.body, { subtree: true, childList: true, characterData: true });
	const open = at.calls.hold(AsksForMe, "open");
	at.draw();
	await open.made;
	// The page may ask again meanwhile, and that isn't held: from then on all is known.
	await new Promise((done) => setTimeout(done, 300));
	open.release();
	await (await rowOf(at, "Mara")).findByText("Shop · 1 waiting for you · 1 failed");
	watch.disconnect();
	assert.deepEqual(
		seen.filter((text) => text?.startsWith("Shop") && /failed/.test(text) && !/waiting/.test(text)),
		[],
	);
});

it("says that a session asks which isn't among the first of its project's list", async () => {
	const at = await world();
	const old = await at.session("Old one");
	await newJob(await at.otto(), "Fix the cart", { state: "running", session: old });
	await ask(old, "Which cart?");
	for (let n = 0; n < 55; n++) await at.session(`Newer ${n}`);
	await opened(at, at.inShop);
	await (await rowOf(at, "Mara")).findByText("Shop · 1 waiting for you");
	await waitFor(() => assert.equal(document.querySelector("[data-bot-now]")?.textContent, "Needs you: Old one"));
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
	await at.user.click(await button(at, "Edit"));
	await at.user.type(await at.screen.findByRole("textbox", { name: "Name" }), "!");
	await at.user.click(await button(at, "Save"));
	await closedSheet(at);
	assert.deepEqual(calls(at, "editProfile").at(-1), { rev: 2, name: "Mia!", ...TEXT }, "no look that wasn't picked");
	await at.user.click(await button(at, "Pause"));
	await at.screen.findByText(/^Paused\. /);
	assert.deepEqual(calls(at, "pause"), [{ paused: true }]);
});

for (const who of ["a bot", "a coordinator"])
	it(`says on the page of ${who} how it is, in words and by its face, and edits the look that was picked`, async () => {
		const at = await world();
		const otto = await at.otto();
		const isBot = who === "a bot";
		const look = { ...LOOK, expression: "curious" } as const;
		await editBot(bot(at.shop), { rev: 1, look });
		await editCoordinator(at.team, otto.coordinator, { rev: 0, look });
		const job = await newJob(otto, "Fix the cart", { state: "running" });
		await opened(at, isBot ? at.inShop : { focus: { kind: "thing", workspace: at.team, thing: otto.coordinator } });
		const now = () => document.querySelector("[data-bot-now]")?.textContent;
		const face = () =>
			document.querySelector<SVGElement>("[data-bot-page] header [data-bot-avatar]")?.dataset.expression;
		const shows = (words: string | undefined, expression: string) =>
			waitFor(() => assert.deepEqual([now(), face()], [words, expression]));
		await shows(isBot ? "Working on Fix the cart" : "1 job at work", "focused");
		await stepJob(job, { state: "failed", why: "run-failed" });
		await shows(isBot ? "Failed: Fix the cart" : "1 job failed", "sad");
		await at.user.click(await button(at, "Edit"));
		const sheet = within(await at.screen.findByRole("dialog"));
		assert.equal((await sheet.findByRole("button", { name: "Curious" })).ariaPressed, "true");
		const preview = [...document.querySelectorAll<SVGElement>("[role=dialog] [data-bot-avatar][width='72']")];
		assert.deepEqual(
			preview.map(({ dataset }) => dataset.expression),
			["curious"],
		);
		await at.user.type(await sheet.findByRole("textbox", { name: "Name" }), "!");
		await at.user.click(sheet.getByRole("button", { name: "Save" }));
		await closedSheet(at);
		const stored = isBot ? await profileOf(bot(at.shop)) : await coordinatorProfileOf(at.team, otto.coordinator);
		assert.deepEqual(stored.look, look);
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

/** How many coordinators and sessions the page made, and how many of these took one on. */
const madeBy = (at: ComponentPage) => ["makeThing", "makeWorkspace", "takeOn"].map((name) => calls(at, name).length);
const nameIt = async (at: ComponentPage, name: string) =>
	at.user.type(await at.screen.findByRole("textbox", { name: "Name" }), name);
const lastMove = (at: ComponentPage) => at.moves.at(-1)?.to ?? "";

it("asks for a new coordinator's name and look first, the rest folded, and keeps what is written there", async () => {
	const at = await opened(await world());
	await at.user.click(await button(at, "New coordinator"));
	await nameIt(at, "Ann");
	await button(at, "Surprise me");
	assert.equal(at.screen.queryByRole("textbox", { name: "Role" }), null);
	assert.equal(at.screen.queryByRole("group", { name: "Shape" }), null);
	const rest = await button(at, "Role, soul and details of the look");
	await at.user.click(rest);
	await at.user.type(await at.screen.findByRole("textbox", { name: "Role" }), "Keeper");
	await at.screen.findByRole("group", { name: "Shape" });
	await at.user.click(rest);
	assert.equal(at.screen.queryByRole("textbox", { name: "Role" }), null);
	await at.user.click(await button(at, "Save"));
	await waitFor(() => assert.deepEqual(madeBy(at), [1, 1, 1]));
	const { name, input } = calls(at, "makeThing")[0] as { name: string; input: { role: string } };
	assert.deepEqual([name, input.role], ["Ann", "Keeper"]);
});

it("has every field in sight when a coordinator is edited", async () => {
	const at = await world();
	const { coordinator } = await at.otto();
	await opened(at, { focus: { kind: "thing", workspace: at.team, thing: coordinator } });
	await at.user.click(await button(at, "Edit"));
	for (const name of ["Name", "Role", "Soul"]) await at.screen.findByRole("textbox", { name });
	for (const name of ["Color", "Shape", "Expression", "Motion"]) await at.screen.findByRole("group", { name });
	assert.equal(at.screen.queryByRole("button", { name: "Role, soul and details of the look" }), null);
});

it("gives a new coordinator a chat and opens it, once also when Save is pressed twice", async () => {
	const at = await opened(await world());
	await at.user.click(await button(at, "New coordinator"));
	await nameIt(at, "Ann");
	await at.user.dblClick(await button(at, "Save"));
	await closedSheet(at);
	await at.loaded();
	assert.deepEqual(madeBy(at), [1, 1, 1]);
	const { session } = calls(at, "takeOn")[0] as { session: SessionId };
	assert.ok(lastMove(at).includes(session), lastMove(at));
	assert.equal((calls(at, "makeWorkspace")[0] as { name: string }).name, "Ann");
	await waitFor(() => assert.equal(calls(at, "greet").length, 1));
});

it("goes on with the new coordinator when its chat couldn't be made, as it is written now", async () => {
	const at = await opened(await world());
	at.calls.refuse(Workspace, "makeWorkspace", invalid("args", "bots: no room"));
	await at.user.click(await button(at, "New coordinator"));
	await nameIt(at, "Ann");
	await at.user.click(await button(at, "Save"));
	await at.screen.findByText(/no room/);
	assert.deepEqual(madeBy(at), [1, 1, 0]);
	await nameIt(at, "a");
	await at.user.click(await button(at, "Save"));
	await closedSheet(at);
	assert.deepEqual(madeBy(at), [1, 2, 1]);
	assert.equal((calls(at, "editProfile")[0] as { name: string }).name, "Anna");
	assert.equal((calls(at, "makeWorkspace")[1] as { name: string }).name, "Anna");
	await at.screen.findByRole("link", { name: /^Anna/ });
});

/** A new coordinator Ann whose chat was refused: its form is still open. */
async function halfway(at: At, why = "no room"): Promise<CoordinatorId> {
	at.calls.refuse(Workspace, "makeWorkspace", invalid("args", `bots: ${why}`));
	await at.user.click(await button(at, "New coordinator"));
	await nameIt(at, "Ann");
	await at.user.click(await button(at, "Save"));
	await at.screen.findByText(/no room/);
	const link = await at.screen.findByRole("link", { name: /^Ann/, hidden: true });
	return /\/t\/([0-9a-f-]{36})/.exec(hrefOf(link))![1] as CoordinatorId;
}

for (const renamed of [undefined, "Mine"])
	it(
		renamed
			? "leaves the chat it made the name a person gave it"
			: "gives the chat it made the name of the next Save",
		async () => {
			const at = await opened(await world());
			at.calls.refuse(CoordinatorKind, "takeOn", invalid("args", "bots: not now"));
			await at.user.click(await button(at, "New coordinator"));
			await nameIt(at, "Ann");
			await at.user.click(await button(at, "Save"));
			await at.screen.findByText(/not now/);
			const { session } = calls(at, "takeOn")[0] as { session: SessionId };
			const chat = session as unknown as WorkspaceId;
			assert.equal(await placeName(chat), "Ann");
			if (renamed !== undefined) await renamePlace(chat, renamed);
			await nameIt(at, "a");
			await at.user.click(await button(at, "Save"));
			await closedSheet(at);
			await at.loaded();
			assert.deepEqual(madeBy(at), [1, 1, 2]);
			assert.ok(lastMove(at).includes(session), lastMove(at));
			assert.equal(await placeName(chat), renamed ?? "Anna");
		},
	);

it("goes on after the answer to a changed name was lost, also when the name is changed back", async () => {
	const at = await opened(await world());
	await halfway(at);
	const call = at.calls.holdAnswer(CoordinatorKind, "editProfile");
	await nameIt(at, "a");
	await at.user.click(await button(at, "Save"));
	await call.answered;
	call.refuse(invalid("args", "bots: the link broke"));
	await at.screen.findByText(/the link broke/);
	await at.user.clear(await at.screen.findByRole("textbox", { name: "Name" }));
	await nameIt(at, "Ann");
	await at.user.click(await button(at, "Save"));
	await closedSheet(at);
	assert.deepEqual(madeBy(at), [1, 2, 1]);
	await at.screen.findByRole("link", { name: /^Ann(?!a)/ });
});

it("shows what another person changed on the half made coordinator before it writes over it", async () => {
	const at = await opened(await world());
	const coordinator = await halfway(at);
	await editCoordinator(at.team, coordinator, { rev: 0, soul: "Theirs." });
	await nameIt(at, "a");
	await at.user.click(await button(at, "Save"));
	await at.screen.findByText(/changed Ann meanwhile.*Nothing of yours was saved/);
	await at.screen.findByText("Theirs.");
	assert.deepEqual([madeBy(at), calls(at, "editProfile").length], [[1, 1, 0], 0]);
	assert.equal((at.screen.getByRole("textbox", { name: "Name" }) as HTMLInputElement).value, "Anna");
	await new Promise((resolve) => setTimeout(resolve, 850));
	await at.user.click(await button(at, "Save"));
	await closedSheet(at);
	const [edit] = calls(at, "editProfile") as { rev: number; name: string }[];
	assert.deepEqual([edit!.rev, edit!.name, madeBy(at)], [1, "Anna", [1, 2, 1]]);
});

it("keeps what another person changed when nothing was changed in the form", async () => {
	const at = await opened(await world());
	const coordinator = await halfway(at);
	await editCoordinator(at.team, coordinator, { rev: 0, soul: "Theirs." });
	await at.user.click(await button(at, "Save"));
	await closedSheet(at);
	assert.deepEqual([madeBy(at), calls(at, "editProfile")], [[1, 2, 1], []]);
});

it("says that a coordinator is made and only its chat is missing, and opens it", async () => {
	const at = await opened(await world());
	const coordinator = await halfway(at);
	await at.screen.findByText("Ann is made already, only its chat is missing. Save goes on from here.");
	await at.user.click(await button(at, "Open Ann"));
	await closedSheet(at);
	assert.ok(lastMove(at).includes(coordinator), lastMove(at));
	assert.deepEqual(madeBy(at), [1, 1, 0]);
});

it("leaves the reader and another form alone when a cancelled Save ends", async () => {
	const at = await opened(await world());
	const call = at.calls.hold(Workspace, "makeWorkspace");
	await at.user.click(await button(at, "New coordinator"));
	await nameIt(at, "Ann");
	await at.user.click(await button(at, "Save"));
	await call.made;
	await at.user.click(await button(at, "Cancel"));
	await closedSheet(at);
	await at.user.click(await button(at, "New coordinator"));
	await nameIt(at, "Bob");
	const moves = at.moves.length;
	call.release();
	await waitFor(() => assert.equal(calls(at, "greet").length, 1));
	await at.loaded();
	assert.equal((at.screen.getByRole("textbox", { name: "Name" }) as HTMLInputElement).value, "Bob");
	assert.equal(at.moves.length, moves);
	await at.screen.findByRole("link", { name: /^Ann/, hidden: true });
	assert.deepEqual(madeBy(at), [1, 1, 1]);
});

it("keeps what it says about a half made coordinator in its place while Save goes on", async () => {
	const at = await opened(await world());
	await halfway(at);
	const call = at.calls.hold(Workspace, "makeWorkspace");
	await at.user.click(await button(at, "Save"));
	await call.made;
	const says = at.screen.queryByText(/only its chat is missing/) !== null;
	call.release();
	await closedSheet(at);
	assert.equal(says, true);
});

/** The form of a half made Ann, renamed to Anna, as it says that someone else changed her; `after` waits from then on. */
async function noticed(at: At) {
	const coordinator = await halfway(at);
	await editCoordinator(at.team, coordinator, { rev: 0, soul: "Theirs." });
	await nameIt(at, "a");
	await at.user.keyboard("{Enter}");
	await at.screen.findByText(/changed Ann meanwhile/);
	const since = performance.now();
	const name = at.screen.getByRole("textbox", { name: "Name" }) as HTMLInputElement;
	return {
		name,
		edits: () => calls(at, "editProfile").length,
		after: (ms: number) => new Promise((resolve) => setTimeout(resolve, since + ms - performance.now())),
	};
}

it("takes no Save for a moment after it says what someone else changed, however often it is pressed", async () => {
	const at = await opened(await world());
	const { name, edits, after } = await noticed(at);
	await at.user.keyboard("{Enter}b");
	await at.user.click(await button(at, "Save"));
	await after(500);
	await at.user.keyboard("{Enter}");
	assert.deepEqual([edits(), name.value], [0, "Annab"]);
	await after(850);
	assert.equal(edits(), 0);
	await at.user.click(await button(at, "Save"));
	await closedSheet(at);
	assert.deepEqual([edits(), madeBy(at)], [1, [1, 2, 1]]);
});

it("takes no Save from a press that began before that moment was over", async () => {
	const at = await opened(await world());
	const { name, edits, after } = await noticed(at);
	await at.user.mouse.move(await button(at, "Save"));
	await at.user.mouse.down();
	await after(850);
	await at.user.mouse.up();
	await at.loaded();
	assert.equal(edits(), 0, "the button held");
	// Enter held since the first Save: the browser sends the key again and again, and each submits.
	name.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", repeat: true, bubbles: true, cancelable: true }));
	name.form!.requestSubmit();
	await at.loaded();
	assert.equal(edits(), 0, "the key held");
	name.focus();
	await at.user.keyboard("{Enter}");
	await closedSheet(at);
	assert.equal(edits(), 1);
});

it("takes no Save from a press that began before it says what someone else changed", async () => {
	const at = await opened(await world());
	const coordinator = await halfway(at);
	await editCoordinator(at.team, coordinator, { rev: 0, soul: "Theirs." });
	await nameIt(at, "a");
	const save = (await button(at, "Save")) as HTMLButtonElement;
	save.form!.requestSubmit();
	save.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
	await at.screen.findByText(/changed Ann meanwhile/);
	await new Promise((resolve) => setTimeout(resolve, 850));
	save.click();
	await at.loaded();
	assert.equal(calls(at, "editProfile").length, 0);
	await at.user.click(await button(at, "Save"));
	await closedSheet(at);
	assert.equal(calls(at, "editProfile").length, 1);
});

it("opens the chat when Save is pressed twice after a long error", async () => {
	const at = await opened(await world());
	await at.setViewport({ width: 1280, height: 900, phone: false });
	at.calls.refuse(Workspace, "makeWorkspace", invalid("args", `bots: ${"no room here ".repeat(20)}`));
	await at.user.click(await button(at, "New coordinator"));
	await nameIt(at, "Ann");
	await at.user.click(await button(at, "Save"));
	await at.screen.findByText(/no room here/);
	const call = at.calls.hold(Workspace, "makeWorkspace");
	const save = await button(at, "Save");
	const before = save.getBoundingClientRect().top;
	await at.user.click(save);
	await call.made;
	await new Promise((resolve) => setTimeout(resolve, 150));
	const moved = save.getBoundingClientRect().top - before;
	await at.user.mouse.down();
	await at.user.mouse.up();
	call.release();
	await waitFor(() => assert.equal(calls(at, "greet").length, 1));
	await at.loaded();
	assert.deepEqual([moved, madeBy(at)], [0, [1, 2, 1]]);
	assert.match(lastMove(at), /app=pi\.coding\.app/);
});

/** What a second click would press where `save` stood before it was pressed, once the form says `says`. */
async function underSave(at: At, says: RegExp) {
	const save = await button(at, "Save");
	save.scrollIntoView({ block: "nearest" });
	const { left, top, width, height } = save.getBoundingClientRect();
	await at.user.click(save);
	await at.screen.findByText(says);
	await at.loaded();
	return [0.05, 0.5, 0.95].map((part) => {
		const under = document.elementFromPoint(left + width * part, top + height / 2);
		if (under?.closest("[role=dialog] form") == null) return "outside";
		return under.closest("button")?.textContent ?? "nothing";
	});
}

for (const [width, height, phone] of [
	[1280, 900, false],
	[380, 800, true],
] as const)
	it(`has no button that leaves the form where Save was, at ${width}`, async () => {
		const at = await opened(await world());
		await at.setViewport({ width, height, phone });
		const coordinator = await halfway(at);
		await editCoordinator(at.team, coordinator, { rev: 0, soul: "Theirs." });
		await nameIt(at, " who looks after everything in this place and has a very long name");
		for (const under of await underSave(at, /changed Ann meanwhile/))
			assert.ok(["nothing", "Save"].includes(under), under);
		const open = (await button(at, /^Open Ann/)).getBoundingClientRect();
		assert.ok(open.right <= (await button(at, "Save")).getBoundingClientRect().left, "beside Save's column");
	});

it("says that the half made coordinator was deleted, and makes a new one with the next Save", async () => {
	const at = await opened(await world());
	const coordinator = await halfway(at);
	await at.things.remove({ workspace: at.team, thing: coordinator });
	await nameIt(at, "a");
	await at.user.click(await button(at, "Save"));
	await at.screen.findByText(/^Ann is gone: someone deleted it, or you may no longer open it\. Save makes a new one/);
	for (const words of [/no access/, /only its chat is missing/]) assert.equal(at.screen.queryByText(words), null);
	assert.equal(at.screen.queryByRole("button", { name: /^Open Ann/ }), null);
	assert.deepEqual(madeBy(at), [1, 1, 0]);
	at.calls.refuse(Workspace, "makeThing", invalid("args", "bots: not now"));
	await new Promise((resolve) => setTimeout(resolve, 850));
	await at.user.click(await button(at, "Save"));
	await at.screen.findByText(/not now/);
	await at.user.click(await button(at, "Save"));
	await closedSheet(at);
	assert.deepEqual(madeBy(at), [3, 2, 1]);
	assert.equal((calls(at, "makeThing").at(-1) as { name: string }).name, "Anna");
	await waitFor(() => assert.match(lastMove(at), /app=pi\.coding\.app/));
});

for (const [what, says] of [
	["someone else's change", /changed Ann meanwhile/],
	["that it is gone", /^Ann is gone/],
	["a short error", /^bots: no$/],
] as const)
	it(`keeps the form under a second click when ${what} takes the place of a long error`, async () => {
		const at = await opened(await world());
		await at.setViewport({ width: 1280, height: 900, phone: false });
		const coordinator = await halfway(at, "no room here ".repeat(120));
		if (says.test("bots: no")) at.calls.refuse(Workspace, "makeWorkspace", invalid("args", "bots: no"));
		else if (says.test("Ann is gone")) await at.things.remove({ workspace: at.team, thing: coordinator });
		else {
			await editCoordinator(at.team, coordinator, { rev: 0, soul: "Theirs." });
			await nameIt(at, "a");
		}
		for (const under of await underSave(at, says)) assert.ok(["nothing", "Save"].includes(under), under);
	});

for (const [width, height, phone] of [
	[1280, 900, false],
	[380, 800, true],
] as const)
	for (const [what, says] of [
		["someone else's change", /changed Ann meanwhile/],
		["that it is gone", /^Ann is gone/],
	] as const)
		it(`moves Save from under a slow second click when it says ${what}, also after a long error, at ${width}`, async () => {
			const at = await opened(await world());
			await at.setViewport({ width, height, phone });
			const coordinator = await halfway(at, "no room here ".repeat(60));
			if (what === "that it is gone") await at.things.remove({ workspace: at.team, thing: coordinator });
			else await editCoordinator(at.team, coordinator, { rev: 0, soul: "Theirs." });
			await nameIt(at, "a");
			assert.deepEqual(await underSave(at, says), ["nothing", "nothing", "nothing"]);
		});

it("opens the page of a new coordinator where its maker can make no session", async () => {
	const at = await world();
	// The reader has nothing above this session, and a session holds no other.
	const alone = asPlace(await newSession(at.team, "Alone"));
	await opened(at, { path: [row(alone, SessionWorkspace.name, "Alone")] });
	await at.user.click(await button(at, "New coordinator"));
	await nameIt(at, "Ann");
	await at.user.click(await button(at, "Save"));
	await closedSheet(at);
	await at.loaded();
	assert.deepEqual(madeBy(at), [1, 0, 0]);
	assert.match(lastMove(at), /beowulf\.bots/);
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
	const { id } = sent[2] as { id?: string };
	assert.match(id ?? "", /^[\da-f-]{36}$/, "a Save from the form has an id of its own");
	assert.deepEqual(sent.slice(0, 3), [
		{ update: [old] },
		{ remove: [fresh] },
		{ id, add: [{ text: "Ship on Monday.", section: "facts", confidence: "high" }] },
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

it("sends a memory's text again under the same id, and a changed one under a new id", async () => {
	const at = await opened(await world());
	await opened(at, at.inShop);
	await at.user.click(await button(at, "Add an entry"));
	await at.user.type(await at.screen.findByRole("textbox", { name: "Text" }), "Ship.");
	const save = async (nth: number) => {
		// Not as a double click.
		await new Promise((done) => setTimeout(done, 700));
		await at.user.click(await button(at, "Save"));
		await waitFor(() => assert.equal(calls(at, "changeMemory").length, nth));
		await at.loaded();
	};
	for (const nth of [1, 2]) {
		at.calls.refuse(BotKind, "changeMemory", invalid("args", "bots: not now"));
		await save(nth);
	}
	await at.user.type(await at.screen.findByRole("textbox", { name: "Text" }), " Soon.");
	await save(3);
	await closedSheet(at);
	const [first, again, changed] = (calls(at, "changeMemory") as { id: string }[]).map(({ id }) => id);
	assert.equal(again, first);
	assert.notEqual(changed, first);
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
	assert.equal((await at.screen.findAllByText(/^Failed: no credit · Read 1 session, 10 tokens$/)).length, 5);
	await at.screen.findByText("The last 5 dreams failed.");
	assert.ok(at.screen.queryByText(/changed nothing|turn Dream Mode off/) === null);
	at.setLanguage("vi");
	assert.equal((await at.screen.findAllByText(/^Thất bại: no credit · /)).length, 5);
	await at.screen.findByText("5 lần Dream gần nhất đều thất bại.");
});

it("lists each dream with what it read, its tokens, what it changed and what it left", async () => {
	const at = await world();
	const [same, changed] = await dreamtWithNews(bot(at.shop));
	await opened(at, at.inShop);
	await at.screen.findByText("Read 2 sessions, 10 tokens");
	const textOf = (key: string) => document.querySelector(`[data-dream="${key}"]`)!.textContent!;
	await waitFor(() => assert.match(textOf(changed!), /1 added, 1 changed, 1 removed/));
	assert.match(textOf(changed!), /1 session had more than one run takes.*oldest messages of 2 long sessions/);
	assert.match(textOf(changed!), /Not read: 1 session in a place where the dream's model may not be used/);
	assert.match(textOf(same!), /Read 1 session, 10 tokens.*found nothing new worth keeping/);
	await at.screen.findByText("Bots archived 1 session before Dream Mode had read all of it");
});

it("says why a dream read nothing where sessions may hold what is known about a person", async () => {
	const at = await world();
	await dreamt(
		at.shop.bot,
		Array.from({ length: 5 }, () => ({ sessions: [], error: PERSONAL })),
	);
	await opened(at, at.inShop);
	await at.screen.findAllByText(/Read nothing: every session with news may hold what is known about a person/);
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

for (const [language, since] of [
	["en", /^Waiting since .+ · 2h$/],
	["vi", /^Chờ từ .+ · 2\s*(h|giờ)$/],
] as const)
	it(`says since when a request waits, also of one it doesn't name, in ${language}`, async () => {
		const at = await world(language === "vi" ? { language, expectErrors: "most texts here have no Vietnamese" } : {});
		const hours = 2 * 3_600_000 + 60_000;
		await ask(await at.session("Fix the cart"), "Which cart?", undefined, hours);
		const marked = await at.session("Dentist");
		await mark(marked);
		await ask(marked, "Dentist at nine?", undefined, hours);
		await opened(at);
		const lines = () => [...document.querySelectorAll("[data-ask-since]")].map((one) => one.textContent!);
		await waitFor(() => assert.equal(lines().length, 2));
		for (const line of lines()) assert.match(line, since);
		assert.doesNotMatch(document.body.textContent!, /entist/);
	});

it("puts what needs the reader on top: requests with their place, and jobs to accept or drop", async () => {
	const at = await world();
	const otto = await at.otto();
	const fix = await at.session("Fix the cart");
	await ask(fix, "Which cart?");
	await askJob(otto, "Speed");
	const cut = await newJob(otto, "Job cut", STOPPED);
	const done = await newJob(otto, "Job done", REPORTED);
	await opened(at);
	const needs = await region(at, "Needs you");
	await needs.findByRole("button", { name: "Which cart?" });
	needs.getByRole("button", { name: "Otto wants to open a job in Shop: Speed" });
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
	const needs = await region(at, "Needs you");
	await at.user.click(await needs.findByRole("button", { name: "Send back" }));
	const sheet = within(await at.screen.findByRole("dialog"));
	const send = sheet.getByRole<HTMLButtonElement>("button", { name: "Send back" });
	assert.ok(send.disabled || send.getAttribute("aria-disabled") === "true", "without a note nothing is sent");
	await at.user.type(sheet.getByLabelText("What is still missing?"), "It is still slow.");
	await at.user.click(send);
	await closedSheet(at);
	assert.deepEqual(calls(at, "send"), [{ reportedAt: changedAt, note: "It is still slow." }]);
	const jobs = await region(at, "Jobs");
	const details = await jobs.findByRole("button", { name: "Details" });
	await waitFor(() => assert.ok(at.screen.queryByRole("button", { name: "Send back" }) === null));
	await at.user.click(details);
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
	const jobs = await region(at, "Needs you");
	await jobs.findByText(/^What it changed can't be told apart/);
	assert.equal(jobs.queryByRole("link", { name: /^Changes/ }), null);
	await moveSession(session, own);
	const link = await jobs.findByRole("link", { name: "Changes on job-fix" });
	assert.match(hrefOf(link), /~side\/pi\.vcs\.changes/);
	await stepJob(job, dropped("accepted"));
	await waitFor(() => assert.ok(at.screen.queryByRole("link", { name: /^Changes on/ }) === null));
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
	const jobs = await region(at, "Needs you");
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

for (const width of [1280, 380])
	for (const [what, happens, refused] of [
		[
			"when another person sent the job back first",
			async (_at: At, job: string) => {
				const { changedAt: reportedAt } = await jobNow(job);
				await sendBackAs("someone" as PersonId, job, reportedAt, "Theirs.");
			},
			/The job changed since you opened this, so nothing was sent/,
		],
		[
			"when the job was closed and its session archived",
			async (at: At, job: string, session: SessionId) => {
				await stepJob(job, dropped("accepted"));
				await archivePlace(at.shop.project, asPlace(session));
			},
			/The job changed since you opened this, so nothing was sent/,
		],
		[
			"when six questions fold its row away, and sends it then",
			async (at: At) => {
				for (const name of ["A", "B", "C", "D", "E", "F"]) await ask(await at.session(name), `Which ${name}?`);
			},
			undefined,
		],
	] as const)
		it(`keeps a note that is being written ${what}, at ${width}`, async () => {
			const at = await world({ viewport: { width, height: 844, phone: width === 380 } });
			const session = await at.session("Done");
			const job = await newJob(await at.otto(), "Job done", { ...REPORTED, session });
			await opened(at, at.inShop);
			const rows = await region(at, width === 380 ? "Jobs" : "Needs you");
			await at.user.click(await rows.findByRole("button", { name: "Send back" }));
			const sheet = within(await at.screen.findByRole("dialog"));
			await at.user.type(sheet.getByLabelText("What is still missing?"), "Too slow.");
			const row = rows.getByText("Job done").closest("li")!;
			await happens(at, job, session);
			if (width === 1280) await waitFor(() => assert.ok(!row.isConnected, "its row is gone"));
			await at.loaded();
			assert.equal(at.screen.getAllByRole("dialog").length, 1);
			const note = sheet.getByLabelText<HTMLTextAreaElement>("What is still missing?");
			assert.ok(note.isConnected);
			assert.equal(note.value, "Too slow.");
			await at.user.click(sheet.getByRole("button", { name: "Send back" }));
			if (refused === undefined) {
				await closedSheet(at);
				assert.equal((await jobNow(job)).state, "running");
				await waitFor(() => assert.ok(document.activeElement !== document.body, "the focus is at the list"));
				return;
			}
			await sheet.findByText(refused);
			assert.equal(note.value, "Too slow.");
			assert.ok(!note.disabled && !note.readOnly, "it can be copied");
			await at.user.click(sheet.getByRole("button", { name: "Cancel" }));
			await closedSheet(at);
		});

it("keeps the note but names the job no longer once its reader can't see it any more", async () => {
	const at = await world();
	await newJob(await at.otto(), "Job done", { ...REPORTED, session: await at.session("Done") });
	await opened(at, at.inShop);
	const needs = await region(at, "Needs you");
	await at.user.click(await needs.findByRole("button", { name: "Send back" }));
	const sheet = within(await at.screen.findByRole("dialog", { name: 'Send "Job done" back?' }));
	const note = sheet.getByLabelText<HTMLTextAreaElement>("What is still missing?");
	await at.user.type(note, "Too slow.");
	await archivePlace(at.team, at.shop.project);
	const now = await at.screen.findByRole("dialog", { name: "Send this job back?" });
	assert.doesNotMatch(now.textContent!, /Job done|The cart is fast/);
	await at.user.click(sheet.getByRole("button", { name: "Send back" }));
	await sheet.findByText(/This job isn't there for you any more/);
	assert.equal(note.value, "Too slow.");
});

it("drops the note when its writer closes the form", async () => {
	const at = await world();
	await newJob(await at.otto(), "Job done", { ...REPORTED, session: await at.session("Done") });
	await opened(at, at.inShop);
	const needs = await region(at, "Needs you");
	const press = async () => {
		await at.user.click(await needs.findByRole("button", { name: "Send back" }));
		return within(await at.screen.findByRole("dialog"));
	};
	const sheet = await press();
	await at.user.type(sheet.getByLabelText("What is still missing?"), "Too slow.");
	await at.user.click(sheet.getByRole("button", { name: "Cancel" }));
	await closedSheet(at);
	assert.ok(document.activeElement?.textContent === "Send back", "the focus is at the button");
	assert.equal((await press()).getByLabelText<HTMLTextAreaElement>("What is still missing?").value, "");
});

it("lists a bot's jobs with what can be done, the closed ones folded, and the project's rule", async () => {
	const at = await world();
	const otto = await at.otto();
	const asker = await newSession(at.pi, "Ann's");
	const above = { ...otto, asker, coordinatorName: "Ann", coordinator: await newCoordinator(at.pi, "Ann", [asker]) };
	await newJob(otto, "Job old", dropped("accepted"));
	await newJob(above, "Job theirs", { state: "running" });
	const busy = await newJob(otto, "Job busy", { state: "running", session: await at.session("Busy") });
	const asked = await newJob(otto, "Job new", { state: "asked" });
	await opened(at, at.inShop);
	const jobs = await region(at, "Jobs");
	await at.user.click(await jobs.findByRole("button", { name: "Answer" }));
	const over = within(await at.screen.findByRole("dialog", { name: "Needs you" }));
	await over.findByText("Make the cart fast.");
	over.getByRole("button", { name: "Always allow in this project" });
	await at.user.click(over.getByRole("button", { name: "Decline" }));
	await waitFor(() => assert.ok(at.screen.queryByRole("dialog") === null));
	await lookAtJob(asked);
	assert.equal((await jobNow(asked)).why, "declined");
	await jobs.findByRole("button", { name: "2 closed jobs" });
	jobs.getByText(/^Working · Otto/);
	jobs.getByText(/^Working · A coordinator/);
	const own = jobs.getByText("Job busy").closest("li")!;
	await at.user.click(within(own).getByRole("button", { name: "Stop" }));
	await (await region(at, "Needs you")).findByText(/^Stopped/);
	assert.deepEqual(calls(at, "stopJob"), [{ job: busy }]);
	assert.ok(jobs.queryByText("Job old") === null);
	await at.loaded();
	await at.user.click(jobs.getByRole("button", { name: "2 closed jobs" }));
	await jobs.findByText("Job old");
	jobs.getByText("Job new");
	jobs.getByText("Ask first");
});

it("shows where a job at work stands, in its agent's words, and no more once it has reported", async () => {
	const at = await world({ expectErrors: "most texts here have no Vietnamese" });
	const session = await at.session("Fix the cart");
	const job = await newJob(await at.otto(), "Fix the cart", {
		...{ state: "running", session, openedAt: Date.now() as EpochMs },
	});
	await opened(at, at.inShop);
	const jobs = await region(at, "Jobs");
	await jobs.findByText("Fix the cart");
	assert.ok(jobs.queryByText(/^Its agent says/) === null);
	await sayProgress(job, "tests pass, writing the README");
	await jobs.findByText(/^Its agent says: tests pass, writing the README/);
	at.setLanguage("vi");
	await jobs.findByText(/^Agent của nó cho biết: tests pass/);
	await stepJob(job, REPORTED);
	await waitFor(() => assert.ok(jobs.queryByText(/tests pass/) === null));
});

it("marks a job at work that had nothing new, with what is known and no guess", async () => {
	const at = await world({ expectErrors: "most texts here have no Vietnamese" });
	const session = await at.session("Fix the cart");
	const job = await newJob(await at.otto(), "Fix the cart", {
		...{ state: "running", session, openedAt: Date.now() as EpochMs },
	});
	await opened(at, at.inShop);
	const jobs = await region(at, "Jobs");
	await jobs.findByText("Fix the cart");
	assert.ok(jobs.queryByText(/^Nothing new/) === null);
	await beQuiet(job, 23, { kind: "lane", ahead: 2 });
	await jobs.findByText(
		/^Nothing new for 23 minutes\. A command waits for its turn in the heavy lane, 2 ahead of it\./,
	);
	at.setLanguage("vi");
	await jobs.findByText(/^23 phút chưa có gì mới\. Một lệnh đang chờ tới lượt trong Heavy lane/);
	await stepJob(job, REPORTED);
	await waitFor(() => assert.ok(jobs.queryByText(/chưa có gì mới/) === null));
});

it("asks of a quiet job with Stop and Keep waiting, in both languages", async () => {
	const at = await componentPage({ expectErrors: "most texts here have no Vietnamese" });
	const sent: unknown[] = [];
	const input = {
		...{ job: "x", project: "Shop", title: "Fix the cart", minutes: 20 },
		...{ doing: { kind: "tool", name: "bash" }, said: "tests run" },
	};
	at.render(<QuietForm {...formProps<Parameters<typeof QuietForm>[0]>(input, sent)} />);
	await at.screen.findByText("The tool bash is running.");
	at.screen.getByText("tests run");
	await at.user.click(await at.screen.findByRole("button", { name: "Keep waiting" }));
	await at.user.click(await at.screen.findByRole("button", { name: "Stop the job" }));
	assert.deepEqual(sent, ["declined", { choice: "stop" }]);
	at.setLanguage("vi");
	await at.screen.findByRole("button", { name: "Chờ tiếp" });
	await at.screen.findByRole("button", { name: "Dừng việc" });
});

it("lets a person allow things in advance once jobs begin by themselves, and says who did", async () => {
	const at = await world({ expectErrors: "most texts here have no Vietnamese" });
	await opened(at, at.inShop);
	const mode = await at.screen.findByText("Coordinators may open jobs");
	assert.ok(at.screen.queryByText("Push the job's own branch") === null);
	await letJobsBegin(bot(at.shop));
	await at.user.click(await at.screen.findByRole("switch", { name: "Push the job's own branch" }));
	await at.screen.findByText(/^Allowed by .+, /);
	assert.deepEqual(calls(at, "setStanding"), [{ rule: "push", on: true }]);
	at.screen.getByText(/it is an instruction, not a wall/);
	at.setLanguage("vi");
	await at.screen.findByText("Push nhánh của chính việc đó");
	assert.ok(mode.isConnected);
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

it("says of a dropped job that was at work what a Drop can't end, also in Vietnamese", async () => {
	const at = await world({ expectErrors: "most texts here have no Vietnamese" });
	const otto = await at.otto();
	const session = await at.session("Dropped");
	const openedAt = Date.now() as EpochMs;
	await newJob(otto, "Job at work", { ...dropped("dropped"), session, openedAt });
	await newJob(otto, "Job unopened", dropped("dropped"));
	await opened(at, at.inShop);
	const jobs = await region(at, "Jobs");
	await at.user.click(await jobs.findByRole("button", { name: /closed/i }));
	const line = await jobs.findByText(/^A program its agents left running in the background .* Bots can't end it\.$/);
	assert.match(line.closest("li")!.textContent!, /^Job at work/);
	at.setLanguage("vi");
	await jobs.findByText(/^Chương trình mà các agent để lại chạy nền .* Bots không dừng được\.$/);
});

it("says once why a job failed and once that its note was not sent", async () => {
	const at = await world();
	const row = await jobNow(await newJob(await at.otto(), "Job failed", { state: "running" }));
	const failed = { state: "failed", why: "run-failed", canAct: true, hidden: false } as const;
	const jobs = [{ ...row, ...failed, detail: `No credit left.\n${BACK_UNSENT}` }];
	at.render(<JobsPart hold={{ kind: "ready", held: { data: { jobs } } }} names="coordinator" />);
	await at.loaded();
	const text = at.screen.getByText("Job failed").closest("li")!.textContent!;
	assert.equal(text.split("No credit left.").length, 2);
	assert.equal(text.split("not sent").length, 2);
});

it("says of a job still stopping that its note was not sent apart from what still works", async () => {
	const at = await world();
	const otto = await at.otto();
	const still = { state: "running", why: "run-stopped", canAct: true } as const;
	const jobs = [
		{
			...(await jobNow(await newJob(otto, "Job hidden", { state: "running" }))),
			...still,
			detail: BACK_UNSENT,
			hidden: true,
		},
		{
			...(await jobNow(await newJob(otto, "Job open", { state: "running" }))),
			...{ ...still, detail: `helper\n${BACK_UNSENT}`, hidden: false },
		},
	];
	at.render(<JobsPart hold={{ kind: "ready", held: { data: { jobs } } }} names="coordinator" />);
	await at.loaded();
	const said = (title: string) =>
		[...at.screen.getByText(title).closest("li")!.querySelectorAll("p")].map((one: HTMLElement) => one.textContent!);
	const UNSENT = "The note this job was sent back with was not sent. It is under Details.";
	const STILL = "Not ended yet: helper. It is tried again until it ends.";
	for (const [title, more] of [
		["Job hidden", []],
		["Job open", [STILL]],
	] as const) {
		const lines = said(title);
		assert.match(lines[1]!, /^Stopping/);
		assert.deepEqual(
			lines.filter((line) => /Not ended yet|not sent/.test(line)),
			[...more, UNSENT],
		);
	}
});

it("keeps the requests in sight when the jobs can't be read, and says so", async () => {
	const at = await world();
	await ask(await at.session("Fix the cart"), "Which cart?");
	at.calls.refuseHolds(JobsForMe, "The jobs can't be read.");
	await opened(at);
	const needs = await region(at, "Needs you");
	await needs.findByRole("button", { name: "Which cart?" });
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

it("counts a job once that waits for what it asks people itself, and has its answer on the job's row", async () => {
	const at = await world();
	const session = await at.session("Fix the cart");
	const job = await newJob(await at.otto(), "Job wait", { state: "running", session, openedAt: Date.now() as never });
	await askLeave(job, ["push"]);
	await stepJob(job, { state: "waiting" });
	await opened(at);
	const needs = await region(at, "Needs you");
	await needs.findByText("Job wait");
	await waitFor(() => assert.equal(needs.getAllByRole("listitem").length, 1));
	await needs.findByRole("button", { name: "Answer" });
	// What its session asks besides is another matter.
	await askCall(session, "bash");
	await waitFor(() => assert.equal(needs.getAllByRole("listitem").length, 2));
	needs.getByText("A coordinator wants to use bash");
});

it("shows five of all that needs the reader, and the rest with a press", async () => {
	const at = await world();
	const otto = await at.otto();
	for (const title of ["7", "6", "5", "4", "3", "2", "1"]) await askJob(otto, title);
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
		why: "",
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
	const all = await at.screen.findByRole("region", { name: "Needs you" });
	const jobs = within(all);
	await waitFor(() => assert.equal(jobs.getAllByRole("button", { name: "Accept and archive session" }).length, 3));
	const order = ["Job bad", "Job cut", "Job done"].map((title) =>
		[...jobs.getByText(title).closest("li")!.querySelectorAll("a, button")]
			.map((x) => x.textContent)
			.filter((x) => /Accept|Open session/.test(x!)),
	);
	assert.ok(jobs.queryByRole("button", { name: "Answer" }) === null, "its request was answered");
	const accept = "Accept and archive session";
	const unproven = ["Open session", accept];
	assert.deepEqual(order, [unproven, unproven, [accept, "Open session"]]);
});

for (const [width, isPhone] of [
	[1280, false],
	[390, true],
] as const)
	it(`has a job that needs the reader in one list at ${width}, and says where the others are`, async () => {
		const at = await world({ viewport: { width, height: 844, phone: isPhone } });
		const otto = await at.otto();
		await newJob(otto, "Job bad", { state: "failed", why: "run-failed" });
		await newJob(otto, "Job busy", { state: "running" });
		for (const place of [
			at.inShop,
			{ focus: { kind: "thing", workspace: at.team, thing: otto.coordinator } } as Place,
		]) {
			await opened(at, place);
			const jobs = await region(at, "Jobs");
			await jobs.findByText("Job busy");
			const inSight = () =>
				at.screen.getAllByText("Job bad").filter((one: HTMLElement) => one.checkVisibility()).length;
			await waitFor(() => assert.equal(inSight(), 1));
			assert.equal(jobs.queryByText("Job bad") !== null, isPhone, "a phone shows the page alone");
			assert.equal(jobs.queryByText("1 job is under Needs you.") === null, isPhone);
		}
	});

it("answers over the page what a job on its bot's own page waits for", async () => {
	// A phone shows the page without the list of what needs the reader.
	const at = await world({ viewport: { width: 390, height: 844, phone: true } });
	const session = await at.session("Pay");
	await ask(session, "Which bank?", ["The old one", "The new one"]);
	await newJob(await at.otto(), "Pay", { state: "waiting", session });
	await opened(at, at.inShop);
	const jobs = await region(at, "Jobs");
	await at.user.click(await jobs.findByRole("button", { name: "Answer" }));
	const over = within(await at.screen.findByRole("dialog", { name: "Needs you" }));
	await at.user.click(await over.findByRole("radio", { name: "The new one" }));
	await at.user.click(over.getByRole("button", { name: "Submit" }));
	await closedSheet(at);
	await at.loaded();
	const list = jobs.getByText("Pay").closest("[tabindex]");
	assert.ok(list !== null && document.activeElement === list, "the focus is at the jobs");
	assert.deepEqual(
		calls(at, "answer").map((one) => (one as { answer: unknown }).answer),
		[{ text: "The new one" }],
	);
});

it("keeps a job on its bot's page that is folded away under Needs you", async () => {
	const at = await world();
	const otto = await at.otto();
	for (const [ago, name] of ["A", "B", "C", "D", "E", "F"].entries())
		await newJob(otto, `Bad ${name}`, { state: "failed", why: "run-failed" }, ago * 1_000);
	await opened(at, at.inShop);
	const jobs = await region(at, "Jobs");
	await jobs.findByText("5 jobs are under Needs you.");
	jobs.getByText("Bad F");
	await at.user.click((await region(at, "Needs you")).getByRole("button", { name: "1 more" }));
	await jobs.findByText("6 jobs are under Needs you.");
	assert.ok(jobs.queryByText("Bad F") === null);
	assert.ok(jobs.queryByText("No open jobs.") === null);
});

it("says in a failed job's row why it failed and how long ago, with the full date for who asks", async () => {
	const at = await world();
	const otto = await at.otto();
	const detail = "The model did not answer.";
	const ago = 12 * 60_000 + 5_000;
	await newJob(otto, "Job bad", { state: "failed", why: "run-failed", detail }, ago);
	await newJob(otto, "Job unmade", { state: "failed", why: "not-made", detail: "The disk is full." });
	const was = { ...(await jobNow(await newJob(otto, "Job hidden", { state: "failed", why: "run-failed" }))) };
	await opened(at, at.inShop);
	const jobs = await region(at, "Needs you");
	const row = within((await jobs.findByText("Job bad")).closest("li")!);
	row.getByText("Its run failed.");
	row.getByText(detail);
	jobs.getByText("The disk is full.");
	// Pi's clock stands at the start of the minute.
	const age = row.getByText(/^1[12]m$/);
	const full = age.closest("[title]")!.getAttribute("title")!;
	assert.match(full, /\d{4}.*\d:\d\d/);
	assert.ok(age.closest("[aria-hidden]") !== null);
	assert.equal(row.getByText(full).closest("[aria-hidden]"), null, "read out in place of the age");
	await at.user.click(row.getByRole("button", { name: "Details" }));
	assert.equal(row.getAllByText(detail).length, 1, "not said twice");
	// What the server gives of a job whose session the reader can't open.
	const hidden = { ...was, state: "failed" as const, detail: "", canAct: false, hidden: true };
	at.render(<JobsPart hold={{ kind: "ready", held: { data: { jobs: [hidden] } } }} names="coordinator" />);
	// By its note: the page before had a row of that title too.
	const note = await at.screen.findByText("You can't open its session, so its report isn't shown.");
	const theirs = within(note.closest("li")!);
	theirs.getByText("Job hidden");
	theirs.getByText("Its run failed.");
});

for (const [language, said] of [
	["en", ["Accepted by an agent", "Accepted by you", "Dropped by a person", "Dropped by you", "Dropped", "Accepted"]],
	[
		"vi",
		[
			"Một agent đã nhận kết quả",
			"Bạn đã nhận kết quả",
			"Một người đã bỏ việc này",
			"Bạn đã bỏ việc này",
			"Đã bỏ",
			"Đã nhận",
		],
	],
] as const)
	it(`says who accepted or dropped a job, but not of one it closed itself or whose session is hidden, in ${language}`, async () => {
		const at = await world(language === "vi" ? { language, expectErrors: "most texts here have no Vietnamese" } : {});
		const was = {
			...(await jobNow(await newJob(await at.otto(), "Job", dropped("dropped")))),
			state: "closed" as const,
		};
		const you = { kind: "person", person: at.person } as const;
		const closedBy = (outcome: "accepted" | "dropped", by: object, hidden = false) => ({
			...{ ...was, id: `${was.id}${outcome}${JSON.stringify(by)}${hidden}`, canAct: true, hidden },
			closed: { outcome, by: by as never, note: "" },
		});
		const jobs = [
			closedBy("accepted", { kind: "agent", session: "" }),
			closedBy("accepted", you),
			closedBy("dropped", { kind: "person", person: "another" as PersonId }),
			closedBy("dropped", you),
			closedBy("dropped", { kind: "plugin" }),
			closedBy("accepted", you, true),
		];
		at.render(<JobsPart hold={{ kind: "ready", held: { data: { jobs } } }} names="coordinator" />);
		await at.user.click(await button(at, /^6 /));
		await waitFor(() =>
			assert.deepEqual(
				at.screen.getAllByText(/ · Otto ·/).map((one: HTMLElement) => one.textContent!.split(" · ")[0]),
				said,
			),
		);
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

it("names on a job's request what the project allows in advance, but not where the session read a calendar", async () => {
	const at = await world();
	await letJobsBegin(bot(at.shop));
	await opened(at, at.inShop);
	await at.user.click(await at.screen.findByRole("switch", { name: "Push the job's own branch" }));
	await at.screen.findByText(/^Allowed by .+, /);
	const job = await newJob(await at.otto(), "Job new", { state: "asked" });
	const said = { title: "Job new", goal: "Make the cart fast.", doneWhen: "It is." };
	const input = { job, workspace: at.shop.project, bot: at.shop.bot, project: "Shop", coordinator: "Otto", ...said };
	const props = formProps<Parameters<typeof JobForm>[0]>(input, []);
	const LINE = "Allowed in advance in this project, also for this job: Push the job's own branch.";
	at.render(<JobForm {...props} />);
	await at.screen.findByText(LINE);
	at.render(<JobForm {...props} why={WHY_PASSED_ON} />);
	await at.loaded();
	assert.ok(at.screen.queryByText(LINE) === null);
});

it("offers the model on a job's request to who may answer it, and says where none was asked for", async () => {
	const at = await world();
	await drawJob(at, await newJob(await at.otto(), "Job new", { state: "asked" }), []);
	await at.screen.findByText("Model of the job");
	await at.screen.findByText("None was asked for: it runs on what new sessions of this project start with.");
});

it("shows on a job's row what it asks to be allowed, and allows it, and more, with a press", async () => {
	const at = await world();
	const session = await at.session("Fix the cart");
	const job = await newJob(await at.otto(), "Job new", { state: "running", session, openedAt: Date.now() as never });
	await needLeave(job, ["push", "merge"]);
	await opened(at, at.inShop);
	await at.screen.findByText(
		"Asks to be allowed: Push the job's own branch; Merge its pull request once the checks are green for that very commit.",
	);
	await at.user.click(await button(at, "Allow for this job"));
	await at.screen.findByText(/^Allowed for this job: Push the job's own branch \(.+\)\.$/);
	await at.screen.findByText(/^Allowed for this job: Merge its pull request/);
	assert.equal(at.screen.queryByText(/^Asks to be allowed/) === null, true);
	await at.user.click(await button(at, "Details"));
	await at.user.click(await button(at, "Open and edit its pull request"));
	await at.screen.findByText(/^Allowed for this job: Open and edit its pull request/);
});

it("shows on a job's row what waits for its coordinator, and under Details what that one answered, as an agent's", async () => {
	const at = await world();
	const session = await at.session("Fix the cart");
	const job = await newJob(await at.otto(), "Job new", { state: "running", session, openedAt: Date.now() as never });
	await askQuestion(job, "Tabs or spaces?", "Tabs.");
	await askQuestion(job, "Which folder?");
	await opened(at, at.inShop);
	await at.screen.findByText("Which folder?");
	await at.screen.findByText(/^Waits for its coordinator's answer:/);
	assert.equal(at.screen.queryByText("Tabs or spaces?") === null, true);
	await at.user.click(await button(at, "Details"));
	await at.screen.findByText("Tabs or spaces?");
	await at.screen.findByText("Answered by the coordinator Otto, an agent");
	await at.screen.findByText("Tabs.");
});

it("takes no answer to a job's question that is over", async () => {
	const at = await world();
	const session = await at.session("Fix the cart");
	const job = await newJob(await at.otto(), "Job new", { state: "running", session, openedAt: Date.now() as never });
	const said = { project: "Shop", title: "Job new", question: "Tabs or spaces?", choices: ["Tabs"], advice: "Tabs." };
	const props = formProps<Parameters<typeof QuestionForm>[0]>({ job, ...said, handed: "handed" }, []);
	at.render(<QuestionForm {...props} request={"over" as never} />);
	await at.screen.findByText(/^The job no longer waits for this answer/);
	assert.equal(((await button(at, "Tabs")) as HTMLButtonElement).disabled, true);
});

it("offers no yes on a job's question that is over", async () => {
	const at = await world();
	const session = await at.session("Fix the cart");
	const job = await newJob(await at.otto(), "Job new", { state: "running", session, openedAt: Date.now() as never });
	const input = { job, workspace: at.shop.project, bot: at.shop.bot, project: "Shop", title: "Job new", goal: "Go." };
	const props = formProps<Parameters<typeof LeaveForm>[0]>({ ...input, needs: ["push"] }, []);
	at.render(<LeaveForm {...props} request={"over" as never} />);
	await at.screen.findByText(/^The job no longer asks for this/);
	assert.equal(((await button(at, "Allow for this job")) as HTMLButtonElement).disabled, true);
	at.render(<LeaveForm {...props} input={{ ...props.input, job: "gone" }} request={"over" as never} />);
	await at.screen.findByText(/^There is no job here that you can answer for/);
	assert.equal(((await button(at, "Allow for this job")) as HTMLButtonElement).disabled, true);
});

it("says of a job's question that is just being asked neither that it is over nor offers a yes", async () => {
	const at = await world();
	const session = await at.session("Fix the cart");
	const job = await newJob(await at.otto(), "Job new", { state: "running", session, openedAt: Date.now() as never });
	// Raised already, while the job doesn't name the request yet.
	const round = await beginLeave(job, ["push"]);
	const input = { job, workspace: at.shop.project, bot: at.shop.bot, project: "Shop", title: "Job new", goal: "Go." };
	const props = formProps<Parameters<typeof LeaveForm>[0]>({ ...input, needs: ["push"] }, []);
	at.render(<LeaveForm {...props} request={"new" as never} />);
	await at.loaded();
	const allow = (await button(at, "Allow for this job")) as HTMLButtonElement;
	assert.equal(allow.disabled, true);
	assert.ok(at.screen.queryByText(/^The job no longer asks for this/) === null);
	await nameLeave(job, round, "new");
	await waitFor(() => assert.equal(allow.disabled, false));
	// The job takes the answer before the page hears that it was sent.
	at.render(<LeaveForm {...props} pending request={"new" as never} />);
	await stepJob(job, { state: "stopped" });
	await at.loaded();
	await waitFor(async () => assert.equal((await jobNow(job)).state, "stopped"));
	await at.loaded();
	assert.ok(at.screen.queryByText(/^The job no longer asks for this/) === null);
	at.render(<LeaveForm {...props} request={"new" as never} />);
	await at.screen.findByText(/^The job no longer asks for this/);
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

it("gives a bot nobody picked a look for one of its own, the same each time, and keeps one that was picked", () => {
	const first: Look = { color: "#6366f1", shape: "round", expression: "curious", motion: "calm" };
	assert.deepEqual(lookOf("a", { edited: false, look: first }), lookFrom("a"));
	assert.notDeepEqual(lookFrom("a"), lookFrom("b"));
	assert.deepEqual(lookOf("a", { edited: true, look: LOOK }), LOOK);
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
		<Settings {...({ held, readOnly: false, workspace: at.pi } as unknown as Parameters<typeof Settings>[0])} />,
	);
	await at.screen.findByRole("switch", { name: /^Use the model of/ });
	for (const name of [
		...[/^Pause every bot/, /^Look at projects/, /^Try a failed job/, /^Tell me when a job/],
		...[/^Do ordinary/, /^Dream Mode/, /^Use the model of/, /^Archive idle sessions/],
	]) {
		const before = sent.length;
		await at.user.click(await at.screen.findByRole("switch", { name }));
		await waitFor(() => assert.equal(sent.length, before + 1));
	}
	assert.deepEqual(sent, [
		{ paused: true },
		{ looks: { on: true } },
		{ retries: 0 },
		{ quietJobs: false },
		{ freeHand: true },
		{ dream: { on: true } },
		{ dream: { model: null } },
		{ archive: { on: true } },
	]);
});

it("hides the settings that count only while their part is on, and keeps what they were set to", async () => {
	const at = await componentPage();
	const sent: unknown[] = [];
	const draw = (on: boolean) => {
		const settings = {
			...FIRST_SETTINGS,
			looks: { ...FIRST_SETTINGS.looks, on, everyMinutes: 180 },
			dream: { ...FIRST_SETTINGS.dream, on, everyHours: 72 },
			archive: { on, idleHours: 336 },
		};
		const held = { data: { settings }, can: { edit: { set: async (next: unknown) => void sent.push(next) } } };
		at.render(
			<Settings {...({ held, readOnly: false, workspace: at.pi } as unknown as Parameters<typeof Settings>[0])} />,
		);
	};
	const only = [/^Look every/, /^How often/, /^Idle for/];
	draw(false);
	await at.screen.findByRole("switch", { name: /^Dream Mode/ });
	await at.loaded();
	for (const text of only) assert.equal(at.screen.queryByText(text), null, String(text));
	// Notices keep to these too, and Dream now to those.
	for (const text of ["Most wakes a day", "Quiet from", "Quiet until"]) at.screen.getByText(text);
	await at.screen.findByText("Most it reads in one run");
	at.screen.getByRole("switch", { name: /^Use the model of/ });
	draw(true);
	for (const text of only) await at.screen.findByText(text);
	for (const text of ["3 hours", "3 days", "14 days"]) assert.ok(at.screen.getAllByText(text).length > 0, text);
	assert.deepEqual(sent, []);
});

it("has only the switch of Dream Mode outside Pi", async () => {
	const at = await componentPage();
	const sent: unknown[] = [];
	const dream = { ...FIRST_SETTINGS.dream, on: true, model: { provider: "p", model: "m" } };
	const held = {
		data: { settings: { ...FIRST_SETTINGS, dream } },
		can: { edit: { set: async (next: unknown) => void sent.push(next) } },
	};
	at.render(
		<Settings {...({ held, readOnly: false, workspace: at.team } as unknown as Parameters<typeof Settings>[0])} />,
	);
	await at.screen.findByText(/^Counts only while Dream Mode is on in Global/);
	await at.loaded();
	for (const text of [/^How often/, /^Most it reads/, /^Use the model of/, /^This model can't be used/])
		assert.equal(at.screen.queryByText(text), null, String(text));
	await at.user.click(at.screen.getByRole("switch", { name: /^Dream Mode/ }));
	await waitFor(() => assert.deepEqual(sent, [{ dream: { on: false } }]));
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

const TILL = "2099-12-31";
const OVER = "2020-01-01";
/** Typed text doesn't reach a date field: its parts take keys one by one, in the machine's own order. */
function setDay(field: HTMLElement, day: string) {
	Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(field, day);
	field.dispatchEvent(new Event("input", { bubbles: true }));
	assert.equal((field as HTMLInputElement).value, day);
}

it("takes a last day in the form, shows it, and takes it away again", async () => {
	const at = await world();
	await remember(bot(at.shop), { add: [FRESH] });
	const now = async () => (await memoryOf(bot(at.shop))).entries[0]!;
	await opened(at, at.inShop);
	await at.user.click(await button(at, "Edit entry"));
	const day = () => at.screen.findByLabelText("Last day it counts");
	setDay(await day(), TILL);
	await at.user.click(await button(at, "Save"));
	await closedSheet(at);
	await at.screen.findByText(/Until .*2099/);
	assert.deepEqual([(await now()).until, (await now()).text], [TILL, FRESH.text]);
	await at.user.click(await button(at, "Changes"));
	await at.screen.findByText(/^· Until .*2099/);
	await at.loaded();
	await at.user.click(await button(at, "Edit entry"));
	assert.equal(((await day()) as HTMLInputElement).value, TILL);
	setDay(await day(), "");
	await at.user.click(await button(at, "Save"));
	await closedSheet(at);
	await waitFor(async () => assert.equal((await now()).until, undefined));
	const sent = calls(at, "changeMemory") as { update: { until?: string | null }[] }[];
	assert.deepEqual(
		sent.map(({ update }) => update[0]!.until),
		[TILL, null],
	);
});

it("says before Save that a last day is past already, and saves it all the same", async () => {
	const at = await world({ expectErrors: "most texts here have no Vietnamese" });
	await remember(bot(at.shop), { add: [FRESH] });
	await opened(at, at.inShop);
	await at.user.click(await button(at, "Edit entry"));
	const day = await at.screen.findByLabelText("Last day it counts");
	const PAST = "This day is past: the entry would end at once.";
	assert.ok(at.screen.queryByText(PAST) === null, "without a day");
	setDay(day, "1231-12-31");
	await at.screen.findByText(PAST, {}, { timeout: 5_000 });
	at.setLanguage("vi");
	await at.screen.findByText("Ngày này đã qua: mục này sẽ hết hạn ngay.", {}, { timeout: 5_000 });
	at.setLanguage("en");
	setDay(day, TILL);
	await waitFor(() => assert.ok(at.screen.queryByText(PAST) === null));
	setDay(day, OVER);
	await at.screen.findByText(PAST);
	await at.user.click(await button(at, "Save"));
	await closedSheet(at);
	assert.equal((await memoryOf(bot(at.shop))).entries[0]!.until, OVER);
});

it("lists what has ended apart, to renew or remove, and lets nothing go by itself", async () => {
	const at = await world();
	await remember(bot(at.shop), {
		add: [
			{ ...OLD, until: OVER },
			{ ...FRESH, until: OVER },
			{ ...FRESH, text: "Stays." },
		],
	});
	await opened(at, at.inShop);
	const ended = async () =>
		within((await at.screen.findByText("Ended: no longer given to agents")).parentElement as HTMLElement);
	const list = await ended();
	assert.equal(list.getAllByText(/Ended after .*2020/).length, 2);
	assert.ok(list.queryByText("Stays.") === null);
	const entry = (text: string) => within(at.screen.getByText(text).closest("li") as HTMLElement);
	await at.user.click(entry(OLD.text).getByRole("button", { name: "Renew" }));
	setDay(await at.screen.findByLabelText("Last day it counts"), TILL);
	await at.user.click(await button(at, "Save"));
	await closedSheet(at);
	await waitFor(() => assert.ok(entry(OLD.text).queryByText(/Until .*2099/)));
	await at.user.click(entry(FRESH.text).getByRole("button", { name: "Remove" }));
	await waitFor(() => assert.ok(at.screen.queryByText("Ended: no longer given to agents") === null));
	assert.deepEqual((await memoryOf(bot(at.shop))).entries.map(({ text }) => text).sort(), [OLD.text, "Stays."].sort());
});

it("doesn't write an open form over a last day that changed meanwhile", async () => {
	const at = await world();
	const { memory } = await remember(bot(at.shop), { add: [FRESH] });
	const { id, rev } = memory.entries[0]!;
	await opened(at, at.inShop);
	await at.user.click(await button(at, "Edit entry"));
	await at.user.type(await at.screen.findByRole("textbox", { name: "Text" }), " Always.");
	await remember(bot(at.shop), { update: [{ id, rev, until: TILL }] });
	await at.screen.findByText(/Until .*2099/);
	await at.user.click(await button(at, "Save"));
	await waitFor(() => assert.equal(calls(at, "changeMemory").length, 1));
	await at.loaded();
	const { entries } = await memoryOf(bot(at.shop));
	assert.deepEqual(
		entries.map(({ text, until }) => [text, until]),
		[[FRESH.text, TILL]],
	);
	assert.ok(at.screen.queryByRole("dialog") !== null, "the form stays, with what was written");
});
