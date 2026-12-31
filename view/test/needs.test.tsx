// The order of the jobs under "Needs you", and that a press there never lands on another job than the reader meant, on a page
// of a real browser with a real server.
import assert from "node:assert/strict";
import { it } from "node:test";
import { type ComponentPage, componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { waitFor, within } from "@testing-library/dom";
import { BotKind } from "../../contract.ts";
import { JobChanges } from "../../jobs/contract.ts";
import type { Step } from "../../jobs/store.ts";
import {
	ask,
	moveSession,
	newCoordinator,
	newJob,
	newProject,
	newSession,
	newWorktree,
	stepJob,
} from "../../test/world.node.ts";
import { NeedsYou } from "../needs.tsx";
import { ofBots, StrayClicks } from "../stray.tsx";
import { WaitingSessions } from "../waiting.tsx";

const MINUTE = 60_000;
/** Longer than a list keeps still after a press. */
const APART = 3_300;
/** Longer than a press is dropped after its rows moved. */
const NOTICED = 450;
const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));
const reported = (outcome: "done" | "blocked"): Step => ({
	state: "reported",
	report: { outcome, summary: "See there.", evidence: "" },
});
const DONE = reported("done");
const FAILED: Step = { state: "failed", why: "run-failed" };
const ACCEPTED: Step = { state: "closed", closed: { outcome: "accepted", by: { kind: "plugin" }, note: "" } };
const Needs = ofBots(() => (
	<WaitingSessions>
		<StrayClicks />
		<NeedsYou />
	</WaitingSessions>
));

async function world(...jobs: [title: string, to: Step, agoMinutes: number][]) {
	// High enough for all rows: who works through a list doesn't scroll between two presses here.
	const at = await componentPage({ as: "owner", viewport: { width: 1280, height: 1400, phone: false } });
	const asker = await newSession(at.team, "Otto's");
	const coordinator = await newCoordinator(at.team, "Otto", [asker]);
	const shop = await newProject(at.team, "Shop");
	const ids: Record<string, string> = {};
	for (const [title, to, ago] of jobs)
		ids[title] = await newJob({ ...shop, asker, coordinator, coordinatorName: "Otto" }, title, to, ago * MINUTE);
	at.render(<Needs />);
	await at.screen.findByRole("region", { name: "Needs you" });
	await at.loaded();
	// The buttons that came last moved the others.
	await wait(NOTICED);
	return { at, ids, shop };
}
const rows = () => [...document.querySelectorAll<HTMLElement>("[data-bot-job]")];
const titles = () => rows().map((row) => row.querySelector("a")!.textContent!);
const shows = (...all: string[]) => waitFor(() => assert.deepEqual(titles(), all));
const rowOf = (title: string) => rows()[titles().indexOf(title)]!;
const details = (title: string) => rowOf(title).querySelector<HTMLElement>("button[aria-expanded]")!;
const opened = () => titles().filter((title) => details(title).ariaExpanded === "true");
const middle = (of: Element) => {
	const { x, y, width, height } = of.getBoundingClientRect();
	return { x: x + width / 2, y: y + height / 2 };
};
async function press({ user }: ComponentPage) {
	await user.mouse.down();
	await user.mouse.up();
}

it("lists the jobs that are stuck before those only ready to accept, each kind the oldest first", async () => {
	const { at } = await world(
		["Done 1", DONE, 1],
		["Done 9", DONE, 9],
		["Failed 2", FAILED, 2],
		["Waits 4", { state: "waiting" }, 4],
		["Stopped 6", { state: "stopped", why: "no-report" }, 6],
		["Blocked 3", reported("blocked"), 3],
	);
	await shows("Stopped 6", "Waits 4", "Blocked 3", "Failed 2", "Done 9");
	await wait(NOTICED);
	await at.user.click(await at.screen.findByRole("button", { name: "1 more" }));
	await shows("Stopped 6", "Waits 4", "Blocked 3", "Failed 2", "Done 9", "Done 1");
});

it("keeps the order while a button there is held and shortly after, and shows meanwhile what became of a job", async () => {
	const { at, ids } = await world(["A", DONE, 9], ["B", DONE, 8], ["C", DONE, 7]);
	await shows("A", "B", "C");
	await at.user.mouse.move(details("B"));
	await at.user.mouse.down();
	await stepJob(ids.C!, FAILED);
	await waitFor(() => assert.match(rowOf("C").textContent!, /Failed/));
	assert.deepEqual(titles(), ["A", "B", "C"]);
	await at.user.mouse.up();
	assert.deepEqual([titles(), opened()], [["A", "B", "C"], ["B"]]);
	await shows("C", "A", "B");
	assert.deepEqual(opened(), ["B"]);
});

