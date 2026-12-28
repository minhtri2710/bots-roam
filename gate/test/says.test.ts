// What a held call is said to do, and how a name somebody chose is shown.
import assert from "node:assert/strict";
import { it } from "node:test";
import { SUBAGENTS_OWN } from "../contract.ts";
import { areAlike, newName, shownName } from "../names.ts";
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
});

it("tells the tools apart, each by what it does", () => {
	const target = { workspace: "s1" };
	const stop = "pi__agent_to_agent__messages__stop";
	assert.deepEqual(said(MESSAGES, stop, { session: "s1" }), { act: "stop", target });
	for (const act of ["archive", "restore", "remove"])
		assert.deepEqual(said(PLACES, place(act), { workspace: "s1" }), { act, target });
	const away = { project: "s1", name: "Shop", inside: ["Cart"] };
	assert.deepEqual(said("beowulf.bots.coordinator", "beowulf__bots__coordinator__remove_project", away), {
		act: "takeAway",
		target,
	});
	const session = { workspace: "s1", name: "New" };
	assert.deepEqual(said("pi.sessions.session", "pi__sessions__session__make", session), {
		...{ act: "makeSession", target, name: "New", also: [] },
	});
	const project = { ...session, folder: "/x", private: true };
	assert.deepEqual(said("pi.coding.project", "pi__coding__project__make", project), {
		...{ act: "makeProject", target, name: "New", shared: false, also: ["location"] },
	});
});

it("says which settings change, and whose", () => {
	const configure = (args: unknown) => said("pi.sessions.session", "pi__sessions__session__configure", args);
	assert.deepEqual(configure({ thinking: "low" }), {
		...{ act: "configure", target: { workspace: "own" }, also: ["thinking"] },
	});
	assert.deepEqual(configure({ session: "s1", name: "New", shared: true, model: null, location: null }), {
		...{ act: "configure", target: { workspace: "s1" }, name: "New", shared: true, also: ["model", "location"] },
	});
	assert.equal(configure({ session: "s1" }), undefined, "it changes nothing");
});

it("says that a subagent changes its own settings, and nothing where it asks for more", () => {
	const configure = (args: unknown) => said(SUBAGENTS_OWN, "pi__sessions__session__configure", args);
	const own = { act: "configureOwn", target: { workspace: "own" } };
	assert.deepEqual(configure({ thinking: "low" }), { ...own, also: ["thinking"] });
	assert.deepEqual(configure({ session: "own", model: null }), { ...own, also: ["model"] });
	for (const more of [{ session: "s1" }, { name: "New" }, { shared: true }, { opensWith: null }])
		assert.equal(configure({ thinking: "low", ...more }), undefined, "Pi refuses it");
	assert.equal(configure({}), undefined, "it changes nothing");
});

it("names each plugin once, and says when others are left as they are", () => {
	const change = (args: unknown) => said("pi.control.tools", "pi__control__plugins__switch", args);
	assert.deepEqual(change({ plugins: ["a.b", "c.d", "a.b"], on: false }), {
		...{ act: "turnOff", plugins: ["a.b", "c.d"], isAlone: false },
	});
	assert.deepEqual(change({ plugins: ["a.b"], on: true, others: "leave" }), {
		...{ act: "turnOn", plugins: ["a.b"], isAlone: true },
	});
	assert.equal(change({}), undefined);
});

it("writes out every sign of a new name that doesn't plainly show", () => {
	const seen = (name: string) =>
		newName(name)
			.map(({ text, isHidden }) => (isHidden ? `[${text}]` : text))
			.join("");
	for (const plain of [
		"Write the news",
		"Tiếng Việt",
		"Tiếng Việt".normalize("NFD"),
		"👩‍💻 ❤️ 1️⃣",
		"”. “(x) <b>",
		"日本語",
	])
		assert.equal(seen(plain), plain);
	assert.equal(seen("\ue0000\ue001"), "[U+E000]0[U+E001]");
	assert.equal(seen("Safe\u202egnp\u200b"), "Safe[U+202E]gnp[U+200B]");
	assert.equal(seen(" a  b\tc\u00a0d "), "[U+0020]a[U+0020][U+0020]b[U+0009]c[U+00A0]d[U+0020]");
	assert.equal(seen("\u3164\u2800\u{e0041}\ufe0f"), "[U+3164][U+2800][U+E0041][U+FE0F]");
	assert.equal(seen(`a${"\u0301".repeat(5)}`), `a${"\u0301".repeat(3)}[U+0301][U+0301]`);
	assert.equal(seen("\u0301a"), "[U+0301]a");
	assert.equal(seen("x".repeat(200)), "x".repeat(200), "nothing of it is cut");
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
	assert.equal(shownName("Safe\ue0007\ue001 name"), "Safe\ufffd7\ufffd name");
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
		// Greek capitals, of which the small letters look like others or like none.
		["HOME", "\u0397\u039f\u039c\u0395"],
		["ZANY", "\u0396\u0391\u039d\u03a5"],
		["BIT", "\u0392\u0399\u03a4"],
		["KPX", "\u039a\u03a1\u03a7"],
		["\u039d\u03a5", "\u03bd\u03c5"],
		["BOX", "\u0412\u041e\u0425"],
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
