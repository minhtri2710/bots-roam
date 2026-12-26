// What a held call is said to do, and how a name somebody chose is shown.
import assert from "node:assert/strict";
import { it } from "node:test";
import { areAlike, shownName } from "../names.ts";
import { saidOf } from "../says.ts";
import { shownOf } from "../shown.ts";

const MESSAGES = "pi.agent-to-agent.messages";
const PLACES = "pi.harness.places";
const SEND = "pi__agent_to_agent__messages__send";
const place = (verb: string) => `pi__things__workspace__${verb}`;
const said = (from: string | undefined, tool: string, args: unknown) =>
	saidOf({ tool, arguments: shownOf(args), ...(from === undefined ? {} : { from }) }, "own");

it("says what a call does and to which id, as the tool reads its arguments", () => {
	assert.deepEqual(said(MESSAGES, SEND, { session: "s1", message: "Hi" }), {
		act: "send",
		target: { workspace: "s1" },
	});
	assert.deepEqual(said(MESSAGES, SEND, { session: "s1", message: "Hi", steer: true }), {
		act: "steer",
		target: { workspace: "s1" },
	});
	assert.deepEqual(said(PLACES, place("rename"), { name: "New" }), {
		act: "rename",
		target: { workspace: "own" },
		name: "New",
	});
	assert.deepEqual(said(PLACES, place("remove"), { thing: "t1" }), {
		act: "remove",
		target: { workspace: "own", thing: "t1" },
	});
	// A move finds the place of a thing by itself.
	assert.deepEqual(said(PLACES, place("move"), { thing: "t1", to: "p2" }), {
		act: "move",
		target: { thing: "t1" },
		to: { workspace: "p2" },
	});
	assert.deepEqual(said("pi.control.tools", "pi__control__plugins__switch", { plugins: ["a.b", "c.d"], on: false }), {
		act: "turnOff",
		plugins: ["a.b", "c.d"],
	});
});

it("says nothing of a call it doesn't know for sure", () => {
	const args = { session: "s1", message: "Hi" };
	assert.equal(said("acme.odd.agent", SEND, args), undefined, "another plugin's tool of that name");
	assert.equal(said(undefined, SEND, args), undefined, "nobody said whose it is");
	assert.equal(said(MESSAGES, SEND, { ...args, all: true }), undefined, "an argument it was never told of");
	assert.equal(said(MESSAGES, SEND, { message: "Hi" }), undefined, "no target");
	assert.equal(said(PLACES, place("remove"), {}), undefined);
	assert.equal(said(PLACES, "constructor", {}), undefined);
	assert.equal(said("pi.tools.coding", "bash", { command: "ls" }), undefined);
});

it("reads the id the tool gets out of what is shown, marks and all", () => {
	for (const session of ["s\u200e1", "s\\u{200e}1", 's"\\', "s\u{e0041}"])
		assert.deepEqual(said(MESSAGES, SEND, { session, message: "x" }), {
			act: "send",
			target: { workspace: session },
		});
});

it("shows a name without what hides, turns round or stretches it", () => {
	assert.equal(shownName("Shop\u202egnp.\u2066x\u0007\n\tY\u200b"), "Shopgnp.x Y");
	assert.equal(shownName("\u3164\u2800 \u200d"), "");
	assert.equal(shownName("Tiếng Việt 👩‍💻"), "Tiếng Việt 👩‍💻");
	assert.equal([...shownName(`a${"\u0301".repeat(50)}b`).normalize("NFD")].length, 5);
	const long = shownName(`Shop ${"x".repeat(400)} the end`);
	assert.ok([...long].length <= 60 && long.startsWith("Shop x") && long.includes("…") && long.endsWith("the end"));
});

it("finds names that a person could take for one another", () => {
	for (const [one, two] of [
		["Shop", "shop "],
		["Shop", "Sh\u043ep"],
		["Shop", "Sh\u200dop"],
		["Shop", "Sh0p"],
		["Bán hàng", "Bàn hàng"],
		["Fix the cart", "Fix the card"],
		["Fix 12", "Fix 13"],
		[`A${"x".repeat(100)}1${"x".repeat(100)}`, `A${"x".repeat(100)}22${"x".repeat(99)}`],
	] as const)
		assert.equal(areAlike(one, two), true, `${one} / ${two}`);
	for (const [one, two] of [
		["Shop", "Office"],
		["Fix the cart", "Fix the checkout"],
		["AB", "AC"],
		["!!!", "???"],
	] as const)
		assert.equal(areAlike(one, two), false, `${one} / ${two}`);
});