it("takes no press on a job that has just come to where another one stood", async () => {
	const { at, ids } = await world(["A", DONE, 9], ["B", DONE, 8], ["C", DONE, 7]);
	await shows("A", "B", "C");
	const place = middle(details("A"));
	await at.user.mouse.move(place);
	await stepJob(ids.C!, FAILED);
	await shows("C", "A", "B");
	await at.user.mouse.move(middle(details("C")));
	await press(at);
	assert.deepEqual(opened(), []);
	await wait(NOTICED);
	await press(at);
	assert.deepEqual(opened(), ["C"]);
});

it("dims the buttons that take no press yet, and changes no size by it", async () => {
	const { ids } = await world(["A", DONE, 9], ["B", DONE, 8], ["C", DONE, 7], ["D", DONE, 6]);
	await shows("A", "B", "C", "D");
	const looks = (title: string) => {
		const { width, height } = details(title).getBoundingClientRect();
		return [Number(getComputedStyle(details(title)).opacity) < 1, width, height];
	};
	const [, ...size] = looks("A");
	await stepJob(ids.C!, ACCEPTED);
	await shows("A", "B", "D");
	assert.deepEqual(
		[looks("A"), looks("D")],
		[
			[false, ...size],
			[true, ...size],
		],
	);
	await wait(NOTICED);
	assert.deepEqual(looks("D"), [false, ...size]);
});

it("keeps a row it has shown, with what is open there, when more come before it", async () => {
	const { at, ids } = await world(
		["A", DONE, 9],
		["B", DONE, 8],
		["C", DONE, 7],
		["D", DONE, 6],
		["E", DONE, 5],
		["F", { state: "running" }, 1],
	);
	await shows("A", "B", "C", "D", "E");
	await wait(APART);
	await at.user.click(details("E"));
	await wait(NOTICED);
	await at.user.click(within(rowOf("E")).getByRole("button", { name: "Drop" }));
	await at.screen.findByRole("dialog");
	await wait(APART);
	await stepJob(ids.F!, FAILED);
	await shows("F", "A", "B", "C", "D", "E");
	const sheet = within(at.screen.getByRole("dialog"));
	await at.user.click(sheet.getByRole("button", { name: "Cancel" }));
	await waitFor(() => assert.equal(at.screen.queryByRole("dialog"), null));
	assert.deepEqual(opened(), ["E"]);
	details("E").focus();
	await stepJob(ids.D!, FAILED);
	await shows("F", "D", "A", "B", "C", "E");
	assert.equal(document.activeElement, details("E"));
});

it("takes no press that ends on another button of the same job", async () => {
	const { at, ids } = await world(["A", { state: "stopped", why: "no-report" }, 9], ["B", DONE, 8]);
	await shows("A", "B");
	const button = (name: string) => within(rowOf("A")).getByRole("button", { name });
	await at.user.mouse.move(button("Drop"));
	await at.user.mouse.down();
	await stepJob(ids.A!, DONE);
	await waitFor(() => assert.match(rowOf("A").textContent!, /Reported done/));
	// A finger's click goes to what lies there as it is let go.
	button("Accept").dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, detail: 1 }));
	await wait(100);
	assert.equal(at.calls.log.filter(({ method }) => method === "closeJob").length, 0);
	await at.user.mouse.up();
});

for (const [how, lose] of [
	["the page is hidden", () => document.dispatchEvent(new Event("visibilitychange"))],
	["the window loses the focus", () => window.dispatchEvent(new Event("blur"))],
	["the pointer is cancelled", () => window.dispatchEvent(new PointerEvent("pointercancel"))],
] as const)
	it(`lets the order go when ${how} and no release comes`, async () => {
		const { at, ids } = await world(["A", DONE, 9], ["B", DONE, 8], ["C", DONE, 7]);
		await shows("A", "B", "C");
		await at.user.mouse.move(details("B"));
		await at.user.mouse.down();
		await stepJob(ids.C!, FAILED);
		await waitFor(() => assert.match(rowOf("C").textContent!, /Failed/));
		assert.deepEqual(titles(), ["A", "B", "C"]);
		lose();
		await shows("C", "A", "B");
		await at.user.mouse.up();
	});

it("takes none either where a job left or a question came, but at once one on a job that stayed in its place", async () => {
	const { at, ids, shop } = await world(["A", DONE, 9], ["B", DONE, 8], ["C", DONE, 7], ["D", DONE, 6]);
	await shows("A", "B", "C", "D");
	await at.user.mouse.move(details("B"));
	await stepJob(ids.B!, ACCEPTED);
	await shows("A", "C", "D");
	await press(at);
	assert.deepEqual(opened(), []);
	await at.user.mouse.move(details("A"));
	await press(at);
	assert.deepEqual(opened(), ["A"]);
	await wait(APART);
	await at.user.mouse.move(details("C"));
	await ask(await newSession(shop.project, "Cart"), "Which cart?");
	await at.screen.findByRole("button", { name: "Which cart?" });
	await press(at);
	assert.deepEqual([opened(), at.screen.queryByRole("dialog")], [["A"], null]);
});

