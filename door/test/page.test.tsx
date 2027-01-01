// The door on a page of a real browser with a real server: its button and key, its lists, the pick of a coordinator and the
// looks. No session here has run, so a conversation is only its region.
import assert from "node:assert/strict";
import { it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	type PersonId,
	RequestInbox,
	type SessionId,
	Workspace,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { MyPreferences } from "@earendil-works/pi-roam/v1/preferences";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	type ComponentPage,
	type ComponentPageOptions,
	componentPage,
} from "@earendil-works/pi-roam/v1/testing/component";
import { componentOf, RequestSheet, useRequest } from "@earendil-works/pi-roam/v1/web";
import { TitleBarItem } from "@earendil-works/pi-roam/v1/web/chrome";
import { waitFor, within } from "@testing-library/dom";
import type { ReactNode } from "react";
import { BriefSettings } from "../../brief/settings.tsx";
import { wordsIn } from "../../brief/text.ts";
import { AsksForMe, type CoordinatorId, CoordinatorKind, FIRST_SETTINGS, JobsForMe } from "../../contract.ts";
import type { Step } from "../../jobs/store.ts";
import { BotsRail } from "../../rail/rail.tsx";
import { StopAll } from "../../stopall/contract.ts";
import { clockOfPage } from "../../test/clock.ts";
import { unfollowed } from "../../test/unfollowed.ts";
import {
	ask,
	askCall,
	jobNow,
	newCoordinator,
	newJob,
	newProject,
	newSession,
	sendBackAs,
	stepJob,
	withdraw,
} from "../../test/world.node.ts";
import { BotsAppView } from "../../view/app.tsx";
import { ofBots } from "../../view/stray.tsx";
import { Picked, Talks, Today } from "../contract.ts";
import { isLifted, looked, stopNowIs } from "./page.node.ts";

const HOUR = 3_600_000;
/** What the page calls Mod. */
const MOD = /^Mac/.test(navigator.platform) ? "Meta" : "Control";
const KEY = `{${MOD}>}{Shift>}j{/Shift}{/${MOD}}`;
const closed = { state: "closed", closed: { outcome: "accepted", by: { kind: "plugin" }, note: "" } } as const;

const BUILT_INS = ["things", "transcript", "mentions", "preferences", "sessions", "providers", "coding"];
/** No title bar here: the button shows where it is declared. */
const doorPage = (options: ComponentPageOptions = {}) =>
	componentPage({
		builtIns: BUILT_INS,
		components: [componentOf(TitleBarItem, ({ children }: { children: ReactNode }) => children)],
		...options,
	});
/** The one line that a phone has for the lists. */
const LISTS = /needs? you(,|$)|(cần bạn|chờ)(,|$)/;
/** The door is there by itself, as on every page. */
const opened = async (at: ComponentPage, name: string, unfolds = true) => {
	at.render(null);
	const door = await button(at, name);
	await at.loaded();
	await at.user.click(door);
	await at.screen.findByRole("dialog", { name: "Coordinator" });
	await at.loaded();
	if (unfolds) await unfold(at);
	await at.loaded();
};
/** On a phone the lists are folded at first. */
const unfold = async (at: ComponentPage) => {
	const line = at.screen.queryByRole("button", { name: LISTS, expanded: false });
	if (line !== null) await at.user.click(line);
};
const button = (at: ComponentPage, name: string | RegExp) => at.screen.findByRole("button", { name });
const gone = (at: ComponentPage) => waitFor(() => assert.ok(at.screen.queryByRole("dialog") === null));
const part = async (at: ComponentPage, name: string) => within(await at.screen.findByRole("region", { name }));

/** Otto with a session, a project Shop with a question waiting in one of its own, and the job `running`. */
async function asked(at: ComponentPage, running: string) {
	const asker = await newSession(at.team, "Otto's");
	const coordinator = await newCoordinator(at.team, "Otto");
	const shop = await newProject(at.team, "Shop");
	await ask(await newSession(shop.project, "Fix the cart"), "Which cart?");
	await newJob({ ...shop, coordinator, coordinatorName: "Otto", asker }, running, { state: "running" });
}

it("tells the notices of what it shows, and of what is folded only once that is opened", async () => {
	const at = await doorPage();
	const asker = await newSession(at.team, "Otto's");
	const shop = await newProject(at.team, "Shop");
	const by = { ...shop, asker, coordinator: await newCoordinator(at.team, "Otto"), coordinatorName: "Otto" };
	for (const name of ["A", "B", "C", "D"]) await ask(await newSession(shop.project, name), `Which ${name}?`);
	const jobs: string[] = [];
	for (const name of ["E", "F", "G"]) jobs.push(await newJob(by, name, { state: "failed", why: "run-failed" }));
	await opened(at, "Coordinator: 7 waiting for you");
	const told = () =>
		at.calls.log
			.filter(({ method }) => method === "saw")
			.flatMap(({ args }) => (args[0] as { keys: string[] }).keys)
			.join();
	const toldOf = () => jobs.filter((id) => told().includes(id)).length;
	await waitFor(() => assert.equal(toldOf(), 1));
	const needs = await part(at, "Needs you");
	assert.equal(needs.getAllByRole("listitem").length, 5);
	await at.user.click(needs.getByRole("button", { name: "2 more" }));
	assert.equal(needs.getAllByRole("listitem").length, 7);
	await waitFor(() => assert.equal(toldOf(), 3));
});

it("says how to make a coordinator, and opens and closes by key too", async () => {
	const at = await doorPage({ as: "owner" });
	await opened(at, "Coordinator");
	const sheet = within(await at.screen.findByRole("dialog", { name: "Coordinator" }));
	await sheet.findByText(/There is no coordinator yet/);
	assert.match((await sheet.findByRole("link", { name: "Open Bots" })).getAttribute("href")!, /beowulf\.bots/);
	await at.user.keyboard("{Escape}");
	await gone(at);
	await at.user.keyboard(KEY);
	await at.screen.findByRole("dialog", { name: "Coordinator" });
	await at.user.keyboard(KEY);
	await gone(at);
});

const made = (at: ComponentPage) =>
	["makeThing", "makeWorkspace", "takeOn"].map((name) => at.calls.log.filter(({ method }) => method === name).length);

it("makes a coordinator and starts its chat with one press, once also when pressed twice", async () => {
	const at = await doorPage({ as: "owner" });
	await opened(at, "Coordinator");
	const make = await button(at, "Make a coordinator");
	assert.deepEqual(made(at), [0, 0, 0], "nothing without a press");
	// Not `dblClick`, whose second press has to land on the same button: the next one may be in its place by then.
	await at.user.mouse.move(make);
	for (let press = 0; press < 2; press++) {
		await at.user.mouse.down();
		await at.user.mouse.up();
	}
	await waitFor(() => assert.deepEqual(made(at), [1, 1, 1]));
	await at.loaded();
	assert.deepEqual(made(at), [1, 1, 1]);
	assert.equal(at.screen.queryByRole("button", { name: "Make a coordinator" }), null);
	// The coordinator is named as soon as it is there, its chat a moment later.
	await within(await talksTo(at, "Coordinator")).findByRole("textbox");
	assert.equal(at.screen.queryByText(/has no chat you can open/), null);
	const { thing } = at.calls.log.find(({ method }) => method === "takeOn")!.params as { thing: CoordinatorId };
	const { session } = at.calls.log.find(({ method }) => method === "takeOn")!.args[0] as { session: SessionId };
	const own = await at.host.get(CoordinatorKind.contract, { workspace: at.pi, thing }, context);
	await withTicks(own, "edit")!.letGo({ session }, context);
	const again = await button(at, "Start a chat");
	await at.loaded();
	assert.equal((again as HTMLButtonElement).disabled, false, "a new one can be started once it was let go");
});

it("goes on with the coordinator it made when its chat couldn't be started", async () => {
	const at = await doorPage({ as: "owner" });
	at.calls.refuse(Workspace, "makeWorkspace", new Error("no room"));
	await opened(at, "Coordinator");
	await at.user.click(await button(at, "Make a coordinator"));
	const start = await button(at, "Start a chat");
	await at.loaded();
	assert.deepEqual(made(at), [1, 1, 0], "it isn't tried again by itself");
	await at.user.click(start);
	await waitFor(() => assert.deepEqual(made(at), [1, 2, 1]));
});

it("offers to make a coordinator only to who may make one", async () => {
	const at = await doorPage();
	await opened(at, "Coordinator");
	await inSheet(at, /There is no coordinator yet/);
	await at.loaded();
	assert.equal(at.screen.queryByRole("button", { name: "Make a coordinator" }), null);
});

it("offers to make a coordinator in Vietnamese too", async () => {
	const at = await doorPage({ as: "owner", language: "vi", expectErrors: "most texts here have no Vietnamese" });
	await opened(at, "Coordinator");
	await button(at, "Tạo điều phối viên");
	await inSheet(at, /^Chưa có điều phối viên nào/);
});

