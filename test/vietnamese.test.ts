// Every text of the pages is in Vietnamese too, and shows the same values as the English one. Reads each messages.ts there
// is, so one that comes later is checked as well.
import assert from "node:assert/strict";
import { globSync } from "node:fs";
import { it } from "node:test";
import { fileURLToPath } from "node:url";

type Text = string | ((...args: (string | number)[]) => string);
type Translated = { readonly namespace: string; readonly locale: string; readonly messages: Record<string, Text> };
const ROOT = fileURLToPath(new URL("../", import.meta.url));
const FILES = globSync(["messages.ts", "*/messages.ts"], { cwd: ROOT }).sort();
/** Two values of each kind: what a text shows of one changes with it. */
const PAIRS = [
	["old-macos", "Goat"],
	[1_700_000_000_000, 1_800_000_000_061],
] as const;

const said = (text: Text, args: (string | number)[]): string | undefined => {
	try {
		const says = typeof text === "string" ? text : text(...args);
		// A word where a number belongs.
		return says.includes("NaN") ? undefined : says;
	} catch {
		// This kind of value isn't what it takes.
		return undefined;
	}
};
/** Which of its values a text shows, for each choice of kinds that both texts take. */
function shown(en: Text, vi: Text): { en: string; vi: string }[] {
	const count = typeof en === "string" ? 0 : en.length;
	const found: { en: string; vi: string }[] = [];
	for (let kinds = 0; kinds < 2 ** count; kinds++) {
		const pairs = Array.from({ length: count }, (_one, at) => PAIRS[(kinds >> at) & 1]!);
		const first: (string | number)[] = pairs.map(([value]) => value);
		const marks = [en, vi].map((text) => {
			const before = said(text, first);
			if (before === undefined) return undefined;
			const after = pairs.map(([, value], at) => said(text, first.with(at, value)));
			return after.includes(undefined) ? undefined : after.map((one) => (one === before ? "-" : "x")).join("");
		});
		if (marks[0] !== undefined && marks[1] !== undefined) found.push({ en: marks[0], vi: marks[1] });
	}
	return found;
}

for (const file of FILES)
	it(`has all of ${file} in Vietnamese, with the same values`, async () => {
		const { messages, vietnamese } = (await import(`../${file}`)) as {
			messages: { readonly translations: readonly Translated[] };
			vietnamese?: Translated;
		};
		const all = [...messages.translations, ...(vietnamese === undefined ? [] : [vietnamese])];
		const [en, vi] = ["en", "vi"].map((locale) => all.find((one) => one.locale === locale)?.messages ?? {}) as [
			Translated["messages"],
			Translated["messages"],
		];
		assert.ok(Object.keys(en).length > 0);
		assert.deepEqual(Object.keys(vi).sort(), Object.keys(en).sort());
		for (const [key, text] of Object.entries(en)) {
			const other = vi[key]!;
			assert.equal(typeof other, typeof text, key);
			if (typeof other === "string") assert.notEqual(other.trim(), "", key);
			const values = shown(text, other);
			assert.ok(values.length > 0, `${key} takes other values`);
			for (const one of values) assert.equal(one.vi, one.en, `${key} shows other values`);
		}
	});

it("finds every catalog of the page", () => {
	assert.ok(FILES.length >= 10, FILES.join(" "));
});
