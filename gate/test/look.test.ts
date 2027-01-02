import assert from "node:assert/strict";
import { it } from "node:test";
import { OLDER_COORDINATOR } from "../../src/older.ts";
import { coordinatorText } from "../../src/prompt.ts";
import { LOOK_AT } from "../contract.ts";
import { commandOf } from "../look.ts";

const HOSTILE = [
	...["-", "--output=/tmp/x", "-O/tmp/x", " main", "main --output=x", "main\n--output=x", "main\0", ":(top)x"],
	...["$(id)", "`id`", "main;id", "main|id", "main&id", "main>x", "^main", "../x"],
];

it("takes no ref that could be an option, a second argument, a shell's or another repository's", () => {
	for (const what of LOOK_AT)
		for (const ref of HOSTILE) assert.ok("why" in commandOf(what, ref), `${what} took ${JSON.stringify(ref)}`);
	// To git it is no address.
	for (const what of ["pull-requests", "runs", "checks"] as const)
		assert.ok("why" in commandOf(what, "https://github.com/a/b/pull/1"));
});

it("gives a ref as one argument that ends the options", () => {
	for (const ref of ["main", "main..fix/cart", "HEAD~2", "v1.0^{commit}", "a1b2c3", "tính-năng", "main:src/a.ts"]) {
		const command = commandOf("show", ref) as string[];
		assert.deepEqual(command.slice(-3), ["--end-of-options", ref, "--"]);
	}
	assert.deepEqual(commandOf("runs", "fix/cart"), [...(commandOf("runs") as string[]), "--branch=fix/cart"]);
	assert.equal((commandOf("runs", "12") as string[])[2], "view");
});

it("tells a worker of an older version, which can't ask for the rest, that there is some", () => {
	for (const version of [7, 8, 9] as const) {
		const { result } = OLDER_COORDINATOR[version].methods.lookAt;
		assert.deepEqual(result({ ok: "yes", text: "a", next: 1 }), { ok: "yes", text: "a\n[cut]" });
		assert.deepEqual(result({ ok: "yes", text: "a" }), { ok: "yes", text: "a" });
	}
	const { lookAt } = OLDER_COORDINATOR[10].methods;
	assert.ok(!("result" in lookAt), "the last one can ask for it");
});

it("asks for the commit a pull request stands at, of one and of all", () => {
	for (const ref of [undefined, "12"])
		assert.match((commandOf("pull-requests", ref) as string[]).join(" "), /headRefOid/);
});

it("asks for what a command needs and refuses what it doesn't take", () => {
	assert.ok("why" in commandOf("status", "main"));
	assert.ok("why" in commandOf("checks"));
	assert.ok("why" in commandOf("pull-requests", "main"));
	for (const ref of ["main", "0", "1.5", "12#x", "12 --jq=.", "acme/shop#12", "@/etc/hosts"])
		assert.ok("why" in commandOf("review-threads", ref), ref);
});

it("asks GitHub for review threads with a fixed query, of which a caller gives the number alone", () => {
	const [all, one, other] = [undefined, "12", "13"].map((ref) => commandOf("review-threads", ref) as string[]);
	for (const command of [all!, one!]) {
		assert.deepEqual(command.slice(0, 4), ["gh", "api", "graphql", "--hostname=github.com"]);
		const queries = command.filter((part) => part.startsWith("--raw-field=query="));
		assert.match(queries.join("\n"), /^--raw-field=query=query\(/);
		assert.doesNotMatch(command.join("\n"), /mutation/);
	}
	assert.deepEqual(
		one!.map((part) => (part === "--field=number=12" ? "--field=number=13" : part)),
		other,
	);
});

it("tells a coordinator to read a repository and its reviews with look_at before it thinks of bash", () => {
	const text = coordinatorText(
		{ name: "Goat", paused: false, memory: { rev: 0, entries: [] }, profile: { role: "", soul: "" } } as never,
		0,
	);
	const told = text.indexOf("review threads");
	assert.ok(told > text.indexOf("look_at") && told < text.indexOf("bash"), text.slice(0, 600));
});