it("counts and lists what needs the reader, what runs and what was done today", async () => {
	const at = await doorPage();
	const asker = await newSession(at.team, "Otto's");
	const shop = await newProject(at.team, "Shop");
	// One coordinator may not have as many open.
	const by = async (coordinatorName: string) => ({
		...{ ...shop, asker, coordinatorName },
		coordinator: await newCoordinator(at.team, coordinatorName),
	});
	const [otto, ann] = [await by("Otto"), await by("Ann")];
	await ask(await newSession(shop.project, "Fix the cart"), "Which cart?");
	await newJob(otto, "Pay", { state: "waiting" });
	await newJob(otto, "Ship", { state: "failed", why: "run-failed" });
	// Each a second older than the next: the list shows the latest first.
	for (const [at, name] of ["A", "B", "C", "D", "E", "F"].entries())
		await newJob(ann, `Run ${name}`, { state: "running" }, at * 1_000);
	await newJob(otto, "Old", closed, 23.5 * HOUR);
	await newJob(otto, "Prices", closed);
	// The server's list began while Old was a day's, and the page has been open since.
	const { now } = Date;
	Date.now = () => now() + HOUR;
	await opened(at, "Coordinator: 3 waiting for you");
	const needs = await part(at, "Needs you");
	needs.getByText("Which cart?");
	needs.getByText("Pay");
	needs.getByText("Ship");
	const running = await part(at, "Running");
	assert.ok(running.queryByText("Pay") === null);
	running.getByText("Run E");
	assert.ok(running.queryByText("Run F") === null);
	await at.user.click(running.getByRole("button", { name: "1 more" }));
	await running.findByText("Run F");
	const done = await part(at, "Done today");
	done.getByText("1");
	assert.ok(done.queryByText("Prices") === null);
	await at.user.click(done.getByRole("button", { name: "Done today: 1" }));
	await done.findByText("Prices");
	assert.ok(done.queryByText("Old") === null);
});

const over = async (at: ComponentPage) => within(await at.screen.findByRole("dialog", { name: "Needs you" }));
const overGone = (at: ComponentPage) =>
	waitFor(() => assert.ok(at.screen.queryByRole("dialog", { name: "Needs you" }) === null));
const answers = (at: ComponentPage) =>
	at.calls.log.filter(({ method }) => method === "answer").map(({ args }) => (args[0] as { answer: unknown }).answer);

