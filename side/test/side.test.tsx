// The side view of a session in the coding app's own frame, on a page of a real browser with a real server: what it shows and
// lets change in each kind of session, and who gets the button to it.
import assert from "node:assert/strict";
import { it } from "node:test";
import type { PersonId, SessionId } from "@earendil-works/pi-roam/v1";
import {
	type ComponentPage,
	type ComponentPageOptions,
	componentPage,
} from "@earendil-works/pi-roam/v1/testing/component";
import { componentOf } from "@earendil-works/pi-roam/v1/web";
import { TitleBarItem } from "@earendil-works/pi-roam/v1/web/chrome";
import { SessionFrame } from "@earendil-works/pi-roam/v1/web/coding";
import { waitFor, within } from "@testing-library/dom";
import type { ReactNode } from "react";
import { know } from "../../about/test/about.node.ts";
import type { EntryDraft } from "../../contract.ts";
import {
	ask,
	editBot,
	editCoordinator,
	newCoordinator,
	newJob,
	newProject,
	newSession,
	remember,
	rememberFor,
	setRole,
} from "../../test/world.node.ts";
import { BotSideView } from "../side.tsx";

const fact = (text: string): EntryDraft => ({ text, section: "facts", confidence: "high" });
const closed = { state: "closed", closed: { outcome: "accepted", by: { kind: "plugin" }, note: "" } } as const;
const LANDER = {
	...({ name: "Lander", icon: "merge", color: "#f59e0b" } as const),
	...{ instruction: "Ask Lander to merge.", prompt: "You land." },
} as const;

/** The session as the coding app shows it, once its button is there; pressed, its side view. */
async function beside(at: ComponentPage, session: SessionId, name: string) {
	at.render(<SessionFrame session={session} />);
	const button = await at.screen.findByRole("button", { name: `Show ${name} beside the chat` });
	await at.loaded();
	await at.user.click(button);
	await waitFor(() => assert.ok(document.querySelector("[data-bot-side]") !== null));
	await at.loaded();
	return within(document.querySelector<HTMLElement>("[data-bot-side]")!);
}
type Side = ReturnType<typeof within<typeof import("@testing-library/dom").queries>>;
const region = async (side: Side, name: string) => within(await side.findByRole("region", { name }));
const calls = (at: ComponentPage, name: string) =>
	at.calls.log.filter(({ method }) => method === name).map(({ args }) => args[0]);

async function shop(options: ComponentPageOptions = {}) {
	const at = await componentPage(options);
	const made = await newProject(at.team, "Shop");
	const bot = { workspace: made.project, bot: made.bot };
	await editBot(bot, { rev: 0, name: "Mara", role: "Keeper of the shop", soul: "Terse." });
	await remember(bot, { add: [fact("Prices are in cents.")] });
	return { at, made, bot, session: await newSession(made.project, "Fix the cart") };
}

