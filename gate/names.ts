// Names somebody chose, as a person who is about to say yes may trust them.
import { titled } from "../src/words.ts";

const LONGEST = 60;
const START = 40;

/** On one line, with nothing that hides, turns round or stretches it; a long one keeps its start and its end. */
export function shownName(name: string): string {
	const seen = titled(
		// The joiners and the emoji's variation mark stay; a letter keeps the marks a language needs.
		name
			.replace(/(?!\u200c|\u200d|\ufe0f)\p{Default_Ignorable_Code_Point}/gu, "")
			.replace(/\u2800/gu, " ")
			.normalize("NFD")
			.replace(/(\p{M}{3})\p{M}+/gu, "$1")
			.normalize("NFC"),
	);
	const signs = [...seen];
	if (signs.length <= LONGEST) return seen;
	return `${signs.slice(0, START).join("")}…${signs.slice(START - LONGEST + 1).join("")}`;
}

/** Letters that look like a Latin one, by it. */
const LOOKS = Object.entries({
	...{ a: "аα", b: "вβ", c: "с", d: "ԁđ", e: "еε", h: "нһ", k: "кκ", l: "iı1ӏіιł", m: "м", n: "ո" },
	...{ o: "0оοσ", p: "рρ", s: "ѕ", t: "тτ", u: "υս", v: "ѵν", w: "ԝω", x: "хχ", y: "уү", j: "ј" },
}).flatMap(([latin, others]) => [...others].map((other) => [other, latin] as const));
const LATIN: ReadonlyMap<string, string> = new Map(LOOKS);

/** What is left of a name for the eye: no case, marks, spaces or signs, and each letter as the Latin one it looks like. */
const seenAs = (name: string): string[] =>
	[...name.normalize("NFKD").toLowerCase()]
		.filter((sign) => /[\p{L}\p{N}]/u.test(sign))
		.map((sign) => LATIN.get(sign) ?? sign);

/** Whether one sign more, less or other makes `one` into `two`. */
function isNear(one: string[], two: string[]): boolean {
	const [short, long] = one.length <= two.length ? [one, two] : [two, one];
	if (long.length - short.length > 1) return false;
	const from = long.findIndex((sign, i) => sign !== short[i]);
	if (from === -1) return true;
	const rest = short.slice(short.length === long.length ? from + 1 : from);
	return long.slice(from + 1).join("") === rest.join("");
}

/** The shortest name in which one other sign still counts as the same to a quick eye. */
const NEAR = 4;

export function areAlike(one: string, two: string): boolean {
	if (shownName(one) === shownName(two)) return true;
	const [a, b] = [seenAs(one), seenAs(two)];
	if (a.length === 0 || b.length === 0) return false;
	return a.join("") === b.join("") || (Math.min(a.length, b.length) >= NEAR && isNear(a, b));
}
