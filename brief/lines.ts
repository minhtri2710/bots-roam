// What a brief lists, pure: others' words made safe to show, and the looks' changes taken apart into what a page says in
// the reader's language.
import type { WorkspaceId } from "@earendil-works/pi-roam/v1";
import type { Change } from "../looks/seen.ts";
import { titled, unquoted } from "../src/words.ts";
import type { Brief, HeldLine } from "./contract.ts";

const TITLE_MAX = 120;
/** How many of a kind a brief lists; the looks' changes aren't told again, so there are more of those. */
export const LISTED = 5;
export const HELD_LISTED = 10;
const REFS_NAMED = 3;

/** Somebody else's words on one line, short, and unable to end the quotes they are shown in. */
export function shown(text: string): string {
	const all = titled(unquoted(text)).replace(/["\u201c\u201d]/g, "'");
	return [...all].length > TITLE_MAX ? `${[...all].slice(0, TITLE_MAX).join("")}…` : all;
}

const NONE = { number: 0, title: "", about: "", url: "", more: 0 };

/** `text` is what `looks/seen.ts` wrote for an agent: every name in it is in double quotes, and has none itself. */
function lineOf(project: string, { item, text, url }: Change): HeldLine {
	const [title = "", about = ""] = [...text.matchAll(/"([^"]*)"/g)].map(([, name]) => shown(name!));
	const [, kind, digits] = /^(pull|review|changes|run):(\d+)/.exec(item) ?? [];
	const number = Number(digits ?? 0);
	const line = { ...NONE, project, number, title, about, url };
	if (kind === "pull") return { ...line, kind, about: /(opened|merged|closed)$/.exec(text)?.[1] ?? "" };
	if (kind === "review" || kind === "changes") return { ...line, kind };
	if (kind === "run") return { ...line, kind, number: Number(/ #(\d+)$/.exec(text)?.[1] ?? 0) };
	return { ...line, kind: "other", title: shown(text), about: "" };
}

type News = { project: WorkspaceId; name: string; held: readonly Change[] };
/** One line for each change, what is worth a wake first, and one for all branches and tags of a project. */
export function heldLines(news: readonly News[]): HeldLine[] {
	const lines: { worth: boolean; line: HeldLine }[] = [];
	for (const { name, held } of news) {
		const project = shown(name);
		const refs = held.filter(({ item }) => item.startsWith("refs/"));
		for (const change of held)
			if (!refs.includes(change)) lines.push({ worth: change.worth, line: lineOf(project, change) });
		if (refs.length === 0) continue;
		const title = refs
			.slice(0, REFS_NAMED)
			.map(({ text }) => `“${shown(text)}”`)
			.join(", ");
		const line = { ...NONE, project, kind: "refs" as const, title, more: Math.max(0, refs.length - REFS_NAMED) };
		lines.push({ worth: false, line });
	}
	return [...lines.filter(({ worth }) => worth), ...lines.filter(({ worth }) => !worth)].map(({ line }) => line);
}

type Lists = Pick<Brief, "needs" | "done" | "working" | "held">;
/** The first of each, and how many more there are; null when there is nothing to say. */
export function listed({ needs, done, working, held }: Lists): (Lists & Pick<Brief, "more">) | null {
	if (needs.length + done.length + working.length + held.length === 0) return null;
	const over = (all: readonly unknown[], most: number) => Math.max(0, all.length - most);
	return {
		needs: needs.slice(0, LISTED),
		done: done.slice(0, LISTED),
		working: working.slice(0, LISTED),
		held: held.slice(0, HELD_LISTED),
		more: {
			needs: over(needs, LISTED),
			done: over(done, LISTED),
			working: over(working, LISTED),
			held: over(held, HELD_LISTED),
		},
	};
}
