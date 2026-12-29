// The line in the chat under an agent's change of a memory, on a page of a real browser with a real server.
import assert from "node:assert/strict";
import { it } from "node:test";
import { agentTool, type SessionId } from "@earendil-works/pi-roam/v1";
import {
	type ComponentPage,
	type ComponentPageOptions,
	componentPage,
} from "@earendil-works/pi-roam/v1/testing/component";
import type { ToolCall } from "@earendil-works/pi-roam/v1/web/transcript";
import { waitFor } from "@testing-library/dom";
import { know } from "../../about/test/about.node.ts";
import { BotKind, CoordinatorKind, type EntryDraft } from "../../contract.ts";
import { memoryOf, newProject, newSession, remember, rememberUnchecked, type Shop } from "../../test/world.node.ts";
import { rememberCard } from "../remembered.tsx";

const CENTS: EntryDraft = { text: "Prices are in cents.", section: "facts", confidence: "high" };
const CART: EntryDraft = { text: "Use a fresh cart.", section: "lessons", confidence: "high" };
const Line = rememberCard.result!;
const bot = ({ project, bot }: Shop) => ({ workspace: project, bot });
const only = ({ id, rev }: { id: string; rev: number }) => ({ id, rev });

type At = ComponentPage & { shop: Shop; session: SessionId; draw: (...subjects: object[]) => void };
async function world(options?: ComponentPageOptions): Promise<At> {
	const page = await componentPage(options);
	const shop = await newProject(page.team, "Shop");
	const session = await newSession(shop.project, "Cart");
	const draw = (...subjects: object[]) =>
		page.render(
			subjects.map((subject) => <Line call={callOf(session, subject)} inline key={JSON.stringify(subject)} />),
		);
	return { ...page, shop, session, draw };
}
/** A settled script's call: what the agent wrote is in its arguments, as in the session. */
const callOf = (session: SessionId, subject: object): ToolCall =>
	({
		name: agentTool(
			"thing" in subject ? BotKind.name : CoordinatorKind.name,
			"thing" in subject ? "remember" : "remember_person",
		),
		args: { kind: "object", value: { add: [{ text: "Only in the call." }] } },
		...{ status: "done", session, subject, toolCall: "c1", output: "", images: [], diagnostics: [] },
	}) as never;
const undos = (at: ComponentPage) =>
	at.calls.log.filter(({ method }) => method === "undoMemory").map(({ args }) => args[0]);

it("says what was remembered, changed and forgotten, and takes it back", async () => {
	const at = await world();
	const of = bot(at.shop);
	const added = await remember(of, { add: [CENTS] });
	const [first] = added.memory.entries;
	const changed = await remember(of, { update: [{ ...only(first!), text: "Prices are in euros." }] });
	const more = await remember(of, { add: [CART, { ...CART, text: "Ship on Monday." }] });
	const cart = more.memory.entries.find(({ text }) => text === CART.text)!;
	const gone = await remember(of, { remove: [only(cart)] });
	const thing = at.shop.bot;
	at.draw({ thing, change: added.change }, { thing, change: changed.change }, { thing, change: gone.change });
	await at.screen.findByText("Remembered: Prices are in cents.");
	await at.screen.findByText("Changed: Prices are in euros.");
	await at.screen.findByText("Forgotten: Use a fresh cart.");
	assert.ok(at.screen.queryByText(/Only in the call/) === null);
	await at.screen.findByText("Changed since");
	await at.loaded();
	const buttons = at.screen.getAllByRole("button", { name: "Undo" });
	assert.equal(buttons.length, 2, "none for what changed since");
	await at.user.click(buttons[1]!);
	await at.screen.findByText("Undone");
	assert.deepEqual(undos(at), [{ change: gone.change }]);
	assert.ok((await memoryOf(of)).entries.some(({ text }) => text === CART.text));
});

it("names one of several and opens to all, and says what an undo left", async () => {
	const at = await world();
	const of = bot(at.shop);
	const { change, memory } = await remember(of, { add: [CENTS, CART] });
	const cart = memory.entries.find(({ text }) => text === CART.text)!;
	await remember(of, { update: [{ ...only(cart), text: "Use any cart." }] });
	at.draw({ thing: at.shop.bot, change });
	const words = await at.screen.findByRole("button", { name: /Prices are in cents\. and 1 more/ });
	await at.loaded();
	assert.equal(words.getAttribute("aria-expanded"), "false");
	await at.user.click(words);
	await at.screen.findByText("Remembered: Use a fresh cart.");
	await at.user.click(await at.screen.findByRole("button", { name: "Undo" }));
	await at.screen.findByText("Undone, except what changed since");
	assert.deepEqual(
		(await memoryOf(of)).entries.map(({ text }) => text),
		["Use any cart."],
	);
});

it("says how many entries an undo left out because they look like a secret, and why", async () => {
	const at = await world();
	const of = bot(at.shop);
	const PIN = "Pin: 2600";
	const { memory } = await rememberUnchecked(of, { add: [CENTS, { ...CENTS, text: PIN }, CART] }, PIN);
	const { change } = await remember(of, { remove: memory.entries.map(only) });
	at.draw({ thing: at.shop.bot, change });
	const undo = await at.screen.findByRole("button", { name: "Undo" });
	await at.loaded();
	await at.user.click(undo);
	await at.screen.findByText("Undone, except 1 that looks like a secret: a memory keeps none");
	assert.deepEqual((await memoryOf(of)).entries.map(({ text }) => text).sort(), [CENTS.text, CART.text].sort());
});