it("takes no press whose job left while it was held, and leaves keys alone", async () => {
	const { at, ids } = await world(["A", DONE, 9], ["B", DONE, 8], ["C", DONE, 7]);
	await shows("A", "B", "C");
	await at.user.mouse.move(details("A"));
	await at.user.mouse.down();
	await stepJob(ids.A!, ACCEPTED);
	await shows("B", "C");
	await at.user.mouse.up();
	assert.deepEqual(opened(), []);
	details("B").focus();
	await at.user.keyboard("{Enter}");
	assert.deepEqual(opened(), ["B"]);
});

const closes = (at: ComponentPage) => at.calls.log.filter(({ method }) => method === "closeJob").length;

for (const what of ["a line that comes late in a row", "something above the list"] as const)
	it(`takes no press on another job just after ${what} moved the rows`, async () => {
		const { at, ids, shop } = await world(["A", DONE, 9], ["B", DONE, 8], ["X", { state: "running" }, 1]);
		const session = await newSession(shop.project, "Work");
		await moveSession(session, await newWorktree(at.team, "Shop"));
		await stepJob(ids.X!, { state: "running", session });
		await wait(500);
		const read = at.calls.hold(JobChanges, "read");
		await stepJob(ids.X!, FAILED);
		await shows("X", "A", "B");
		await wait(NOTICED);
		const jobAt = ({ x, y }: { x: number; y: number }) =>
			document.elementFromPoint(x, y)?.closest("a, button")?.closest<HTMLElement>("[data-bot-job]")?.dataset.botJob;
		const first = rowOf("A").getBoundingClientRect().y;
		const points = rows()
			.flatMap((row) => [...row.querySelectorAll("a, button")])
			.flatMap((one) => {
				const { left, right, top, bottom } = one.getBoundingClientRect();
				return [top + 2, (top + bottom) / 2, bottom - 2].map((y) => ({ x: (left + right) / 2, y }));
			});
		const was = points.map(jobAt);
		// Links too: what a press reaches comes up to here.
		const reached: string[] = [];
		const note = (event: MouseEvent) => {
			reached.push((event.target as Element).textContent!);
			event.preventDefault();
		};
		document.addEventListener("click", note);
		if (what === "something above the list") {
			const by = details("B").getBoundingClientRect().y - details("A").getBoundingClientRect().y;
			at.screen.getByRole("heading", { name: "Needs you" }).style.paddingBlockEnd = `${by}px`;
		} else read.release();
		await waitFor(() => assert.notEqual(rowOf("A").getBoundingClientRect().y, first));
		const other = points.find((point, i) => ![undefined, was[i]].includes(jobAt(point)));
		assert.ok(other !== undefined, "another job lies where one lay");
		await at.user.mouse.move(other);
		await press(at);
		await wait(100);
		document.removeEventListener("click", note);
		assert.deepEqual(reached, []);
	});

it("takes no press for a third of a second after a move, whenever it looked last", async () => {
	const { at } = await world(["A", DONE, 9], ["B", DONE, 8], ["C", DONE, 7]);
	await shows("A", "B", "C");
	const heading = at.screen.getByRole("heading", { name: "Needs you" });
	const by = details("B").getBoundingClientRect().y - details("A").getBoundingClientRect().y;
	await at.user.mouse.move(details("B"));
	for (let i = 0; i < 10; i++) {
		await wait(NOTICED + i * 7);
		heading.style.paddingBlockEnd = i % 2 === 0 ? `${by}px` : "";
		await wait(310);
		await press(at);
		assert.deepEqual(opened(), [], `press ${i}`);
	}
});

for (const [server, pace] of [
	[300, 650],
	[600, 950],
] as const)
	it(`takes every press of who accepts a job each ${pace} ms, with a server that answers in ${server}`, async () => {
		const { at } = await world(["A", DONE, 9], ["B", DONE, 8], ["C", DONE, 7], ["D", DONE, 6]);
		await shows("A", "B", "C", "D");
		await wait(NOTICED);
		for (const count of [1, 2, 3, 4]) {
			const answer = at.calls.hold(BotKind.contract, "closeJob");
			const started = performance.now();
			const accept = within(rows()[0]!).getByRole("button", { name: "Accept" });
			await at.user.mouse.move(accept);
			await press(at);
			await wait(server);
			assert.equal(closes(at), count);
			answer.release();
			await wait(pace - (performance.now() - started));
		}
		await waitFor(() => assert.equal(rows().length, 0));
	});

it("keeps every row in its place while one after another is accepted, and closes the gaps after", async () => {
	const { at } = await world(["A", DONE, 9], ["B", DONE, 8], ["C", DONE, 7]);
	await shows("A", "B", "C");
	await wait(NOTICED);
	const place = () => Math.round(rowOf("C").getBoundingClientRect().y);
	const was = place();
	await at.user.click(within(rowOf("A")).getByRole("button", { name: "Accept" }));
	await shows("B", "C");
	assert.equal(place(), was);
	await waitFor(() => assert.ok(place() < was));
});
