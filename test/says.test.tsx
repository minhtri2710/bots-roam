// The card of a held call on a page with a real server: what it says of each target, and when it can be allowed.
import assert from "node:assert/strict";
import { it } from "node:test";
import type { SessionId, WorkspaceId } from "@earendil-works/pi-roam/v1";
import {
	type ComponentPage,
	type ComponentPageOptions,
	componentPage,
} from "@earendil-works/pi-roam/v1/testing/component";
import { waitFor } from "@testing-library/dom";
import { shownOf } from "../gate/shown.ts";
import { CallForm } from "../view/requests.tsx";
import { archivePlace, newCoordinator, newProject, newSession, renamePlace } from "./world.node.ts";

const MESSAGES = "pi.agent-to-agent.messages";
const PLACES = "pi.harness.places";
const SEND = "pi__agent_to_agent__messages__send";
const place = (session: SessionId) => session as unknown as WorkspaceId;

async function world(options: ComponentPageOptions = {}) {
	const page = await componentPage(options);
	const shop = await newProject(page.team, "Shop");
	const boss = await newSession(page.team, "Boss");
	const draw = (tool: string, args: unknown, from?: string) => {
		const input = { tool, arguments: shownOf(args), ...(from === undefined ? {} : { from }) };
		const form = {
			...{ input, session: boss, canAnswer: true, compact: false, pending: false, refreshing: false, failed: false },
			answer: async () => {},
			decline: async () => {},
		};
		page.render(<CallForm {...(form as unknown as Parameters<typeof CallForm>[0])} />);
	};
	return { page, shop, boss, draw };
}
const says = () => document.querySelector("[data-says]")?.textContent?.replace(/\s+/g, " ") ?? "";
const isAllowed = (page: ComponentPage) =>
	page.screen.queryByRole<HTMLButtonElement>("button", { name: "Allow this call" })?.disabled === false;
const said = async (page: ComponentPage, what: RegExp) => {
	await waitFor(() => assert.match(says(), what), { timeout: 10_000 });
	await waitFor(() => assert.ok(isAllowed(page)), { timeout: 10_000 });
};

it("names the session a message goes to and its project, live", async () => {
	const { page, shop, draw } = await world();
	const news = await newSession(shop.project, "Write the news");
	draw(SEND, { session: news, message: "Hi" }, MESSAGES);
	await said(page, /^Sends a message to Write the news \(.*Shop\)\.$/);
	page.screen.getByText(/"message": "Hi"/);
	await renamePlace(place(news), "Delete the news");
	await said(page, /^Sends a message to Delete the news \(/);
});

it("says plainly that an id isn't found, and shows nothing the agent hid in it", async () => {
	const { page, draw } = await world();
	draw(SEND, { session: "no\u202esuch", message: "Hi" }, MESSAGES);
	await said(page, /Nothing with the id "no\\u\{202e\}such" can be found, or you may not see it\./);
});

it("tells two targets of one name apart by their place and id", async () => {
	const { page, shop, draw } = await world();
	const office = await newProject(page.team, "Office");
	const [cart, same] = [
		await newSession(shop.project, "Fix the cart"),
		await newSession(office.project, "Fix the cart"),
	];
	draw(SEND, { session: cart, message: "Hi" }, MESSAGES);
	await said(page, new RegExp(`This call.*Shop.*${cart}.*Not this call.*Office.*${same}`));
});

it("names a thing by its kind, and where a move goes", async () => {
	const { page, shop, draw } = await world();
	const goat = await newCoordinator(page.team, "Goat");
	draw("pi__things__workspace__remove", { thing: goat, workspace: page.team }, PLACES);
	await said(page, /^Deletes Goat \(Coordinator · .*\) for good/);
	draw("pi__things__workspace__move", { thing: goat, to: shop.project }, PLACES);
	await said(page, /^Moves Goat \(Coordinator · .*\) into Shop \(/);
});

it("finds what is to come back in the archive", async () => {
	const { page, shop, draw } = await world();
	const old = await newSession(shop.project, "Old news");
	await archivePlace(shop.project, place(old));
	draw("pi__things__workspace__restore", { workspace: old }, PLACES);
	await said(page, /^Restores Old news \(.*Shop\) from the archive\.$/);
	draw(SEND, { session: old, message: "Hi" }, MESSAGES);
	await said(page, /can be found, or you may not see it/);
});

it("names plugins by their title and their name", async () => {
	const { page, draw } = await world();
	const plugins = ["beowulf.bots", "acme.none"];
	draw("pi__control__plugins__switch", { plugins, on: false }, "pi.control.tools");
	await said(
		page,
		/^Turns off for all of Pi: Bots \(beowulf\.bots\), "acme\.none"\..*No plugin with the name "acme\.none"/,
	);
});

it("keeps the card as it was for a call it doesn't know", async () => {
	const { page, boss, draw } = await world();
	for (const [tool, args, from] of [
		["strange", { path: "x" }, "acme.odd.agent"],
		[SEND, { session: boss, message: "Hi" }, undefined],
		[SEND, { session: boss, message: "Hi", all: true }, MESSAGES],
	] as const) {
		draw(tool, args, from);
		await page.screen.findByText(tool);
		await waitFor(() => assert.ok(isAllowed(page)));
		assert.equal(says(), "");
	}
});

it("speaks Vietnamese", async () => {
	const { page, shop, draw } = await world({ expectErrors: "Pi and the rest of Bots speak English alone" });
	page.setLanguage("vi");
	draw(SEND, { session: await newSession(shop.project, "Write the news"), message: "Hi" }, MESSAGES);
	await waitFor(() => assert.match(says(), /^Gửi một tin nhắn đến Write the news \(.*Shop\)\.$/), { timeout: 10_000 });
	page.screen.getByRole("button", { name: "Cho phép lần gọi này" });
	page.screen.getByRole("button", { name: "Từ chối" });
	const missing = page.errors.filter((error) => JSON.stringify(error)?.includes("beowulf.bots.gate"));
	assert.deepEqual(missing, [], "every word of the card is there");
});