it("gives who may only read the memory no undo", async () => {
	const at = await world({ as: "viewer" });
	const { change } = await remember(bot(at.shop), { add: [CENTS] });
	at.draw({ thing: at.shop.bot, change });
	await at.screen.findByText("Remembered: Prices are in cents.");
	await at.loaded();
	assert.ok(at.screen.queryByRole("button", { name: "Undo" }) === null);
});

it("shows what is known about a person to that person alone", async () => {
	const at = await world();
	const mine = await know(at.person, { add: [CENTS] }, at.session);
	const theirs = await know("01900000-0000-7000-8000-000000000001" as never, { add: [CART] }, at.session);
	at.draw({ change: mine.change }, { change: theirs.change });
	await at.screen.findByText("Remembered: Prices are in cents.");
	await at.loaded();
	assert.ok(at.screen.queryByText(/fresh cart|Only in the call/) === null);
	assert.equal(at.screen.getAllByRole("button", { name: "Undo" }).length, 1);
	await at.user.click(at.screen.getByRole("button", { name: "Undo" }));
	await at.screen.findByText("Undone");
});

it("drops the second click of a double click that comes to another line's undo", async () => {
	const at = await world();
	const of = bot(at.shop);
	const one = await remember(of, { add: [CENTS, CART] });
	const two = await remember(of, { add: [{ ...CART, text: "Ship on Monday." }] });
	at.draw({ thing: at.shop.bot, change: one.change }, { thing: at.shop.bot, change: two.change });
	const words = await at.screen.findByRole("button", { name: /and 1 more/ });
	await at.screen.findByText("Remembered: Ship on Monday.");
	await at.loaded();
	const press = (on: Element, detail: number) => {
		const at = { bubbles: true, cancelable: true, button: 0, clientX: 50, clientY: 20, pointerType: "mouse" };
		on.dispatchEvent(new PointerEvent("pointerdown", { ...at, isPrimary: true }));
		on.dispatchEvent(new PointerEvent("click", { ...at, detail }));
	};
	press(words, 1);
	await waitFor(() => assert.equal(words.getAttribute("aria-expanded"), "true"));
	const undo = at.screen.getAllByRole("button", { name: "Undo" })[1]!;
	press(undo, 2);
	await at.loaded();
	assert.deepEqual(undos(at), []);
	await new Promise((done) => setTimeout(done, 700));
	press(undo, 1);
	await waitFor(() => assert.ok(!undo.isConnected || (undo as HTMLButtonElement).disabled));
	press(undo, 2);
	await at.screen.findByText("Undone");
	assert.deepEqual(undos(at), [{ change: two.change }], "twice on one undo is one undo");
});

it("fits a phone, in Vietnamese too, and has no line without a change", async () => {
	const at = await world({
		viewport: { width: 380, height: 700, phone: true },
		language: "vi",
		expectErrors: "the rest of Bots and Pi's own words have no Vietnamese",
	});
	const { change } = await remember(bot(at.shop), { add: [{ ...CENTS, text: "x".repeat(600) }] });
	at.draw({ thing: at.shop.bot, change });
	const undo = await at.screen.findByRole("button", { name: "Hoàn tác" });
	await at.screen.findByText(/^Đã ghi nhớ: x/);
	const { right, top } = undo.getBoundingClientRect();
	assert.ok(right <= 380, `ends at ${right}`);
	assert.ok(document.documentElement.scrollWidth <= 380);
	await at.loaded();
	await at.user.click(at.screen.getByRole("button", { name: /^Đã ghi nhớ/ }));
	await waitFor(() => assert.equal(undo.getBoundingClientRect().top, top, "stays under the pointer"));
	const has = (subject: object | null, status = "done") =>
		rememberCard.hasResult!({ ...callOf(at.session, {}), subject, status } as never);
	assert.deepEqual(
		[has({ change: "a" }), has({}), has(null), has({ change: "a" }, "error")],
		[true, false, false, false],
	);
});

it("says with the text until when it counts, and that a change of the day alone is one, and takes it back", async () => {
	const at = await world();
	const of = bot(at.shop);
	const added = await remember(of, { add: [{ ...CENTS, until: "2099-12-31" }] });
	const moved = await remember(of, { update: [{ ...only(added.memory.entries[0]!), until: "2100-01-31" }] });
	const thing = at.shop.bot;
	at.draw({ thing, change: added.change }, { thing, change: moved.change });
	await at.screen.findByText(/^Remembered: Prices are in cents\. \(until .*2099\)$/);
	await at.screen.findByText(/^Changed: Prices are in cents\. \(until .*2100\)$/);
	await at.screen.findByText("Changed since");
	await at.loaded();
	await at.user.click(await at.screen.findByRole("button", { name: "Undo" }));
	await at.screen.findByText("Undone");
	const { entries } = await memoryOf(of);
	assert.deepEqual(
		entries.map(({ text, until }) => [text, until]),
		[[CENTS.text, "2099-12-31"]],
	);
});