it("shows a coordinator's session what needs the reader, its own jobs, looks, what is known of them and its page", async () => {
	const at = await componentPage();
	const session = await newSession(at.team, "Otto's");
	const coordinator = await newCoordinator(at.team, "Otto", [session]);
	const other = await newCoordinator(at.team, "Ann");
	await editCoordinator(at.team, coordinator, { rev: 0, soul: "Calm." });
	await know(at.person, { add: [fact("Works from Hue.")] });
	const made = await newProject(at.team, "Shop");
	const by = { ...made, asker: session, coordinator, coordinatorName: "Otto" };
	await ask(await newSession(made.project, "Fix the cart"), "Which cart?");
	await newJob(by, "Job busy", { state: "running" });
	await newJob(by, "Job done", closed);
	await newJob({ ...by, coordinator: other, coordinatorName: "Ann" }, "Job of Ann", { state: "running" });
	const side = await beside(at, session, "Otto");
	(await region(side, "Needs you")).getByText("Which cart?");
	(await region(side, "Running")).getByText("Job busy");
	assert.ok(side.queryByText("Job of Ann") === null, "another coordinator's");
	const open = async (name: string) => {
		await at.user.click(side.getByRole("button", { name }));
		await at.loaded();
	};
	await open("Done today: 1");
	(await region(side, "Done today")).getByText("Job done");
	await open("Looks at projects");
	await side.findByText("Off. An Admin turns looks on in the Bots settings.");
	await open("What it knows about you");
	await side.findByText("Works from Hue.");
	await side.findByRole("heading", { name: "Otto" });
	await open("Soul");
	side.getByText("Calm.");
	for (const name of ["Memory", "Dream Mode"]) await side.findByRole("region", { name });
	assert.ok(side.queryByRole("region", { name: /jobs/i }) === null, "each job once");
	const names = [...document.querySelectorAll("[data-bot-side] section[aria-label]")].map(
		(one) => one.getAttribute("aria-label")!,
	);
	const first = ["Needs you", "Running", "Done today", "Memory", "What it knows about you", "Soul"];
	assert.deepEqual(
		names.filter((name) => first.includes(name)),
		first,
	);
	assert.equal(names[0], "Needs you");
	assert.ok(side.queryByRole("region", { name: /Conversation/ }) === null);
	await open("Memory");
	await at.user.click((await region(side, "Memory")).getByRole("button", { name: "Add an entry" }));
	await at.user.type(await at.screen.findByRole("textbox", { name: "Text" }), "Ship on Monday.");
	await at.user.click(await at.screen.findByRole("button", { name: "Save" }));
	await side.findByText("Ship on Monday.");
});

it("shows a project's session the project's bot, and gives the session a role", async () => {
	const { at, session } = await shop();
	const side = await beside(at, session, "Mara");
	side.getByRole("heading", { name: "Mara" });
	side.getByText("Keeper of the shop");
	side.getByText("Terse.");
	side.getByText("Prices are in cents.");
	await side.findByText("No open jobs.");
	assert.ok(side.queryByRole("region", { name: "Needs you" }) === null, "a coordinator's");
	assert.ok(side.queryByRole("region", { name: "What it knows about you" }) === null);
	(await region(side, "Special threads")).getByText("This session has no role.");
	await at.user.click(side.getByRole("button", { name: "Give it one" }));
	await at.user.click(await at.screen.findByRole("button", { name: "Reviewer" }));
	await at.user.click(await at.screen.findByRole("button", { name: "Save" }));
	await side.findByRole("button", { name: "Edit Reviewer" });
	assert.ok(side.queryByText("This session has no role.") === null);
	assert.deepEqual(
		(calls(at, "setRole") as { session: string; name: string }[]).map(({ session, name }) => [session, name]),
		[[session, "Reviewer"]],
	);
});

it("folds a long memory and long jobs", async () => {
	const { at, bot, session } = await shop();
	await remember(bot, { add: ["A", "B", "C", "D", "E", "F"].map((name) => fact(`Fact ${name}.`)) });
	const memory = await region(await beside(at, session, "Mara"), "Memory");
	assert.equal(document.querySelectorAll("[data-bot-side] [data-bot-entry]").length, 5);
	await at.user.click(memory.getByRole("button", { name: "2 more" }));
	assert.equal(document.querySelectorAll("[data-bot-side] [data-bot-entry]").length, 7);
});

it("has one button where the session has a header, though the title bar could show it too", async () => {
	const at = await componentPage({
		builtIns: ["things", "transcript", "mentions", "preferences", "sessions", "providers", "coding"],
		components: [componentOf(TitleBarItem, ({ children }: { children: ReactNode }) => children)],
	});
	const session = await newSession(at.team, "Otto's");
	await newCoordinator(at.team, "Otto", [session]);
	at.render(<SessionFrame session={session} />);
	await at.screen.findByRole("button", { name: /^Coordinator/ });
	await waitFor(() => assert.ok(document.querySelector("[data-open-bot-side]") !== null));
	await at.loaded();
	assert.equal(document.querySelectorAll("[data-open-bot-side]").length, 1);
});

