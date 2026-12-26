// The form of what a coordinator asks, on a page of a real browser.
import assert from "node:assert/strict";
import { it } from "node:test";
import { componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import type { ComponentProps } from "react";
import { AskForm } from "../ask.tsx";

async function shown(fields: Partial<ComponentProps<typeof AskForm>> = {}) {
	const page = await componentPage();
	const sent: unknown[] = [];
	const input = {
		coordinator: "Goat",
		matter: "https://x/1",
		what: "Merge it?",
		why: "It waits.",
		choices: ["Yes", "No"],
	};
	const props = {
		...{ input, compact: false, pending: false, refreshing: false, failed: false, canAnswer: true },
		answer: async (answer: unknown) => void sent.push(answer),
		decline: async () => void sent.push("dismissed"),
		openSheet: () => void sent.push("opened"),
		...fields,
	} as unknown as ComponentProps<typeof AskForm>;
	page.render(<AskForm {...props} />);
	return { at: page, sent };
}

it("answers with a choice, with own words, or dismisses", async () => {
	const { at, sent } = await shown();
	await at.screen.findByText("Merge it?");
	await at.screen.findByText("It waits.");
	const button = (name: string) => at.screen.findByRole("button", { name });
	assert.equal(((await button("Send")) as HTMLButtonElement).disabled, true);
	await at.user.click(await button("Yes"));
	await at.user.type(await at.screen.findByRole("textbox", { name: "Your answer" }), " Not before Monday ");
	await at.user.click(await button("Send"));
	await at.user.click(await button("Dismiss"));
	assert.deepEqual(sent, [{ choice: "Yes" }, { text: "Not before Monday" }, "dismissed"]);
});

it("shows what was asked, and no way to answer, to who can't", async () => {
	const { at } = await shown({ canAnswer: false });
	await at.screen.findByText("Merge it?");
	assert.ok(at.screen.queryByRole("button") === null);
	assert.ok(at.screen.queryByRole("textbox") === null);
});
