import assert from "node:assert/strict";
import { it } from "node:test";
import { isHarmlessSend } from "../web.ts";

const TOOLS = "beowulf.search.tools";
const LOOKUP = "beowulf.search.lookup";
const PAID = "beowulf.search.paid";
const passes = (from: string, verb: string, args: object) =>
	isHarmlessSend({ name: `${from.replaceAll(".", "__")}__${verb}`, arguments: args }, from);
const KEY = `ghp_${"a1B2c3D4e5F6".repeat(3)}`;

it("lets a search and a public page through", () => {
	assert.ok(passes(TOOLS, "search", { query: "node 26 release notes", limit: 3, sites: ["nodejs.org"] }));
	for (const url of [
		"https://nodejs.org/en/blog?page=2",
		"http://example.com/a%20b",
		"https://8.8.8.8/",
		"https://[2606:4700::1]/",
	])
		assert.ok(passes(TOOLS, "read", { url, offset: 10 }), url);
	assert.ok(passes(LOOKUP, "code", { query: "useEffect cleanup" }));
	assert.ok(passes(LOOKUP, "docs", { library: "react", topic: "hooks" }));
	assert.ok(passes(LOOKUP, "repo", { repo: "a/b", question: "How are tokens counted?" }));
});

it("asks where a secret would go out, however it is written", () => {
	for (const text of [KEY, `key ${KEY}`, encodeURIComponent(`password: hunter2X9`), "password: hunter2X9"]) {
		assert.equal(passes(TOOLS, "search", { query: text }), false, text);
		assert.equal(passes(TOOLS, "search", { query: "x", sites: [text] }), false, text);
		assert.equal(passes(LOOKUP, "docs", { library: "x", topic: text }), false, text);
		assert.equal(passes(TOOLS, "read", { url: `https://example.com/?q=${encodeURIComponent(text)}` }), false, text);
	}
	assert.equal(
		passes(TOOLS, "read", {
			url: `https://example.com/${encodeURIComponent(encodeURIComponent(KEY.replace("_", "%5F")))}`,
		}),
		false,
	);
	const hidden = [...KEY].map((letter) => `%${letter.charCodeAt(0).toString(16)}`).join("");
	for (const url of [
		`https://example.com/?q=${hidden}&y=%`,
		`https://example.com/%zz/${KEY.replace("_", "%5F")}`,
		`https://example.com/%ff${hidden}`,
		`https://example.com/${KEY.slice(0, 9)}\n${KEY.slice(9)}`,
	])
		assert.equal(passes(TOOLS, "read", { url }), false, url);
	assert.equal(passes(TOOLS, "search", { query: `100% ${encodeURIComponent("password: hunter2X9")}` }), false);
	assert.equal(passes(TOOLS, "search", { query: "x", sites: [KEY.slice(0, 9), KEY.slice(9)] }), false, "in two parts");
	assert.equal(passes(LOOKUP, "docs", { library: "password:", topic: "hunter2X9" }), false, "in two arguments");
	assert.equal(passes(TOOLS, "search", { query: "a ".repeat(1_001) }), false, "a whole text");
});

it("asks for an address that may set something off", () => {
	for (const path of [
		"topic/publish?message=x",
		"job/a/build",
		"v1/integrations/deploy/prj_a/b",
		"%68ooks/a",
		"webhook",
	])
		assert.equal(passes(TOOLS, "read", { url: `https://example.com/${path}` }), false, path);
});

it("asks for an address in here", () => {
	for (const url of [
		...[
			"http://localhost:3000",
			"http://app.localhost",
			"http://127.0.0.1",
			"http://2130706433",
			"http://0x7f.1",
			"http://127.1",
		],
		...[
			"http://0.0.0.0",
			"http://10.0.0.1",
			"http://192.168.1.1",
			"http://172.16.0.1",
			"http://169.254.169.254/latest",
		],
		...[
			"http://100.100.1.1",
			"http://[::1]",
			"http://[fd00::1]",
			"http://[::ffff:127.0.0.1]",
			"http://router",
			"http://nas.local",
		],
		...[
			"http://a.internal",
			"http://localhost.",
			"http://a.home.arpa",
			"http://１27.0.0.1",
			"file:///etc/passwd",
			"ftp://example.com",
		],
		...["https://ann:x@example.com", "example.com", "", "ssh://example.com"],
	])
		assert.equal(passes(TOOLS, "read", { url }), false, url);
	assert.equal(passes(TOOLS, "read", {}), false);
});

it("asks for what costs money, and for what it doesn't know", () => {
	for (const verb of ["scrape", "crawl", "stored"])
		assert.equal(passes(PAID, verb, { url: "https://example.com" }), false);
	// As Web search 0.3.0 brings them.
	assert.equal(
		isHarmlessSend({ name: "beowulf__search__paid__scrape", arguments: { url: "https://example.com" } }, TOOLS),
		false,
	);
	assert.ok(passes(TOOLS, "docs", { library: "react", topic: "hooks" }));
	for (const verb of ["make", "switch"]) assert.equal(passes(TOOLS, verb, { thing: "x" }), false);
	assert.equal(passes(TOOLS, "search", { query: "x", deep: true }), false);
	assert.equal(passes(TOOLS, "search", { query: "x", more: "y" }), false);
	assert.equal(
		isHarmlessSend({ name: "beowulf__search__tools__search", arguments: { query: "x" } }, "acme.odd"),
		false,
	);
});