for (const viewport of [
	{ width: 1280, height: 900, phone: false },
	{ width: 390, height: 844, phone: true },
])
	it(`answers a question over the chat, once, at ${viewport.width}`, async () => {
		const at = await doorPage({ viewport });
		await asked(at, "Run A");
		await opened(at, "Coordinator: 1 waiting for you");
		const { href } = location;
		const row = await (await part(at, "Needs you")).findByRole("button", { name: "Which cart?" });
		await at.user.click(row);
		const link = await (await over(at)).findByRole("link", { name: "Open the session that asks" });
		assert.match(link.getAttribute("href")!, /\/w\//);
		await at.user.keyboard("{Escape}");
		await overGone(at);
		await at.screen.findByRole("region", { name: "Conversation with Otto" });
		await waitFor(() => assert.ok(document.activeElement === row, "back on the question"));
		await at.user.click(row);
		const sheet = await over(at);
		await at.user.type(await sheet.findByRole("textbox"), "The shop's");
		// The sheet may be closed before the second press, which then lands on what is behind it.
		let isBehind = false;
		await at.user.dblClick(sheet.getByRole("button", { name: "Submit" })).catch((error: Error) => {
			if (!/^the (press|release) meant for .* landed on /s.test(error.message)) throw error;
			isBehind = true;
		});
		await overGone(at);
		await waitFor(() => assert.ok(at.screen.queryByRole("button", { name: "Which cart?" }) === null));
		await at.loaded();
		const focused = document.activeElement!;
		// A press on what does nothing takes the focus to the door itself or to nothing: no key presses anything there.
		if (isBehind)
			assert.ok(!focused.matches("a, button, input, textarea, [role=button]"), focused.outerHTML.slice(0, 200));
		else assert.equal(focused.getAttribute("aria-label"), "Needs you", "not behind the sheet");
		assert.ok(at.screen.queryByRole("dialog", { name: "Coordinator" }) !== null, "the door stays open");
		assert.deepEqual(answers(at), [{ text: "The shop's" }]);
		await at.screen.findByRole("region", { name: "Conversation with Otto" });
		assert.equal(location.href, href);
	});

/** Presses until it took: Pi draws a question's choices anew when any request changes, also under the press. */
async function pressed(at: ComponentPage, find: () => HTMLElement | null, took: () => boolean) {
	await waitFor(
		async () => {
			if (took()) return;
			const one = find();
			assert.ok(one, "drawn");
			await at.user.click(one).catch((error: Error) => {
				if (!/ landed on |left the page before the press/.test(error.message)) throw error;
			});
			await at.loaded();
			assert.ok(took(), "the press took");
		},
		{ timeout: 30_000 },
	);
}

it("answers over the chat what a job waits for, by its choices", async () => {
	const at = await doorPage();
	const asker = await newSession(at.team, "Otto's");
	const shop = await newProject(at.team, "Shop");
	const by = { ...shop, asker, coordinatorName: "Otto", coordinator: await newCoordinator(at.team, "Otto", [asker]) };
	const session = await newSession(shop.project, "Pay");
	await ask(session, "Which bank?", ["The old one", "The new one"]);
	await newJob(by, "Pay", { state: "waiting", session });
	await opened(at, "Coordinator: 1 waiting for you");
	await at.user.click(await (await part(at, "Needs you")).findByRole("button", { name: "Answer" }));
	const sheet = await over(at);
	await sheet.findByText("Which bank?");
	const choice = () => sheet.queryByRole("radio", { name: "The new one" });
	await pressed(at, choice, () => choice()?.getAttribute("aria-checked") === "true");
	await pressed(
		at,
		() => sheet.queryByRole("button", { name: "Submit" }),
		() => answers(at).length > 0,
	);
	await overGone(at);
	assert.deepEqual(answers(at), [{ text: "The new one" }]);
});

it("keeps a note that is being written for a job another person sends back first", async () => {
	const at = await doorPage();
	const asker = await newSession(at.team, "Otto's");
	const shop = await newProject(at.team, "Shop");
	const by = { ...shop, asker, coordinatorName: "Otto", coordinator: await newCoordinator(at.team, "Otto", [asker]) };
	const report = { outcome: "done", summary: "Fast.", evidence: "12 passed" } as const;
	const session = await newSession(shop.project, "Done");
	const job = await newJob(by, "Job done", { state: "reported", report, session });
	await opened(at, "Coordinator: 1 waiting for you");
	const needs = await part(at, "Needs you");
	await at.user.click(await needs.findByRole("button", { name: "Send back" }));
	const sheet = within(await at.screen.findByRole("dialog", { name: 'Send "Job done" back?' }));
	const note = sheet.getByLabelText<HTMLTextAreaElement>("What is still missing?");
	await at.user.type(note, "Too slow.");
	const row = needs.getByText("Job done").closest("li")!;
	await sendBackAs("someone" as PersonId, job, (await jobNow(job)).changedAt, "Theirs.");
	await waitFor(() => assert.ok(!row.isConnected, "its row is gone"));
	await at.user.click(sheet.getByRole("button", { name: "Send back" }));
	await sheet.findByText(/The job changed since you opened this, so nothing was sent/);
	assert.ok(note.isConnected && note.value === "Too slow.");
});

it("keeps a note to send back when the key closes the coordinator's sheet, and drops it on Cancel", async () => {
	const at = await doorPage();
	const asker = await newSession(at.team, "Otto's");
	const shop = await newProject(at.team, "Shop");
	const by = { ...shop, asker, coordinatorName: "Otto", coordinator: await newCoordinator(at.team, "Otto", [asker]) };
	const report = { outcome: "done", summary: "Fast.", evidence: "12 passed" } as const;
	const session = await newSession(shop.project, "Done");
	await newJob(by, "Job done", { state: "reported", report, session });
	const form = async () => {
		await apart();
		await at.user.click(await (await part(at, "Needs you")).findByRole("button", { name: "Send back" }));
		return within(await at.screen.findByRole("dialog", { name: 'Send "Job done" back?' }));
	};
	const noteIn = (sheet: Awaited<ReturnType<typeof form>>) =>
		sheet.getByLabelText<HTMLTextAreaElement>("What is still missing?");
	await opened(at, "Coordinator: 1 waiting for you");
	await at.user.type(noteIn(await form()), "Too slow.");
	await at.user.keyboard(KEY);
	await gone(at);
	await at.user.keyboard(KEY);
	await at.screen.findByRole("dialog", { name: "Coordinator" });
	const again = await form();
	assert.equal(noteIn(again).value, "Too slow.");
	await apart();
	await at.user.click(again.getByRole("button", { name: "Cancel" }));
	assert.equal(noteIn(await form()).value, "");
});

/** Whatever the reader decides or stops. */
const decided = (at: ComponentPage) =>
	at.calls.log
		.map(({ method }) => method)
		.filter((name) => ["answer", "decline", "closeJob", "stopJob", "stop", "pause"].includes(name));
/** Longer than any double click. */
const apart = () => new Promise((done) => setTimeout(done, 700));

/** The door with all that opens the answer sheet: a question, a held call, a job that asks and one that waits. */
async function asking(viewport: { width: number; height: number; phone: boolean }) {
	// The page reports what waits for the commands' menu for longer than 10 seconds.
	const at = await doorPage({ as: "owner", viewport, builtIns: [...BUILT_INS, "commands"] });
	const asker = await newSession(at.team, "Otto's");
	const shop = await newProject(at.team, "Shop");
	const by = { ...shop, asker, coordinatorName: "Otto", coordinator: await newCoordinator(at.team, "Otto", [asker]) };
	const pay = await newSession(shop.project, "Pay");
	await ask(pay, "Which bank?", ["The old one", "The new one"]);
	await newJob(by, "Pay", { state: "waiting", session: pay });
	const report = { outcome: "done", summary: "Fast.", evidence: "12 passed" } as const;
	await newJob(by, "Speed", { state: "reported", report });
	await newJob(by, "Ship", { state: "asked" });
	const held = await askCall(asker, "bash");
	await ask(await newSession(shop.project, "Cart"), "Which cart?");
	await opened(at, "Coordinator: 5 waiting for you");
	const needs = await part(at, "Needs you");
	const row = (name: string | RegExp) => needs.findByRole("button", { name });
	return {
		...{ at, needs, held, question: await row("Which cart?"), call: await row("A coordinator wants to use bash") },
		...{ job: await row(/Ship/), waits: await row("Answer") },
	};
}

for (const viewport of [
	{ width: 1280, height: 900, phone: false },
	{ width: 390, height: 844, phone: true },
]) {
	it(`decides nothing by a double press that opens the answer sheet, whatever of it comes there, at ${viewport.width}`, async () => {
		const { at, question, call, job, waits } = await asking(viewport);
		for (const [row, ...names] of [
			[question, "Decline"],
			[call, "Allow this call", "Decline"],
			[job, "Approve", "Always allow in this project", "Decline"],
			[waits, "Decline"],
		] as const)
			for (const name of names) {
				await apart();
				await at.user.click(row);
				const box = (await (await over(at)).findByRole("button", { name })).getBoundingClientRect();
				await apart();
				await at.user.keyboard("{Escape}");
				await overGone(at);
				// The row where that button will be.
				const { cssText } = row.style;
				row.style.cssText = `position: fixed; z-index: 9; inset: 0 auto auto 0; margin: 0; width: ${box.width}px; height: ${box.height}px`;
				const { x, y } = row.getBoundingClientRect();
				row.style.translate = `${box.x - x}px ${box.y - y}px`;
				const spot = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
				const there = () => document.elementFromPoint(spot.x, spot.y)?.closest("button")?.textContent;
				assert.equal(there(), row.textContent);
				await at.user.mouse.move(spot);
				await at.user.mouse.down();
				await at.user.mouse.up();
				await waitFor(() => assert.equal(there(), name), { timeout: 500 });
				await at.user.mouse.down();
				await at.user.mouse.up();
				await at.loaded();
				assert.deepEqual(decided(at), [], name);
				row.style.cssText = cssText;
				await apart();
				await at.user.keyboard("{Escape}");
				await overGone(at);
			}
	});

	it(`decides nothing behind the answer sheet that the first press closes, at ${viewport.width}`, async () => {
		const { at, needs, held, question, job, waits } = await asking(viewport);
		// Pi's own form of the held call, as in the session that asks.
		const PiForm = () => <RequestSheet state={useRequest(held)} />;
		at.render(
			<section aria-label="Pi's">
				<PiForm />
			</section>,
		);
		// The door's sheet hides it from who reads by role.
		const pis = await at.screen.findByRole("region", { name: "Pi's", hidden: true });
		const accept = needs.getByRole("button", { name: /^Accept/ });
		const stop = needs.getByRole("button", { name: "Stop all work" });
		const expected: string[] = [];
		for (const [row, name, does] of [
			[question, "Decline", "decline"],
			[waits, "Submit", "answer"],
			[job, "Approve", "answer"],
		] as const) {
			await at.user.click(row);
			const sheet = await over(at);
			await sheet.findByRole("button", { name });
			if (name === "Submit") clickAt(await sheet.findByRole("radio", { name: "The new one" }), 1);
			await apart();
			// Pi takes a form off the page while its request is read again, and puts a new one there.
			const [button, behind] = await waitFor(() => [
				sheet.getByRole("button", { name }),
				within(pis).getByRole("button", { name: "Decline", hidden: true }),
			]);
			assert.ok(button!.isConnected && behind!.isConnected);
			clickAt(button!, 1);
			for (const second of [accept, stop, behind!]) clickAt(second, 2);
			expected.push(does);
			await overGone(at);
			await at.loaded();
			assert.deepEqual(decided(at), expected, `${name}, then what is behind`);
			assert.ok(at.screen.queryByRole("dialog", { name: "Stop all work?" }) === null);
			await apart();
		}
		clickAt(accept, 1);
		await waitFor(() => assert.deepEqual(decided(at), [...expected, "closeJob"], "by itself"));
	});
}

it("shows a held call whole where it is allowed, and allows none from its row", async () => {
	const at = await doorPage();
	await askCall(await newSession(at.team, "Otto's"), "bash");
	await opened(at, "Coordinator: 1 waiting for you");
	const needs = await part(at, "Needs you");
	const row = await needs.findByRole("button", { name: "A coordinator wants to use bash" });
	assert.ok(needs.queryByRole("button", { name: /Allow/ }) === null);
	await at.user.click(row);
	const sheet = await over(at);
	await sheet.findByRole("button", { name: /Allow/ });
	sheet.getByText("bash");
	sheet.getByText("{}");
	assert.deepEqual(answers(at), []);
});

it("offers no answer once the question was taken back, and says so", async () => {
	const at = await doorPage();
	const session = await newSession(at.team, "Otto's");
	const request = await ask(session, "Which cart?");
	await opened(at, "Coordinator: 1 waiting for you");
	await at.user.click(await (await part(at, "Needs you")).findByRole("button", { name: "Which cart?" }));
	const sheet = await over(at);
	await sheet.findByRole("textbox");
	await withdraw(session, request);
	await waitFor(() => assert.ok(sheet.queryByRole("textbox") === null));
	assert.ok(sheet.queryByRole("button", { name: "Submit" }) === null);
	await sheet.findByText(/closed/i);
	assert.deepEqual(answers(at), []);
});

it("shows a job as done for 24 hours, also on a page that stays open", async () => {
	const at = await doorPage();
	const chat = await newSession(at.team, "Otto's");
	const otto = await newCoordinator(at.team, "Otto", [chat]);
	const by = { ...(await newProject(at.team, "Shop")), asker: chat, coordinator: otto, coordinatorName: "Otto" };
	const over = { state: "closed", closed: { outcome: "accepted", by: { kind: "plugin" }, note: "" } } as const;
	await newJob(by, "Prices", over, 23 * HOUR);
	const later = clockOfPage();
	await opened(at, "Coordinator");
	const done = await part(at, "Done today");
	await done.findByRole("button", { name: "Done today: 1" });
	later(HOUR);
	await waitFor(() => assert.equal(done.queryByRole("button", { name: "Done today: 1" }), null));
});

it("says Stopping of the same job in the rail, the project list, the brief and the door", async () => {
	const at = await doorPage({ as: "owner" });
	const chat = await newSession(at.team, "Otto's");
	const coordinator = await newCoordinator(at.team, "Otto", [chat]);
	const shop = await newProject(at.team, "Shop");
	const session = await newSession(shop.project, "Fix the total");
	const row = session as unknown as WorkspaceId;
	await at.things.setFacts({ row, kind: SessionWorkspace.name, attention: "working" });
	const by = { ...shop, asker: chat, coordinator, coordinatorName: "Otto" };
	const job = await newJob(by, "Fix the total", { state: "running", session });
	await stepJob(job, { state: "stopping", why: "run-stopped", stopAt: Date.now() } as Step);
	const model = {
		rootPath: [],
		state: { useSelected: () => false },
		// No tree is drawn here.
		source: { useLevel: () => ({ kind: "unavailable" }) },
	};
	const nav = { value: "bot", inner: [], go: () => {}, replace: () => {} };
	const path = [{ workspace: at.team, kind: "pi.testing.places.place", name: "Team", present: true, opensWith: null }];
	at.render(
		<>
			<BotsRail model={model as never} root={at.team} />
			<BotsAppView focus={null} path={path as never} root={null} route={nav as never} />
			<BriefSettings workspace={at.team} />
		</>,
	);
	const rail = () => document.querySelector('[data-rail-bot="Shop"] [data-rail-line]')?.textContent;
	await waitFor(() => assert.equal(rail(), "Stopping Fix the total"));
	await at.screen.findByText(/Shop · 1 stopping|^1 stopping$/);
	await at.user.click(await button(at, wordsIn("en").show));
	await at.screen.findByText(/“Fix the total”: stopping/);
	await at.loaded();
	assert.equal(document.querySelector("[data-door]"), null, "the row in the rail stands in for the button");
	await at.user.keyboard("{Meta>}{Shift>}j{/Shift}{/Meta}");
	const running = await part(at, "Running");
	running.getByText("Fix the total");
	running.getByText(/^Stopping/);
	assert.equal(running.queryByText(/^Working/), null);
});

it("remembers the coordinator the person picked", async () => {
	const at = await doorPage();
	for (const name of ["Otto", "Ann"]) await newCoordinator(at.team, name);
	await opened(at, "Coordinator");
	await at.screen.findByRole("region", { name: "Conversation with Ann" });
	await at.user.click(await at.screen.findByRole("combobox", { name: /Talk to/ }));
	await at.user.click(await at.screen.findByRole("option", { name: "Otto" }));
	await at.screen.findByRole("region", { name: "Conversation with Otto" });
	await at.loaded();
	await at.user.keyboard("{Escape}");
	await gone(at);
	await at.user.click(await button(at, "Coordinator"));
	await at.screen.findByRole("region", { name: "Conversation with Otto" });
});

const talksTo = (at: ComponentPage, name: string) =>
	at.screen.findByRole("region", { name: `Conversation with ${name}` });
const picks = async (at: ComponentPage, name: string) => {
	await at.user.click(await at.screen.findByRole("combobox", { name: /Talk to/ }));
	await at.user.click(await at.screen.findByRole("option", { name }));
	await talksTo(at, name);
	await at.loaded();
};
/** How often the page saved a pick. */
const saved = (at: ComponentPage) =>
	at.calls.log.filter(({ method, args }) => method === "set" && "value" in Object(args[0]));
const held = async (at: ComponentPage, thing: CoordinatorId) =>
	withTicks(await at.host.get(CoordinatorKind.contract, { workspace: at.team, thing }, context), "edit")!;
const inSheet = (at: ComponentPage, text: string | RegExp) =>
	waitFor(() => within(at.screen.getByRole("dialog", { name: "Coordinator" })).getByText(text));

it("stays with the picked coordinator when it is given a session, and when that is let go", async () => {
	const at = await doorPage();
	await newCoordinator(at.team, "Ann", [await newSession(at.team, "Ann's")]);
	const otto = await newCoordinator(at.team, "Otto");
	const session: SessionId = await newSession(at.team, "Otto's");
	await opened(at, "Coordinator");
	await picks(at, "Otto");
	await inSheet(at, /Otto has no chat you can open/);
	await (await held(at, otto)).takeOn({ session }, context);
	await waitFor(() => assert.ok(at.screen.queryByText(/has no chat you can open/) === null));
	await at.loaded();
	await talksTo(at, "Otto");
	await (await held(at, otto)).letGo({ session }, context);
	await inSheet(at, /Otto has no chat you can open/);
	assert.equal(saved(at).length, 1, "only the person picks");
});

it("stays with the coordinator it shows when one is made that comes before it", async () => {
	const at = await doorPage();
	await newCoordinator(at.team, "Otto");
	await opened(at, "Coordinator");
	await talksTo(at, "Otto");
	await newCoordinator(at.team, "Ann");
	await at.screen.findByRole("combobox", { name: /Talk to/ });
	await at.loaded();
	await talksTo(at, "Otto");
	assert.equal(saved(at).length, 0);
});

it("asks before it goes to the only coordinator left when the one it shows is gone", async () => {
	const at = await doorPage();
	await newCoordinator(at.team, "Otto");
	const session = await newSession(at.team, "Ann's");
	const ann = await newCoordinator(at.team, "Ann", [session]);
	await opened(at, "Coordinator");
	await talksTo(at, "Ann");
	await at.things.remove({ workspace: at.team, thing: ann } as never);
	await inSheet(at, /The conversation you picked is no longer there/);
	await picks(at, "Otto");
});

it("stays with the picked one when its session is let go and it comes after another", async () => {
	const at = await doorPage();
	await newCoordinator(at.team, "Ann");
	const session = await newSession(at.team, "Otto's");
	const otto = await newCoordinator(at.team, "Otto", [session]);
	await opened(at, "Coordinator");
	await picks(at, "Otto");
	await (await held(at, otto)).letGo({ session }, context);
	await inSheet(at, /has no chat you can open/);
	await at.loaded();
	await talksTo(at, "Otto");
});

it("goes to the picked one that was given a session while the sheet was closed", async () => {
	const at = await doorPage();
	await newCoordinator(at.team, "Ann");
	const otto = await newCoordinator(at.team, "Otto");
	const session = await newSession(at.team, "Otto's");
	await opened(at, "Coordinator");
	await picks(at, "Otto");
	await at.user.keyboard("{Escape}");
	await gone(at);
	await (await held(at, otto)).takeOn({ session }, context);
	await at.loaded();
	await at.user.click(await button(at, "Coordinator"));
	await at.loaded();
	await talksTo(at, "Otto");
});

it("stays with the session it went to when the coordinator gets its first one back", async () => {
	const at = await doorPage();
	const [one, two] = [await newSession(at.team, "One"), await newSession(at.team, "Two")];
	const otto = await newCoordinator(at.team, "Otto", [one, two]);
	await opened(at, "Coordinator");
	const chosen = async () => (await at.screen.findByRole("combobox", { name: /Talk to/ })).textContent!;
	const [mine, other] = (await chosen()).includes("One") ? [one, "Two"] : [two, "One"];
	await (await held(at, otto)).letGo({ session: mine }, context);
	await waitFor(() => assert.equal(at.screen.queryByRole("combobox", { name: /Talk to/ }), null));
	await at.loaded();
	await (await held(at, otto)).takeOn({ session: mine }, context);
	const now = await chosen();
	await at.loaded();
	assert.match(now, new RegExp(other));
	assert.match(await chosen(), new RegExp(other));
});

/** The sheet asks: nobody is shown, and there is nothing to write or speak to. */
const asks = async (at: ComponentPage) => {
	await inSheet(at, /The conversation you picked is no longer there/);
	await at.loaded();
	assert.equal(at.screen.queryByRole("region", { name: /^Conversation with/ }), null);
	const sheet = document.querySelector("[data-door-sheet]")!;
	assert.equal(sheet.querySelector("[data-composer-send], [data-voice], [contenteditable], textarea"), null);
};
const reopened = async (at: ComponentPage) => {
	await at.user.keyboard("{Escape}");
	await gone(at);
	await at.user.click(await button(at, "Coordinator"));
	await at.screen.findByRole("dialog", { name: "Coordinator" });
	await at.loaded();
};

for (const viewport of [
	{ width: 1280, height: 900, phone: false },
	{ width: 390, height: 844, phone: true },
])
	it(`asks once, by keyboard too, when the picked one is gone and one other is left, at ${viewport.width}`, async () => {
		const at = await doorPage({ viewport });
		await newCoordinator(at.team, "Ann", [await newSession(at.team, "Chat one")]);
		const otto = await newCoordinator(at.team, "Otto", [await newSession(at.team, "Chat two")]);
		await opened(at, "Coordinator");
		await picks(at, "Otto");
		await at.user.keyboard("{Escape}");
		await gone(at);
		await at.things.remove({ workspace: at.team, thing: otto } as never);
		await at.loaded();
		await at.user.click(await button(at, "Coordinator"));
		await asks(at);
		const sheet = document.querySelector("[data-door-sheet]")!;
		assert.ok(sheet.scrollWidth <= sheet.clientWidth);
		(await at.screen.findByRole("combobox", { name: /Talk to/ })).focus();
		await at.user.keyboard("{Enter}");
		const isAt = (name: string) =>
			waitFor(() => assert.equal(document.activeElement, at.screen.getByRole("option", { name })));
		await isAt("Choose a coordinator");
		await at.user.keyboard("{ArrowDown}");
		await isAt("Ann");
		await at.user.keyboard("{Enter}");
		await talksTo(at, "Ann");
		await at.loaded();
		assert.equal(saved(at).length, 2);
		await reopened(at);
		await talksTo(at, "Ann");
	});

it("asks for the only coordinator again when it lost the picked session, and goes on with it", async () => {
	const at = await doorPage();
	const [one, two] = [await newSession(at.team, "One"), await newSession(at.team, "Two")];
	const otto = await newCoordinator(at.team, "Otto", [one, two]);
	await opened(at, "Coordinator");
	await at.user.click(await at.screen.findByRole("combobox", { name: /Talk to/ }));
	await at.user.click(await at.screen.findByRole("option", { name: /Two/ }));
	await at.loaded();
	await at.user.keyboard("{Escape}");
	await gone(at);
	await (await held(at, otto)).letGo({ session: two }, context);
	await at.loaded();
	await at.user.click(await button(at, "Coordinator"));
	await asks(at);
	await picks(at, "Otto");
	await reopened(at);
	await talksTo(at, "Otto");
});

it("goes to nobody, says so and keeps the lists, when the pick can't be read", async () => {
	const at = await doorPage();
	for (const name of ["Ann", "Otto"]) await newCoordinator(at.team, name, [await newSession(at.team, name)]);
	await ask(await newSession(at.team, "Fix the cart"), "Which cart?");
	at.calls.refuseHolds(MyPreferences, "No preferences here.");
	await opened(at, "Coordinator: 1 waiting for you");
	await inSheet(at, /couldn't be read, so none is shown. Reload the page to try again/);
	(await part(at, "Needs you")).getByRole("button", { name: /Which cart/ });
	const sheet = document.querySelector("[data-door-sheet]")!;
	assert.equal(at.screen.queryByRole("region", { name: /^Conversation with/ }), null);
	assert.doesNotMatch(sheet.textContent!, /no longer there/);
});

it("shows no other name and no question while the pick is read, then the picked one", async () => {
	const at = await doorPage();
	await newCoordinator(at.team, "Ann", [await newSession(at.team, "Chat one")]);
	const session = await newSession(at.team, "Chat two");
	await newCoordinator(at.team, "Otto", [session]);
	const mine = await at.host.get(MyPreferences, { key: Picked.name }, context);
	await mine.set({ version: Picked.version, value: session }, context);
	mine.release();
	// The list is there first.
	const list = await at.host.get(Talks, {}, context);
	await waitFor(() => assert.equal(list.talks.value.length, 2));
	const seen = new Set<string>();
	const look = () => {
		const text = document.querySelector("[data-door-sheet]")?.textContent ?? "";
		if (/no longer there/.test(text)) seen.add("question");
		for (const one of document.querySelectorAll('[aria-label^="Conversation with"]'))
			seen.add(one.getAttribute("aria-label")!);
	};
	new MutationObserver(look).observe(document.body, { attributes: true, childList: true, subtree: true });
	at.frames.gate(Picked.name);
	at.render(null);
	await at.user.click(await button(at, "Coordinator"));
	const conversation = await part(at, "Conversation");
	await conversation.findByText("Loading…");
	const slow = /takes longer than usual. Reload the page to try again/;
	assert.equal(conversation.queryByText(slow), null);
	await conversation.findByText(slow, {}, { timeout: 15_000 });
	at.frames.release();
	await talksTo(at, "Otto");
	await at.loaded();
	assert.deepEqual([...seen], ["Conversation with Otto"]);
	list.release();
});

it("says in Vietnamese too that the conversation takes long to load, and goes on by itself", async () => {
	const at = await doorPage({ language: "vi", expectErrors: "most texts here have no Vietnamese, and each is told" });
	await newCoordinator(at.team, "Otto", [await newSession(at.team, "Otto's")]);
	at.frames.gate(Picked.name);
	at.render(null);
	await at.user.click(await button(at, "Coordinator"));
	const conversation = await part(at, "Conversation");
	await conversation.findByText(/lâu hơn bình thường. Hãy tải lại trang/, {}, { timeout: 15_000 });
	assert.equal(at.screen.queryByRole("region", { name: /^Conversation with/ }), null);
	at.frames.release();
	await talksTo(at, "Otto");
	assert.equal(at.screen.queryByText(/lâu hơn bình thường/), null);
});

it("goes to the only coordinator without a question when none was ever picked", async () => {
	const at = await doorPage();
	await newCoordinator(at.team, "Otto", [await newSession(at.team, "Otto's")]);
	await opened(at, "Coordinator");
	await talksTo(at, "Otto");
	assert.equal(at.screen.queryByRole("combobox", { name: /Talk to/ }), null);
	assert.equal(saved(at).length, 0);
});

it("asks when the pick changes elsewhere to one that is gone", async () => {
	const at = await doorPage();
	for (const name of ["Ann", "Otto"]) await newCoordinator(at.team, name, [await newSession(at.team, name)]);
	await opened(at, "Coordinator");
	await picks(at, "Otto");
	const mine = await at.host.get(MyPreferences, { key: Picked.name }, context);
	await mine.set({ version: Picked.version, value: "gone" }, context);
	await asks(at);
});

it("stays with the picked one when the link drops", async () => {
	const sockets: WebSocket[] = [];
	const Real = WebSocket;
	globalThis.WebSocket = class extends Real {
		constructor(...args: ConstructorParameters<typeof Real>) {
			super(...args);
			sockets.push(this);
		}
	};
	const at = await doorPage();
	for (const name of ["Ann", "Otto"]) await newCoordinator(at.team, name, [await newSession(at.team, name)]);
	await opened(at, "Coordinator");
	await picks(at, "Otto");
	const closed = sockets.map((socket) => new Promise((resolve) => socket.addEventListener("close", resolve)));
	for (const socket of sockets) socket.close();
	assert.ok((await Promise.all(closed)).length > 0);
	await new Promise((resolve) => setTimeout(resolve, 500));
	await talksTo(at, "Otto");
	await at.user.keyboard("{Escape}");
	await gone(at);
	await at.user.click(await button(at, "Coordinator"));
	await talksTo(at, "Otto");
	assert.doesNotMatch(document.querySelector("[data-door-sheet]")!.textContent!, /no longer there/);
});

it("neither sends nor loses a draft when the one it was written to is gone", async () => {
	const at = await doorPage();
	await newCoordinator(at.team, "Ann", [await newSession(at.team, "Chat one")]);
	const session = await newSession(at.team, "Chat two");
	const otto = await newCoordinator(at.team, "Otto", [session]);
	await opened(at, "Coordinator");
	await picks(at, "Otto");
	const field = () => document.querySelector("[data-door-sheet] [data-composer-field]");
	await at.user.click(await at.screen.findByLabelText("Message"));
	await at.user.type(await at.screen.findByLabelText("Message"), "Is the cart right?");
	await waitFor(() => assert.match(field()!.textContent!, /Is the cart right/));
	await at.things.remove({ workspace: at.team, thing: otto } as never);
	await asks(at);
	await picks(at, "Ann");
	assert.doesNotMatch(field()!.textContent!, /cart/);
	await newCoordinator(at.team, "Otto the second", [session]);
	await picks(at, "Otto the second");
	await waitFor(() => assert.match(field()!.textContent!, /Is the cart right/));
	assert.deepEqual(
		at.calls.log.filter(({ method }) => /^(send|submit|prompt)/.test(method)),
		[],
	);
});

it("shows the first coordinator with a chat before anyone was picked", async () => {
	const at = await doorPage();
	await newCoordinator(at.team, "Ann");
	await newCoordinator(at.team, "Otto", [await newSession(at.team, "Otto's")]);
	await opened(at, "Coordinator");
	await talksTo(at, "Otto");
	assert.deepEqual(saved(at), []);
});

it("asks whom to talk to, and takes no other coordinator, when the one picked can't be told", async () => {
	const at = await doorPage();
	await newCoordinator(at.team, "Ann", [await newSession(at.team, "Ann's")]);
	const session = await newSession(at.team, "Otto's");
	const otto = await newCoordinator(at.team, "Otto", [session]);
	await opened(at, "Coordinator");
	await picks(at, "Otto");
	await at.user.keyboard("{Escape}");
	await gone(at);
	await (await held(at, otto)).letGo({ session }, context);
	await at.loaded();
	await at.user.click(await button(at, "Coordinator"));
	await inSheet(at, /The conversation you picked is no longer there/);
	assert.equal(at.screen.queryByRole("region", { name: /^Conversation with/ }), null);
	assert.equal(saved(at).length, 1);
	await picks(at, "Ann");
});

it("shows the looks, what is broken in them, and mutes a project", async () => {
	const at = await doorPage();
	const otto = await newCoordinator(at.team, "Otto");
	const [shop, docs] = [await newProject(at.team, "Shop"), await newProject(at.team, "Docs")];
	const at1 = { project: shop.project, name: "Shop" };
	await looked(otto, at1, { project: docs.project, name: "Docs" }, "gh is not signed in");
	await opened(at, "Coordinator");
	await at.screen.findByText("1 look failed");
	await at.user.click(await button(at, "Looks at projects"));
	await at.screen.findByText("Off. An Admin turns looks on in the Bots settings.");
	await at.screen.findByText(`Woken 2 of at most ${FIRST_SETTINGS.looks.wakesPerDay} times in the last 24 hours.`);
	await at.screen.findByText("The last look failed: gh is not signed in");
	await at.user.click(await button(at, "Mute Shop"));
	await button(at, "Unmute Shop");
	await at.user.click(await button(at, "Unmute Docs"));
	await button(at, "Mute Docs");
	const muted = at.calls.log.filter(({ contract, method }) => contract === CoordinatorKind.name && method === "mute");
	assert.deepEqual(
		muted.map(({ args }) => args),
		[[{ project: shop.project, muted: true }], [{ project: docs.project, muted: false }]],
	);
});

it("keeps the rest for a person who may not follow the coordinator, and when the jobs that wait can't be read", async () => {
	const at = await doorPage();
	await asked(at, "Run A");
	at.calls.refuseHolds(JobsForMe, "The jobs can't be read.");
	unfollowed(at);
	await opened(at, "Coordinator: 1 waiting for you, and some of what waits couldn't be read");
	const needs = await part(at, "Needs you");
	needs.getByText("Which cart?");
	needs.getByText("The jobs can't be read.");
	await at.screen.findByText("Run A");
	await at.screen.findByRole("region", { name: "Conversation with Otto" });
});

it("says that the Inbox couldn't be read, never that nothing waits, until it is read again", async () => {
	const at = await doorPage();
	at.calls.refuse(AsksForMe, "open", new Error("no Inbox"));
	const shop = await newProject(at.team, "Shop");
	await opened(at, "Coordinator: what waits for you couldn't be read");
	const needs = await part(at, "Needs you");
	needs.getByText(/^The Inbox couldn't be read/);
	assert.equal(needs.queryByText("Nothing waits for you."), null);
	await ask(await newSession(shop.project, "Fix the cart"), "Which cart?");
	await needs.findByText("Which cart?");
	assert.equal(needs.queryByText(/^The Inbox couldn't be read/), null);
});

for (const viewport of [
	{ width: 1280, height: 900, phone: false },
	{ width: 390, height: 844, phone: true },
])
	it(`says so too when the Inbox itself is refused, and fits, at ${viewport.width}`, async () => {
		const at = await doorPage({ viewport });
		at.calls.refuseHolds(RequestInbox, "No Inbox here.");
		await opened(at, "Coordinator: what waits for you couldn't be read");
		(await part(at, "Needs you")).getByText(/^The Inbox couldn't be read/);
		const sheet = document.querySelector("[data-door-sheet]")!;
		assert.equal(innerWidth, viewport.width);
		assert.ok(sheet.scrollWidth <= sheet.clientWidth);
	});

it("says on the button that the Inbox couldn't be read, also while a job waits, and stays as wide at 390", async () => {
	const at = await doorPage({ viewport: { width: 390, height: 844, phone: true } });
	at.calls.refuse(AsksForMe, "open", new Error("no Inbox"));
	const asker = await newSession(at.team, "Otto's");
	const coordinator = await newCoordinator(at.team, "Otto");
	const shop = await newProject(at.team, "Shop");
	const job = { ...shop, coordinator, coordinatorName: "Otto", asker };
	await newJob(job, "Ship", { state: "failed", why: "run-failed" });
	at.render(null);
	const unread = await button(at, "Coordinator: 1 waiting for you, and some of what waits couldn't be read");
	assert.equal(document.querySelector("[data-door-badge]")!.textContent, "1?");
	const wide = unread.getBoundingClientRect().width;
	await ask(await newSession(shop.project, "Fix the cart"), "Which cart?");
	const read = await button(at, "Coordinator: 2 waiting for you");
	assert.equal(read.getBoundingClientRect().width, wide);
});

it("keeps what needs the reader and the conversation when today's jobs can't be read", async () => {
	const at = await doorPage();
	await asked(at, "Run A");
	at.calls.refuseHolds(Today, "Today can't be read.");
	await opened(at, "Coordinator: 1 waiting for you");
	await at.screen.findByRole("region", { name: "Conversation with Otto" });
	(await part(at, "Needs you")).getByText("Which cart?");
	await at.user.click(await button(at, "Done today"));
	for (const name of ["Running", "Done today"]) await (await part(at, name)).findByText("Today can't be read.");
	await button(at, "Looks at projects");
});

/** Where a list of the sheet stands, where it shows. */
const topOf = (name: string) => {
	const list = document.querySelector<HTMLElement>(`[data-door-sheet] section[aria-label="${name}"]`);
	return list?.offsetParent == null ? undefined : list.offsetTop;
};
for (const viewport of [
	{ width: 1280, height: 900, phone: false },
	{ width: 390, height: 844, phone: true },
]) {
	for (const [what, Late, as, isStopped] of [
		["whether an owner may stop all work", StopAll, "owner"],
		["that an editor may not stop all work", StopAll, "editor"],
		["that all work is stopped", StopAll, "owner", true],
		["what runs", Today, "owner"],
		["whom to talk to", Talks, "owner"],
	] as const)
		it(`moves no list once it knows ${what}, at ${viewport.width}`, async () => {
			const at = await doorPage({ as, viewport });
			await asked(at, "Speed up the cart");
			// The rest is there first.
			const today = Late === Today ? undefined : await at.host.get(Today, {}, context);
			const talks = Late === Talks ? undefined : await at.host.get(Talks, {}, context);
			const stop = Late === StopAll ? undefined : await at.host.get(StopAll, {}, context);
			await waitFor(() => assert.ok(today?.running.value.length !== 0 && talks?.talks.value.length !== 0));
			if (isStopped) {
				const all = await at.host.get(StopAll, {}, context);
				await all.stop(context);
				all.release();
			}
			const tops = () => ["Done today", "Reminder"].map(topOf);
			at.render(null);
			const door = await button(at, "Coordinator: 1 waiting for you");
			await at.loaded();
			at.frames.gate(Late.name);
			await at.user.click(door);
			await at.screen.findByRole("dialog", { name: "Coordinator" });
			await new Promise((resolve) => setTimeout(resolve, 300));
			assert.ok(at.frames.held().length > 0);
			await unfold(at);
			const early = tops();
			at.frames.release();
			if (viewport.phone) await at.screen.findByRole("button", { name: LISTS });
			await unfold(at);
			await waitFor(() => assert.ok(tops().every((top) => top !== undefined)));
			await talksTo(at, "Otto");
			await at.loaded();
			const late = tops();
			for (const [i, top] of early.entries())
				assert.ok(top === undefined || top === late[i], `${early} then ${late}`);
			const first = document.querySelector("[data-door-sheet]")!.firstElementChild!.firstElementChild!;
			// On a phone the line comes first, so that what waits stands out.
			const isFirst = isStopped && !viewport.phone ? "Stop all work" : "Needs you";
			assert.equal(first.getAttribute("aria-label"), isFirst, "no gap stays");
			assert.equal(at.screen.queryByRole("button", { name: "Go on" }) !== null, isStopped === true);
			for (const one of [today, talks, stop]) one?.release();
		});

	for (const [what, Never] of [
		["whether all work may be stopped", StopAll],
		["whom to talk to", Talks],
	] as const)
		it(`shows every list after a while, also when it never knows ${what}, at ${viewport.width}`, async () => {
			const at = await doorPage({ as: "owner", viewport });
			await asked(at, "Speed up the cart");
			const today = await at.host.get(Today, {}, context);
			const other = await at.host.get(Never === StopAll ? Talks : StopAll, {}, context);
			await waitFor(() => assert.equal(today.running.value.length, 1));
			at.render(null);
			const door = await button(at, "Coordinator: 1 waiting for you");
			await at.loaded();
			at.frames.gate(Never.name);
			await at.user.click(door);
			await at.screen.findByRole("dialog", { name: "Coordinator" });
			await new Promise((resolve) => setTimeout(resolve, 300));
			assert.equal(topOf("Reminder"), undefined, "not at once");
			if (viewport.phone) await at.screen.findByRole("button", { name: LISTS }, { timeout: 5000 });
			await unfold(at);
			const lists = ["Running", "Done today", "Reminder"];
			await waitFor(
				() =>
					assert.deepEqual(
						lists.filter((name) => topOf(name) === undefined),
						[],
					),
				{ timeout: 5000 },
			);
			assert.ok(at.frames.held().length > 0);
			(await part(at, "Running")).getByText("Speed up the cart");
			at.frames.release();
			await at.loaded();
			for (const one of [today, other]) one.release();
		});
}

it("stops all work after one confirmation, says what ends and what goes on, and goes on again", async () => {
	const at = await doorPage({ as: "owner" });
	await asked(at, "Speed up the cart");
	await opened(at, "Coordinator: 1 waiting for you");
	assert.ok(at.screen.queryByRole("region", { name: "Stop all work" }) === null);
	await at.user.click(await (await part(at, "Needs you")).findByRole("button", { name: "Stop all work" }));
	const confirm = within(await at.screen.findByRole("dialog", { name: "Stop all work?" }));
	assert.equal(await stopNowIs(), false, "not before it is confirmed");
	const apart =
		/Sessions without a job or a coordinator go on, a bot made later isn't paused, and a job that waits for/;
	confirm.getByText(apart);
	await at.user.click(confirm.getByRole("button", { name: "Stop all work" }));
	const own = await part(at, "Stop all work");
	await own.findByText(/^Stop all work was pressed/);
	await own.findByText(apart);
	await own.findByText("Paused by this: 2. Pauses set before are kept.");
	await own.findByText(/left running in the background/);
	await at.user.click(await own.findByRole("button", { name: "Go on" }));
	await waitFor(() => assert.ok(at.screen.queryByRole("button", { name: "Go on" }) === null));
	assert.equal(await isLifted(), true);
	await (await part(at, "Needs you")).findByRole("button", { name: "Stop all work" });
});

it("has what runs and Stop all work above a long list of what needs the reader", async () => {
	const at = await doorPage({ as: "owner" });
	await asked(at, "Speed up the cart");
	const session = await newSession(at.team, "Many");
	for (const n of [1, 2, 3, 4, 5]) await ask(session, `Question ${n}?`);
	await opened(at, "Coordinator: 6 waiting for you");
	const needs = await part(at, "Needs you");
	const stop = await needs.findByRole("button", { name: "Stop all work" });
	const first = await needs.findByRole("button", { name: "Question 5?" });
	assert.ok(stop.getBoundingClientRect().bottom <= first.getBoundingClientRect().top);
	await at.user.click(needs.getByRole("button", { name: "1 running" }));
	assert.equal(document.activeElement?.getAttribute("aria-label"), "Running");
	assert.equal(at.screen.getAllByRole("button", { name: "Stop all work" }).length, 1);
});

for (const [language, name] of [
	["en", "Stop all work"],
	["vi", "Dừng mọi việc"],
] as const)
	it(`has Stop all work on the line that says that nothing waits, on a wide page, in ${language}`, async () => {
		const at = await doorPage({
			...{ as: "owner", language, viewport: { width: 1280, height: 900, phone: false } },
			...(language === "vi" ? { expectErrors: "most texts here have no Vietnamese" } : {}),
		});
		await newCoordinator(at.team, "Otto", [await newSession(at.team, "Otto's")]);
		await opened(at, "Coordinator");
		const needs = await part(at, "Needs you");
		const stop = (await needs.findByRole("button", { name })).getBoundingClientRect();
		const says = needs.getByText("Nothing waits for you.").getBoundingClientRect();
		assert.ok(stop.top < says.bottom, `the button starts at ${stop.top}, the line ends at ${says.bottom}`);
	});

/** A mouse's click at a fixed point, whatever lies there by then: `detail` 2 is the second of a double click. */
const clickAt = (target: Element, detail: number) => {
	const at = { bubbles: true, cancelable: true, button: 0, clientX: 200, clientY: 200 };
	target.dispatchEvent(new PointerEvent("pointerdown", { ...at, isPrimary: true, pointerType: "mouse" }));
	target.dispatchEvent(new PointerEvent("click", { ...at, detail, pointerType: "mouse" }));
};

it("lets the second click of a double click press nothing that came under the pointer", async () => {
	const at = await doorPage({ as: "owner" });
	await asked(at, "Speed up the cart");
	await opened(at, "Coordinator: 1 waiting for you");
	const needs = await part(at, "Needs you");
	const running = await part(at, "Running");
	const stops = () => at.calls.log.filter(({ method }) => method === "stopJob").length;
	const stop = await running.findByRole("button", { name: "Stop" });
	// The list scrolls to where the pointer is.
	clickAt(needs.getByRole("button", { name: "1 running" }), 1);
	clickAt(stop, 2);
	await at.loaded();
	assert.equal(stops(), 0, "after 1 running");
	// The page a title leads to is not of Bots.
	let pressed = 0;
	const decline = document.createElement("button");
	decline.addEventListener("click", () => pressed++);
	document.body.append(decline);
	try {
		const title = running.getByRole("link", { name: "Speed up the cart" });
		title.addEventListener("click", (event) => event.preventDefault());
		clickAt(title, 1);
		clickAt(decline, 2);
		assert.equal(pressed, 0, "after a title");
		clickAt(decline, 1);
		assert.equal(pressed, 0, "nor where the system doesn't count the clicks");
		decline.click();
		assert.equal(pressed, 1, "a key's press does, at once");
		await new Promise((done) => setTimeout(done, 700));
		clickAt(decline, 1);
		assert.equal(pressed, 2, "and a click of its own");
		clickAt(decline, 2);
		assert.equal(pressed, 3, "and a double click on one button");
	} finally {
		decline.remove();
	}
	await new Promise((done) => setTimeout(done, 700));
	clickAt(stop, 1);
	await waitFor(() => assert.equal(stops(), 1));
});

it("drops a stray click of a real mouse, and no click that a label passes on", async () => {
	const at = await doorPage();
	const Part = ofBots(() => (
		<div style={{ position: "fixed", insetBlockStart: 200, insetInlineStart: 200 }}>
			<label>
				<input type="checkbox" /> Tick
			</label>
			<div data-place="" />
		</div>
	));
	at.render(<Part />);
	await button(at, "Coordinator");
	const box = await at.screen.findByRole<HTMLInputElement>("checkbox");
	await at.user.click(at.screen.getByText("Tick"));
	assert.equal(box.checked, true);
	const place = document.querySelector("[data-place]")!;
	const pressed: string[] = [];
	const put = (name: string, then: () => void) => {
		const one = document.createElement(name === "" ? "p" : "button");
		one.style.cssText = "display: block; inline-size: 100px; block-size: 40px; margin: 0";
		one.addEventListener("click", () => {
			pressed.push(name);
			then();
		});
		place.replaceChildren(one);
		return one;
	};
	// The first click brings an empty place, the second one Decline.
	const first = put("Open", () => put("", () => put("Decline", () => {})));
	await at.user.mouse.move(first);
	for (let n = 0; n < 3; n++) {
		await at.user.mouse.down();
		await at.user.mouse.up();
	}
	assert.deepEqual(pressed, ["Open", ""]);
	await new Promise((done) => setTimeout(done, 700));
	await at.user.mouse.down();
	await at.user.mouse.up();
	assert.deepEqual(pressed, ["Open", "", "Decline"]);
});

it("has no Stop all work for a person who doesn't own this Pi", async () => {
	const at = await doorPage();
	await newCoordinator(at.team, "Otto");
	await opened(at, "Coordinator");
	await at.screen.findByRole("region", { name: "Running" });
	const sheet = document.querySelector("[data-door-sheet]")!;
	assert.ok(sheet.querySelector("[data-stop-all], [role=alert]") === null);
	assert.doesNotMatch(sheet.textContent!, /Stop all work|owner/);
});

const PHONE = { width: 380, height: 844, phone: true };
const lists = (at: ComponentPage, name: string | RegExp = LISTS) => at.screen.findByRole("button", { name });
const saws = (at: ComponentPage) =>
	at.calls.log
		.filter(({ method }) => method === "saw")
		.flatMap(({ args }) => (args[0] as { keys: string[] }).keys)
		.join();
const at380 = (language = "en") =>
	doorPage({
		...{ as: "owner", viewport: PHONE, language },
		...(language === "vi" ? { expectErrors: "most texts here have no Vietnamese" } : {}),
	});

it("folds the lists into one line on a phone, and has seen nothing until they are unfolded", async () => {
	const at = await at380();
	await asked(at, "Speed up the cart");
	await opened(at, "Coordinator: 1 waiting for you", false);
	const line = await lists(at, "1 needs you, 1 running");
	assert.equal(line.getAttribute("aria-expanded"), "false");
	for (const name of ["Running", "Done today"]) assert.equal(at.screen.queryByRole("region", { name }), null, name);
	for (const name of ["Which cart?", "Looks at projects", "What it knows about you"])
		assert.equal(at.screen.queryByRole("button", { name }), null, name);
	const badge = getComputedStyle(line.querySelector("[data-needs]")!).backgroundColor;
	assert.notEqual(badge, "rgba(0, 0, 0, 0)", "what waits stands out");
	const sheet = document.querySelector("[data-door-sheet]")!;
	const talk = (await at.screen.findByRole("region", { name: "Conversation with Otto" })).getBoundingClientRect();
	assert.ok(talk.height >= sheet.clientHeight * 0.75, `${talk.height} of ${sheet.clientHeight}`);
	assert.ok(sheet.scrollWidth <= sheet.clientWidth);
	assert.equal(saws(at), "", "nothing was seen");
	await at.user.click(line);
	assert.equal(line.getAttribute("aria-expanded"), "true");
	await button(at, "Which cart?");
	await (await part(at, "Running")).findByText("Speed up the cart");
	await waitFor(() => assert.match(saws(at), /request:/));
	// News neither folds the lists nor takes the line's place.
	const session = await newSession(at.team, "Other");
	await ask(session, "Which price?");
	await button(at, "Which price?");
	assert.ok((await lists(at, "2 need you, 1 running")) === line);
	assert.equal(line.getAttribute("aria-expanded"), "true");
	await at.user.click(line);
	assert.equal(at.screen.queryByRole("button", { name: "Which price?" }), null);
});

it("turns the lists of a phone by keyboard, and says so when nothing waits", async () => {
	const at = await at380();
	await newCoordinator(at.team, "Otto", [await newSession(at.team, "Otto's")]);
	await opened(at, "Coordinator", false);
	const line = await lists(at, "Nothing needs you");
	line.focus();
	await at.user.keyboard("{Enter}");
	assert.equal(line.getAttribute("aria-expanded"), "true");
	await at.screen.findByRole("region", { name: "Running" });
	assert.ok(document.activeElement === line);
	await at.user.keyboard("[Space]");
	assert.equal(line.getAttribute("aria-expanded"), "false");
});

it("never says on the phone's line that nothing waits when the Inbox couldn't be read", async () => {
	const at = await doorPage({ viewport: PHONE });
	at.calls.refuseHolds(RequestInbox, "No Inbox here.");
	await opened(at, "Coordinator: what waits for you couldn't be read", false);
	await lists(at, "? need you");
	(await part(at, "Needs you")).getByText(/^The Inbox couldn't be read/);
});

for (const [language, stop, title] of [
	["en", "Stop all work", "Stop all work?"],
	["vi", "Dừng mọi việc", "Dừng mọi việc?"],
] as const)
	for (const ms of [50, 100, 200])
		it(`takes a press held ${ms} ms on the phone's line and on Stop all work while a question comes, in ${language}`, async () => {
			const at = await at380(language);
			await asked(at, "Speed up the cart");
			await opened(at, "Coordinator: 1 waiting for you", false);
			const line = await lists(at);
			const stops = await button(at, stop);
			const session = await newSession(at.team, "Many");
			let count = 1;
			const box = (one: Element) => {
				const { x, y, width, height } = one.getBoundingClientRect();
				return [x, y, width, height];
			};
			const hold = async (one: HTMLElement) => {
				const rest = [line, stops].map(box);
				await at.user.mouse.move(one);
				await at.user.mouse.down();
				await ask(session, `Question ${++count}?`);
				await waitFor(() => assert.match(line.textContent!, new RegExp(`^${count} `)));
				await new Promise((done) => setTimeout(done, ms));
				await at.user.mouse.up();
				await new Promise((done) => setTimeout(done, 700));
				assert.deepEqual([line, stops].map(box), rest, "both stay where they were");
			};
			for (const { height } of [line, stops].map((one) => one.getBoundingClientRect())) assert.ok(height >= 43.5);
			assert.ok(line.scrollWidth <= line.clientWidth, "no word is cut off");
			await hold(line);
			assert.equal(line.getAttribute("aria-expanded"), "true");
			await hold(line);
			assert.equal(line.getAttribute("aria-expanded"), "false");
			await hold(stops);
			await at.screen.findByRole("dialog", { name: title });
			assert.equal(await stopNowIs(), false, "not before it is confirmed");
		});

it("presses nothing else by a double click on the phone's line", async () => {
	const at = await at380();
	await asked(at, "Speed up the cart");
	await opened(at, "Coordinator: 1 waiting for you", false);
	const line = await lists(at);
	await at.user.dblClick(line);
	await at.loaded();
	assert.equal(line.getAttribute("aria-expanded"), "false", "opened and folded again");
	assert.equal(document.querySelectorAll("[role=dialog]").length, 1);
	assert.deepEqual(
		at.calls.log.map(({ method }) => method).filter((one) => ["stop", "stopJob", "answer", "decline"].includes(one)),
		[],
	);
});

it("has no line for the lists on a wide page", async () => {
	const at = await doorPage({ as: "owner", viewport: { width: 1280, height: 900, phone: false } });
	await asked(at, "Speed up the cart");
	await opened(at, "Coordinator: 1 waiting for you", false);
	assert.equal(at.screen.queryByRole("button", { name: LISTS }), null);
	await button(at, "1 running");
	await button(at, "Which cart?");
	(await part(at, "Running")).getByText("Speed up the cart");
});

/** Whether all words and the arrow stand inside the line, and the line beside Stop all work inside the sheet. */
const fitsLine = (line: HTMLElement, stops: HTMLElement) => {
	const box = line.getBoundingClientRect();
	const words = document.createRange();
	words.selectNodeContents(line);
	const all = [...words.getClientRects(), line.querySelector("svg")!.getBoundingClientRect()];
	const sheet = document.querySelector("[data-door-sheet]")!;
	return (
		all.every(
			({ left, right, top, bottom }) =>
				left >= box.left && right <= box.right + 0.5 && top >= box.top - 0.5 && bottom <= box.bottom + 0.5,
		) &&
		box.right <= stops.getBoundingClientRect().left &&
		sheet.scrollWidth <= sheet.clientWidth
	);
};
for (const language of ["en", "vi"])
	it(`shows every word and the arrow of the phone's line from 320 px on, in one place, in ${language}`, async () => {
		const at = await at380(language);
		const asker = await newSession(at.team, "Otto's");
		const shop = await newProject(at.team, "Shop");
		// One has 6 open jobs at most.
		const all = [await newCoordinator(at.team, "Otto"), await newCoordinator(at.team, "Pia")];
		const runs = (n: number) =>
			newJob({ ...shop, coordinator: all[n % 2]!, coordinatorName: "Otto", asker }, `Run ${n}`, {
				state: "running",
			});
		await opened(at, "Coordinator", false);
		const line = await lists(at);
		const stops = await button(at, language === "vi" ? "Dừng mọi việc" : "Stop all work");
		const cut: string[] = [];
		const places = new Map<number, Set<string>>();
		const look = async (words: RegExp) => {
			await waitFor(() => assert.match(line.textContent!, words));
			for (const width of [320, 360, 380, 390]) {
				await at.setViewport({ ...PHONE, width });
				await waitFor(() => assert.equal(innerWidth, width));
				if (!fitsLine(line, stops)) cut.push(`${width}: ${line.textContent}`);
				const place = [line, stops].map((one) => JSON.stringify(one.getBoundingClientRect())).join();
				places.set(width, (places.get(width) ?? new Set()).add(place));
			}
		};
		await look(/^\D+$/);
		await runs(1);
		await look(/, 1 /);
		const session = await newSession(at.team, "Many");
		let [asked, ran] = [0, 1];
		for (const [needs, running] of [
			[1, 1],
			[8, 6],
			[12, 12],
		] as const) {
			while (asked < needs) await ask(session, `Question ${++asked}?`);
			while (ran < running) await runs(++ran);
			await look(new RegExp(`^${needs} .*, ${running} `));
		}
		assert.deepEqual(cut, []);
		for (const [width, its] of places) assert.deepEqual([...its].slice(1), [], `it moved at ${width}`);
	});

it("says on the phone's line that the running jobs couldn't be read, and why", async () => {
	const at = await at380();
	await asked(at, "Speed up the cart");
	at.calls.refuseHolds(Today, "Today can't be read.");
	await opened(at, "Coordinator: 1 waiting for you", false);
	await lists(at, "1 needs you, ? running");
	const why = () =>
		at.screen.getAllByText("Today can't be read.").filter((one: HTMLElement) => one.checkVisibility()).length;
	assert.equal(why(), 1);
	assert.equal(saws(at), "", "nothing was seen");
	await unfold(at);
	await (await part(at, "Running")).findByText("Today can't be read.");
	assert.equal(why(), 1, "once, also unfolded");
});

it("keeps the phone's line in view, with Go on, while all work is stopped", async () => {
	const at = await at380();
	await asked(at, "Speed up the cart");
	const all = await at.host.get(StopAll, {}, context);
	await all.stop(context);
	all.release();
	await opened(at, "Coordinator: 1 waiting for you", false);
	const line = await lists(at);
	const goOn = await button(at, "Go on");
	const inView = () => {
		const { top, bottom } = line.closest("[data-waited], [data-door-sheet] > *")!.getBoundingClientRect();
		return [line, goOn].map((one) => {
			const box = one.getBoundingClientRect();
			return box.height > 0 && box.top >= top && box.bottom <= bottom;
		});
	};
	assert.deepEqual(inView(), [true, true]);
	await unfold(at);
	await button(at, "Which cart?");
	assert.deepEqual(inView(), [true, true], "unfolded too");
});

it("keeps the lists unfolded when the phone is turned and back, until the sheet is closed", async () => {
	const at = await at380();
	await asked(at, "Speed up the cart");
	await opened(at, "Coordinator: 1 waiting for you");
	await button(at, "Which cart?");
	await at.setViewport({ width: 844, height: 380, phone: true });
	await waitFor(() => assert.equal(at.screen.queryByRole("button", { name: LISTS }), null));
	await at.setViewport(PHONE);
	assert.equal((await lists(at)).getAttribute("aria-expanded"), "true");
	await at.user.click(await button(at, "Close"));
	await gone(at);
	await opened(at, "Coordinator: 1 waiting for you", false);
	assert.equal((await lists(at)).getAttribute("aria-expanded"), "false");
});

for (const Unread of [AsksForMe, JobsForMe])
	it(`doesn't say on the phone's line that nothing waits before ${Unread.name} is read`, async () => {
		const at = await at380();
		await asked(at, "Speed up the cart");
		at.frames.gate(Unread.name);
		at.render(null);
		await button(at, /^Coordinator/);
		await at.user.keyboard(KEY);
		await at.screen.findByRole("dialog", { name: "Coordinator" });
		const line = await waitFor(() => {
			const one = document.querySelector<HTMLElement>("[data-door-sheet] h3 > button");
			assert.ok(one?.checkVisibility({ visibilityProperty: true }));
			return one;
		});
		await new Promise((done) => setTimeout(done, 300));
		assert.ok(at.frames.held().length > 0);
		assert.doesNotMatch(line!.textContent!, /Nothing/);
		at.frames.release();
		await lists(at, "1 needs you, 1 running");
	});

it("keeps the room of Stop all work beside the phone's line while all work is stopped", async () => {
	const at = await at380();
	await asked(at, "Speed up the cart");
	await at.setViewport({ ...PHONE, width: 320 });
	await opened(at, "Coordinator: 1 waiting for you", false);
	const line = await lists(at);
	const box = () => JSON.stringify(line.getBoundingClientRect());
	const before = box();
	const all = await at.host.get(StopAll, {}, context);
	await all.stop(context);
	await button(at, "Go on");
	assert.equal(at.screen.queryByRole("button", { name: "Stop all work" }), null);
	assert.equal(box(), before);
	await all.goOn(context);
	await button(at, "Stop all work");
	assert.equal(box(), before);
	all.release();
});

for (const gap of [80, 450])
	it(`starts no chat by a second press ${gap} ms after Go on, where Start a chat moves under it`, async () => {
		const at = await at380();
		await asked(at, "Speed up the cart");
		await at.setViewport({ width: 320, height: 568, phone: true });
		const all = await at.host.get(StopAll, {}, context);
		await all.stop(context);
		all.release();
		await opened(at, "Coordinator: 1 waiting for you", false);
		const { x, y, width, height } = (await button(at, "Go on")).getBoundingClientRect();
		const place = { x: x + width / 2, y: y + height / 2 };
		await at.user.mouse.move(place);
		await at.user.mouse.down();
		await at.user.mouse.up();
		await new Promise((done) => setTimeout(done, gap));
		const under = document.elementFromPoint(place.x, place.y)?.closest("button");
		assert.equal(under?.textContent, "Start a chat");
		await at.user.mouse.down();
		await at.user.mouse.up();
		await new Promise((done) => setTimeout(done, 1500));
		assert.equal(await isLifted(), true);
		const talks = await at.host.get(Talks, {}, context);
		await waitFor(() => assert.equal(talks.talks.value.length, 1));
		assert.equal(talks.talks.value[0]!.session, null, "no chat was made");
		talks.release();
	});