it("has no button while what it opens is in sight, and has it again once that is closed", async () => {
	const { at, session } = await shop();
	await beside(at, session, "Mara");
	const button = () => at.screen.queryByRole("button", { name: "Show Mara beside the chat" });
	await waitFor(() => assert.ok(button() === null));
	assert.ok(document.activeElement !== document.body, "the focus isn't lost with the button");
	await at.user.click(await at.screen.findByRole("button", { name: "Close Mara" }));
	await waitFor(() => assert.ok(button() !== null));
});

it("offers nothing in a session with neither, and says so where the view was open", async () => {
	const at = await componentPage();
	const session = await newSession(at.team, "Alone");
	const own = await newSession(at.team, "Otto's");
	await newCoordinator(at.team, "Otto", [own]);
	at.render(
		<>
			<SessionFrame session={own} />
			<SessionFrame session={session} />
		</>,
	);
	await at.screen.findByRole("button", { name: "Show Otto beside the chat" });
	await at.loaded();
	assert.equal(document.querySelectorAll("[data-open-bot-side]").length, 1);
	at.render(<BotSideView session={session} />);
	await at.screen.findByText(/No bot or coordinator belongs to this session/);
});

it("shows a viewer the bot and offers no change", async () => {
	const { at, made, bot, session } = await shop({ as: "viewer" });
	const asker = await newSession(at.team, "Otto's");
	const by = { ...made, asker, coordinator: await newCoordinator(at.team, "Otto", [asker]), coordinatorName: "Otto" };
	await setRole(bot, { session: await newSession(made.project, "Landing"), ...LANDER });
	await newJob(by, "Job busy", { state: "running" });
	const side = await beside(at, session, "Mara");
	await side.findByText("Job busy");
	side.getByText("Prices are in cents.");
	side.getByText("Lander");
	side.getByText("This session has no role.");
	side.getByText("No repository is set.");
	assert.ok(side.queryByRole("switch") === null);
	const folds = ["Soul", "Merging without CI", "Jobs", "Special threads", "Memory", "Dream Mode"];
	assert.deepEqual(
		side
			.getAllByRole("button")
			.map((one) => one.textContent)
			.filter((name) => !folds.includes(name!)),
		["Details", "Changes"],
	);
});

it("shows a viewer a coordinator's page without its changes, and only what is known of themselves", async () => {
	const at = await componentPage({ as: "viewer" });
	const session = await newSession(at.team, "Otto's");
	const coordinator = await newCoordinator(at.team, "Otto", [session]);
	await editCoordinator(at.team, coordinator, { rev: 0, soul: "Calm." });
	await rememberFor(at.team, coordinator, { add: [fact("Ship on Monday.")] });
	await know("somebody-else" as PersonId, { add: [fact("Works from Hue.")] });
	const side = await beside(at, session, "Otto");
	for (const name of ["What it knows about you", "Soul", "Sessions", "Memory", "Dream Mode"])
		await at.user.click(await side.findByRole("button", { name }));
	await side.findByText("Ship on Monday.");
	side.getByText("Calm.");
	await at.loaded();
	assert.ok(side.queryByText("Works from Hue.") === null);
	(await region(side, "What it knows about you")).getByText("Nothing remembered yet.");
	for (const name of ["Edit", "Pause", "Give it a session", "Remove", "Clear memory", "Dream now"])
		assert.ok(side.queryByRole("button", { name }) === null, name);
	assert.ok((await region(side, "Memory")).queryByRole("button", { name: "Add an entry" }) === null);
});

it("folds the project's bot below the coordinator in a project's session it took on", async () => {
	const { at, session } = await shop();
	await newCoordinator(at.team, "Otto", [session]);
	const side = await beside(at, session, "Otto");
	await side.findByRole("heading", { name: "Otto" });
	assert.ok(side.queryByRole("heading", { name: "Mara" }) === null);
	await at.user.click(side.getByRole("button", { name: "This project's bot" }));
	await side.findByRole("heading", { name: "Mara" });
});
