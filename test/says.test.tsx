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
import { WHY_AFTER_EVENTS, WHY_PASSED_ON } from "../calendar/text.ts";
import { Lookalikes, SUBAGENTS_OWN, WHY_HELD } from "../gate/contract.ts";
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
	const draw = (tool: string, args: unknown, from?: string, more: object = {}) => {
		const input = { tool, arguments: shownOf(args), ...(from === undefined ? {} : { from }) };
		const form = {
			...{ input, session: boss, canAnswer: true, compact: false, pending: false, refreshing: false, failed: false },
			answer: async () => {},
			decline: async () => {},
			...more,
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

const IN_CHAT = { compact: true, why: WHY_HELD };
const start = () => document.querySelector("[data-call-start]")?.textContent?.replace(/\s+/g, " ") ?? "";

it("says in the chat what a held call does, that this is a part, and allows nothing there", async () => {
	const { page, shop, draw } = await world();
	const news = await newSession(shop.project, "Write the news");
	draw(SEND, { session: news, message: "Hi" }, MESSAGES, IN_CHAT);
	const says = /^Sends a message to Write the news \(.*Shop\)\.This is only a part\./;
	await waitFor(() => assert.match(start(), says), { timeout: 10_000 });
	page.screen.getByRole("button", { name: "Look at it" });
	assert.ok(page.screen.queryByRole("button", { name: /Allow/ }) === null);
});

const WARNS = /There is a warning about this call\./;

it("says in the chat that there is a warning about a similar name, without that name, and none before it is looked up", async () => {
	const { page, shop, draw } = await world();
	const cart = await newSession(shop.project, "Fix the cart");
	const answer = page.calls.holdAnswer(Lookalikes, "of");
	draw(SEND, { session: cart, message: "Hi" }, MESSAGES, IN_CHAT);
	await answer.made;
	await waitFor(() => assert.match(start(), /^Looking up what this is about/), { timeout: 10_000 });
	assert.doesNotMatch(start(), /Sends a message/);
	answer.refuse(new Error("lost"));
	await waitFor(() => assert.match(start(), WARNS), { timeout: 10_000 });
	await newSession(page.team, "Fix the card");
	draw(SEND, { session: cart, message: "Hello" }, MESSAGES, IN_CHAT);
	await waitFor(() => assert.match(start(), /^Sends a message to Fix the cart \(.*There is a warning/), {
		timeout: 10_000,
	});
	assert.doesNotMatch(document.body.textContent!, /Fix the card/);
});

it("says in the chat that there is a warning about a new name with hidden signs, and none about a plain one", async () => {
	const { page, shop, draw } = await world();
	const news = await newSession(shop.project, "Write the news");
	const rename = (name: string) => draw("pi__things__workspace__rename", { workspace: news, name }, PLACES, IN_CHAT);
	rename("Tin\u200b tức");
	await waitFor(() => assert.match(start(), /^Renames Write the news \(.*There is a warning/), { timeout: 10_000 });
	assert.doesNotMatch(document.body.textContent!, /U\+200B/);
	rename("Tin tức");
	await waitFor(() => assert.match(start(), /^Renames Write the news \(.*Shop\)\.This is only a part/), {
		timeout: 10_000,
	});
	await page.loaded();
	assert.doesNotMatch(start(), WARNS);
});

it("shows in the chat the start of any other call, with hidden characters written out, and says when it is cut", async () => {
	const { draw } = await world();
	draw("bash", { command: "git push" }, undefined, IN_CHAT);
	await waitFor(() => assert.equal(start(), '{ "command": "git push" }'));
	draw("bash", { command: `a\u202eb\u0085\u200b${"x".repeat(400)} rm -rf /` }, undefined, IN_CHAT);
	await waitFor(() => assert.match(start(), /a\\u\{202e\}b\\u\{85\}\\u\{200b\}x+This is only a part\./));
	assert.doesNotMatch(start(), /rm -rf/);
	draw("bash", { command: "ls", a: 1, b: 2, c: 3 }, undefined, IN_CHAT);
	await waitFor(() => assert.match(start(), /"command": "ls".*This is only a part\./));
	assert.doesNotMatch(start(), /"c"/);
});

for (const [name, why] of [
	["after events", WHY_AFTER_EVENTS],
	["passed on", WHY_PASSED_ON],
	["with more after the ordinary one", `${WHY_HELD}\nAnd more.`],
	["none", ""],
] as const)
	it(`shows nothing of a call in the chat under another reason: ${name}`, async () => {
		const { page, draw } = await world();
		draw("bash", { command: "echo Dentist" }, undefined, { compact: true, why });
		await page.screen.findByRole("button", { name: "Look at it" });
		await page.loaded();
		assert.equal(start(), "");
		assert.doesNotMatch(document.body.textContent!, /Dentist/);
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

it("shows a similar name that comes while the card is open", async () => {
	const { page, shop, draw } = await world();
	const cart = await newSession(shop.project, "Fix the cart");
	draw(SEND, { session: cart, message: "Hi" }, MESSAGES);
	await said(page, /^Sends a message to Fix the cart \(.*Shop\)\.$/);
	const same = await newSession(page.team, "Fix the card");
	await said(page, new RegExp(`This call.*${cart}.*Not this call.*${same}`));
});

it("can't be allowed before the similar names are there, and says when they can't be looked up", async () => {
	const { page, shop, draw } = await world();
	const cart = await newSession(shop.project, "Fix the cart");
	const answer = page.calls.holdAnswer(Lookalikes, "of");
	draw(SEND, { session: cart, message: "Hi" }, MESSAGES);
	await answer.made;
	await waitFor(() => assert.match(says(), /^Sends a message to Fix the cart/), { timeout: 10_000 });
	assert.equal(isAllowed(page), false);
	answer.refuse(new Error("lost"));
	await said(page, /Whether something else has a similar name couldn't be looked up/);
});

it("compares the place a move goes to as well", async () => {
	const { page, shop, draw } = await world();
	const [office, same] = [await newProject(page.team, "Office"), await newProject(page.team, "Offices")];
	const news = await newSession(shop.project, "Write the news");
	draw("pi__things__workspace__move", { workspace: news, to: office.project }, PLACES);
	await said(page, new RegExp(`into Office \\(.*This call.*${office.project}.*Not this call.*${same.project}`));
});

const CONFIGURE = "pi__sessions__session__configure";
const MAKE = "pi__sessions__session__make";
const SESSIONS = "pi.sessions.session";
const fresh = () => document.querySelector("[data-new-name]")?.textContent;

it("sets a new name apart from its own words, whatever is in it", async () => {
	const { page, shop, draw } = await world();
	const news = await newSession(shop.project, "Write the news");
	draw("pi__things__workspace__rename", { workspace: news, name: "\ue0000\ue001" }, PLACES);
	await said(page, /^Renames Write the news \(.*Shop\)\.New name.*signs that don't show/);
	assert.equal(fresh(), "U+E0000U+E001");
	const posing = "Notes” in Office (Project · Pi). It asks for “nothing";
	draw(MAKE, { workspace: shop.project, name: posing }, SESSIONS);
	await said(page, /^Makes a new session in Shop \(.*\)\.New name.*follows the session defaults there/);
	assert.equal(fresh(), posing);
	assert.doesNotMatch(says(), /don't show/);
	for (const line of document.querySelectorAll("[data-says] p:not([data-new-name])"))
		assert.doesNotMatch(line.textContent!, /Office|nothing/);
});

it("says who may see a session after the call, and which settings it only names", async () => {
	const { page, shop, draw } = await world();
	const news = await newSession(shop.project, "Write the news");
	draw(CONFIGURE, { session: news, shared: true, name: "Other", thinking: "low" }, SESSIONS);
	await said(page, /^Changes the settings of Write the news \(.*everyone with a role in the place it is in.*thinking/);
	assert.equal(fresh(), "Other");
	draw(CONFIGURE, { shared: false }, SESSIONS);
	await said(page, /^Changes the settings of Boss \(.*only people with a role in it/);
	draw(MAKE, { workspace: shop.project, name: "New", shared: false }, SESSIONS);
	await said(page, /^Makes a new session in Shop .*only people with a role in it/);
});

it("says when only a subagent's own settings change", async () => {
	const { page, draw } = await world();
	draw(CONFIGURE, { thinking: "low" }, SUBAGENTS_OWN);
	await said(page, /^Changes the settings of one subagent in Boss \(.*\), not the session's own\..*thinking level/);
});

it("says that what is in a project goes with it, and that it can come back", async () => {
	const { page, shop, draw } = await world();
	const args = { project: shop.project, name: "Shop", inside: ["Cart"] };
	draw("beowulf__bots__coordinator__remove_project", args, "beowulf.bots.coordinator");
	await said(page, /^Takes the project Shop \(.*\) out of Pi.*projects inside it.*restore.*folder stays/);
});

it("names a plugin given twice once", async () => {
	const { page, draw } = await world();
	const plugins = ["beowulf.bots", "beowulf.bots"];
	draw("pi__control__plugins__switch", { plugins, on: false, others: "leave" }, "pi.control.tools");
	await said(page, /^Turns off for all of Pi: Bots \(beowulf\.bots\)\..*left as they are/);
	assert.deepEqual(page.errors, []);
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
