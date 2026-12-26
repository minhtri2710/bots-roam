// The brief's settings and the brief itself, on a page of a real browser with a real server.
import assert from "node:assert/strict";
import { it } from "node:test";
import type { EpochMs, ThingId, WorkspaceId } from "@earendil-works/pi-roam/v1";
import { componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { waitFor } from "@testing-library/dom";
import { newCoordinator, newJob, newProject, newSession } from "../../test/world.node.ts";
import type { Brief, HeldLine } from "../contract.ts";
import { BriefSettings } from "../settings.tsx";
import { wordsIn } from "../text.ts";
import { BriefView } from "../view.tsx";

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
	working: [],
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
	assert.equal(at.screen.queryByRole("region", { name: t.working }), null, "an empty part isn't shown");
	const links = at.screen.getAllByRole("link").map((one: HTMLElement) => one.getAttribute("href"));
	assert.equal(links.length, 2);
	assert.match(links[0]!, /~inbox/);
	assert.equal(links[1], "https://github.com/a/b/pull/7");
	at.render(<BriefView brief={{ ...BRIEF, language: "vi" }} />);
	await at.screen.findByRole("heading", { name: "Bản tin hằng ngày" });
	at.screen.getByText(/đã được gộp/);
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

it("tells who isn't an owner that only an owner has it", async () => {
	const at = await componentPage({ as: "admin" });
	await newCoordinator(at.team, "Goat");
	at.render(<BriefSettings workspace={at.team} />);
	await at.screen.findByText(t.ownerOnly);
	assert.equal(at.screen.queryByRole("switch"), null);
});
