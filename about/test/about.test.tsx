// What coordinators know of the reader, on page stand-ins.
import assert from "node:assert/strict";
import { afterEach, it } from "node:test";
import {
	allow,
	constant,
	BACKGROUND_CONTEXT as context,
	type EpochMs,
	type PersonId,
} from "@earendil-works/pi-roam/v1";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { type PageStandIns, pageStandIns } from "@earendil-works/pi-roam/v1/testing/page";
import { waitFor } from "@testing-library/dom";
import type { Entry, MemoryChange } from "../../contract.ts";
import web from "../../web.tsx";
import { AboutPart } from "../about.tsx";
import { AboutMe } from "../contract.ts";

const ENTRY: Entry = {
	id: "one",
	rev: 2,
	section: "preferences",
	text: "Likes short answers.",
	confidence: "high",
	at: Date.now() as EpochMs,
	by: { kind: "person", person: "kim" as PersonId },
};
const CHANGE: MemoryChange = {
	id: "m1",
	at: 5 as EpochMs,
	by: { kind: "agent", session: "s1" as never },
	note: "Said so.",
	removed: [],
	added: [ENTRY],
	undone: false,
};
let page: PageStandIns | undefined;
afterEach(() => page?.close(context));

it("shows the reader what is known about them, and lets them take a change back, clear and add", async () => {
	const called: [string, unknown][] = [];
	const log = (name: string) => async (args: unknown) => {
		called.push([name, args]);
		return { change: null, memory: { rev: 3, entries: [] } };
	};
	page = await pageStandIns(
		{
			builtIns: ["things"],
			facets: [{ name: "beowulf.bots", facet: web }],
			tree: { workspace: ids.workspace("pi"), kind: ids.kind("pi.things.pi"), name: "Pi" },
			serve: [
				{
					serve: (host) =>
						host.serve(
							AboutMe,
							() =>
								({
									memory: constant({ rev: 2, entries: [ENTRY] }),
									changeMemory: log("change"),
									memoryChanges: async () => [CHANGE],
									undoMemory: log("undo"),
								}) as never,
							{ admit: () => constant(allow({})) },
						),
				},
			],
		} as Parameters<typeof pageStandIns>[0],
		context,
	);
	page.render(<AboutPart />);
	const { screen, user } = page;
	const press = async (name: string) => user.click(await screen.findByRole("button", { name }));
	await screen.findByRole("heading", { name: "What it knows about you" });
	await screen.findByText("Likes short answers.");
	await press("Changes");
	await screen.findByText(/Said so\./);
	await press("Undo");
	await waitFor(() => assert.deepEqual(called, [["undo", { change: "m1" }]]));
	await press("Remove");
	await waitFor(() => assert.deepEqual(called.at(-1), ["change", { remove: [{ id: "one", rev: 2 }] }]));
	assert.ok(await screen.findByRole("button", { name: "Add an entry" }));
	assert.ok(await screen.findByRole("button", { name: "Clear memory" }));
});
