// What coordinators know of the reader, on a page of a real browser with a real server.
import assert from "node:assert/strict";
import { it } from "node:test";
import type { SessionId } from "@earendil-works/pi-roam/v1";
import { componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { waitFor } from "@testing-library/dom";
import type { EntryDraft } from "../../contract.ts";
import { AboutPart } from "../about.tsx";
import { AboutMe } from "../contract.ts";
import { know } from "./about.node.ts";

const LIKES: EntryDraft = { section: "preferences", text: "Likes short answers.", confidence: "high" };
const WORKS: EntryDraft = { section: "facts", text: "Works from Hue.", confidence: "high" };

it("shows the reader what is known about them, and lets them take a change back, clear and add", async () => {
	const page = await componentPage();
	const [likes] = (await know(page.person, { add: [LIKES] })).memory.entries;
	const { change } = await know(page.person, { add: [WORKS], note: "Said so." }, "s1" as SessionId);
	page.render(<AboutPart />);
	const { screen, user } = page;
	const press = async (name: string) => user.click(await screen.findByRole("button", { name }));
	const called = () =>
		page.calls.log
			.filter(({ contract, method }) => contract === AboutMe.name && method !== "memoryChanges")
			.map(({ method, args }) => [method, ...args]);
	await screen.findByRole("heading", { name: "What it knows about you" });
	await screen.findByText("Likes short answers.");
	await screen.findByText("Works from Hue.");
	await press("Changes");
	const said = (await screen.findByText(/an agent · Said so\./)).closest("li")!;
	await page.loaded();
	await user.click(said.querySelector("button")!);
	await waitFor(() => assert.ok(screen.queryByRole("heading", { name: "Facts" }) === null));
	assert.deepEqual(called(), [["undoMemory", { change }]]);
	await page.loaded();
	await press("Remove");
	await screen.findByText("Nothing remembered yet.");
	assert.deepEqual(called().slice(1), [["changeMemory", { remove: [{ id: likes!.id, rev: likes!.rev }] }]]);
	await know(page.person, { add: [LIKES] });
	assert.ok(await screen.findByRole("button", { name: "Add an entry" }));
	assert.ok(await screen.findByRole("button", { name: "Clear memory" }));
});

it("says why an undo is refused that would make it too large", async () => {
	const page = await componentPage();
	const long = { ...LIKES, text: "x".repeat(2_000) };
	const { memory } = await know(page.person, { add: Array.from({ length: 12 }, () => long) });
	await know(page.person, { remove: memory.entries.map(({ id, rev }) => ({ id, rev })) });
	await know(page.person, { add: [WORKS] });
	page.render(<AboutPart />);
	const { screen, user } = page;
	await user.click(await screen.findByRole("button", { name: "Changes" }));
	await screen.findAllByRole("button", { name: "Undo" });
	await page.loaded();
	await user.click(screen.getAllByRole("button", { name: "Undo" })[1]!);
	await screen.findByText(/^Not undone: the memory would be larger than 24,000 characters\./);
	assert.equal(screen.getAllByRole("button", { name: "Undo" }).length, 3, "it can be undone later");
});
