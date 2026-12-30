// The form of what a coordinator asks, on a page of a real browser.
import assert from "node:assert/strict";
import { it } from "node:test";
import { componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { slotOf } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import type { ComponentProps } from "react";
import { AskForm, Written } from "../ask.tsx";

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
		...{
			request: "r1",
			status: "open",
			input,
			compact: false,
			pending: false,
			refreshing: false,
			failed: false,
			canAnswer: true,
		},
		answer: async (answer: unknown) => void sent.push(answer),
		decline: async () => void sent.push("dismissed"),
		openSheet: () => void sent.push("opened"),
		...fields,
	} as unknown as ComponentProps<typeof AskForm>;
	const draw = (...forms: Partial<typeof props>[]) =>
		page.render(forms.map((more, i) => <AskForm {...props} {...more} key={String(i)} />));
	draw({});
	return { at: page, sent, draw };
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

type Shown = Awaited<ReturnType<typeof shown>>["at"];
const reads = (at: Shown, ...texts: string[]) =>
	waitFor(() =>
		assert.deepEqual(
			at.screen
				.queryAllByRole<HTMLTextAreaElement>("textbox", { name: "Your answer" })
				.map(({ value, disabled }: HTMLTextAreaElement) => (disabled ? "waits" : value)),
			texts,
		),
	);
const field = async (at: Shown) => {
	await reads(at, "");
	return at.screen.getByRole<HTMLTextAreaElement>("textbox");
};

it("keeps what was written while the form is away, for that request alone, and shows it wherever the form stands", async () => {
	const { at, draw } = await shown();
	await at.user.type(await field(at), "Not before Monday");
	at.render(<p>elsewhere</p>);
	await at.screen.findByText("elsewhere");
	draw({ request: "r2" as never });
	await reads(at, "");
	draw({}, {});
	await reads(at, "Not before Monday", "Not before Monday");
});

for (const [how, mine, status] of [
	["the answer", { text: "Not before Monday" }, "resolved"],
	["the dismissal", null, "declined"],
] as const)
	it(`keeps it when sending failed, and drops it once ${how} went out`, async () => {
		const { at, draw } = await shown();
		await at.user.type(await field(at), "Not before Monday");
		draw({ pending: true });
		draw({ failed: true });
		await reads(at, "Not before Monday");
		draw({ canAnswer: false, mine: mine as never, status });
		await reads(at);
		draw({});
		await reads(at, "");
	});

it("never shows what another person wrote on the same page", async () => {
	const { at, draw } = await shown();
	await at.user.type(await field(at), "Mine");
	assert.equal(slotOf(at.host, Written, `${at.person}:r1`).read(), "Mine");
	slotOf(at.host, Written, `${at.person}:r1`).set("");
	slotOf(at.host, Written, "another-person:r1").set("Theirs");
	draw({});
	await reads(at, "");
});

it("shows only the person's own text while the request is read again", async () => {
	const { at, draw } = await shown();
	const mine = await field(at);
	await at.user.type(mine, "Not before");
	draw({ refreshing: true, canAnswer: false });
	await waitFor(() => assert.equal(at.screen.queryByRole("button"), null));
	assert.equal(at.screen.queryByRole("textbox"), mine);
	assert.equal(document.activeElement, mine);
	assert.equal(getComputedStyle(at.screen.getByText("Merge it?")).visibility, "hidden");
	await at.user.keyboard(" Monday");
	draw({});
	await reads(at, "Not before Monday");
});

it("shows what was asked, and no way to answer, to who can't", async () => {
	const { at } = await shown({ canAnswer: false });
	await at.screen.findByText("Merge it?");
	assert.ok(at.screen.queryByRole("button") === null);
	assert.ok(at.screen.queryByRole("textbox") === null);
});
