import assert from "node:assert/strict";
import { it } from "node:test";
import { OLDER_COORDINATOR } from "../../src/older.ts";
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
});

it("asks for the commit a pull request stands at, of one and of all", () => {
	for (const ref of [undefined, "12"])
		assert.match((commandOf("pull-requests", ref) as string[]).join(" "), /headRefOid/);
});

it("asks for what a command needs and refuses what it doesn't take", () => {
	assert.ok("why" in commandOf("status", "main"));
	assert.ok("why" in commandOf("checks"));
	assert.ok("why" in commandOf("pull-requests", "main"));
});
