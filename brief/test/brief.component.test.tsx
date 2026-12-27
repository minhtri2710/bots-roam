// The brief's settings and the brief itself, on a page of a real browser with a real server.
import assert from "node:assert/strict";
import { it } from "node:test";
import type { EpochMs, PersonId, ThingId, WorkspaceId } from "@earendil-works/pi-roam/v1";
import { componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { waitFor, within } from "@testing-library/dom";
import { newCoordinator, newJob, newProject, newSession } from "../../test/world.node.ts";
import type { Brief, HeldLine } from "../contract.ts";
import { BriefSettings } from "../settings.tsx";
import { wordsIn } from "../text.ts";
import { BriefView } from "../view.tsx";
import { newPerson, putBrief } from "./brief.node.ts";

const t = wordsIn("en");
const AT = Date.parse("2026-03-04T01:00:00Z") as EpochMs;
const line = (more: Partial<HeldLine>): HeldLine => ({
	...{ project: "Shop", kind: "other", number: 0, title: "", about: "", more: 0, url: "" },
	...more,
});
const BRIEF: Brief = {
	...{ at: AT, zone: "Asia/Ho_Chi_Minh", language: "en" },
	needs: [
		{
			...{ title: "Which cart?", project: "Shop", state: "request" },
			...{ place: "p" as WorkspaceId, session: null, request: "r" as ThingId as never },
		},
	],
	done: [{ title: "**Bold** <b>one</b> [x](https://evil.example)", project: "Shop" }],
	working: [{ title: "Old one", project: "Shop", stopping: true }],
	held: [
		line({ kind: "pull", number: 7, title: "Add a cart", about: "merged", url: "https://github.com/a/b/pull/7" }),
		line({ title: "A script", url: "javascript:alert(1)" }),
	],
	more: { needs: 2, done: 0, working: 0, held: 0 },
};

it("shows others' titles as plain text in quotes, by the brief's own clock and language", async () => {
	const at = await componentPage();
	at.render(<BriefView brief={BRIEF} />);
	await at.screen.findByText(/Mar 4, 2026, 8:00/);
	at.screen.getByText(/“\*\*Bold\*\* <b>one<\/b> \[x\]\(https:\/\/evil\.example\)”/);
	at.screen.getByText("and 2 more");
	at.screen.getByText(/“Old one”: stopping/);
	assert.equal(at.screen.queryByText(/Stop all work was pressed/), null);
	const links = at.screen.getAllByRole("link").map((one: HTMLElement) => one.getAttribute("href"));
	assert.equal(links.length, 2);
	assert.match(links[0]!, /~inbox/);
	assert.equal(links[1], "https://github.com/a/b/pull/7");
	at.render(<BriefView brief={{ ...BRIEF, language: "vi" }} />);
	await at.screen.findByRole("heading", { name: "Bản tin hằng ngày" });
	at.screen.getByText(/đã được gộp/);
	at.screen.getByText(/“Old one”: đang dừng/);
	const job = { title: "Cut short", project: "Shop", place: "p" as WorkspaceId, session: null };
	const stopped = { at: AT, jobs: [job, { ...job, title: "Slow one", stopping: true }], more: 1 };
	at.render(<BriefView brief={{ ...BRIEF, stopped }} />);
	await at.screen.findByText(/^Stop all work was pressed Mar 4, 2026, 8:00.*“Go on” under Coordinator/);
	within(at.screen.getByRole("region", { name: t.stoppedJobs })).getByText(/“Slow one”: stopping/);
	at.render(<BriefView brief={{ ...BRIEF, stopped, language: "vi" }} />);
	await at.screen.findByText(/^Nút Dừng mọi việc được bấm lúc.*“Tiếp tục”/);
	within(at.screen.getByRole("region", { name: "Những việc nút này dừng" })).getByText(/“Slow one”: đang dừng/);
	at.render(<BriefView brief={{ ...BRIEF, working: [] }} />);
	await at.screen.findByRole("region", { name: t.done });
	assert.equal(at.screen.queryByRole("region", { name: t.working }), null, "an empty part isn't shown");
});

it("is turned on, timed and shown from the settings, and says why it doesn't come", async () => {
	const at = await componentPage({ as: "owner" });
	const session = await newSession(at.team, "Goat's");
	const coordinator = await newCoordinator(at.team, "Goat");
	at.render(<BriefSettings workspace={at.team} />);
	const toggle = await at.screen.findByRole("switch", { name: t.from("Goat") });
	assert.equal(toggle.getAttribute("aria-checked"), "false");
	await at.user.click(await at.screen.findByRole("button", { name: t.show }));
	await at.screen.findByText(t.nothing);
	const made = await newProject(at.team, "Shop");
	await newJob({ ...made, asker: session, coordinator, coordinatorName: "Goat" }, "Fix the total", {
		state: "running",
	});
	await at.user.click(await at.screen.findByRole("button", { name: t.show }));
	await at.screen.findByText(/Fix the total/);
	await at.user.click(toggle);
	await waitFor(() => assert.equal(toggle.getAttribute("aria-checked"), "true"));
	await at.screen.findByText(t.why["no-session"]);
});

it("speaks the page's language in the settings, whatever the brief's own is", async () => {
	const at = await componentPage({
		as: "owner",
		language: "vi",
		expectErrors: "Pi's own texts have no Vietnamese, and each is told",
	});
	const coordinator = await newCoordinator(at.team, "Goat", [await newSession(at.team, "Goat's")]);
	const now = Date.now() as EpochMs;
	await putBrief({
		...{ coordinator, on: true, minute: 0, zone: "UTC", language: "en", day: "9999-12-31", person: at.person },
		...{ since: now, last: null, broken: "", pending: null },
	});
	at.render(<BriefSettings workspace={at.team} />);
	await at.screen.findByRole("switch", { name: "Bản tin từ Goat" });
	at.screen.getByText("Bản tin hằng ngày");
	at.setLanguage("en");
	await at.screen.findByRole("switch", { name: "Brief from Goat" });
});

it("says that a try failed, and that whoever turned it on is no longer an owner", async () => {
	const at = await componentPage({ as: "owner" });
	const kim = await newPerson("Kim");
	const coordinator = await newCoordinator(at.team, "Goat", [await newSession(at.team, "Goat's")]);
	const now = Date.now() as EpochMs;
	const row = {
		...{ coordinator, on: true, minute: 0, zone: "UTC", language: "en" as const, day: "9999-12-31" },
		...{ since: now, last: null, broken: "The disk is full.", pending: null },
	};
	const put = (person: PersonId) => putBrief({ ...row, person });
	at.render(<BriefSettings workspace={at.team} />);
	// Put again each time: the server's own loop clears it once nothing is due.
	await waitFor(
		async () => {
			await put(at.person);
			at.screen.getByText(t.broken("The disk is full."));
		},
		{ timeout: 15_000, interval: 250 },
	);
	await put(kim);
	await at.screen.findByText(t.why["not-owner"], {}, { timeout: 15_000 });
	assert.equal(at.screen.queryByText(t.broken("The disk is full.")), null);
});

it("tells who isn't an owner that only an owner has it", async () => {
	const at = await componentPage({ as: "admin" });
	await newCoordinator(at.team, "Goat");
	at.render(<BriefSettings workspace={at.team} />);
	await at.screen.findByText(t.ownerOnly);
	assert.equal(at.screen.queryByRole("switch"), null);
});
