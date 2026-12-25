// What of an answer is spoken.
import type { Settings } from "../contract.ts";

export type Language = Settings["voice"]["language"];
/** About half a minute of speech. */
export const SPOKEN_MAX = 400;

/** The first sentences of an answer, without code, tables, addresses and Markdown's marks; empty when nothing is left. */
export function spoken(markdown: string, language: Language): string {
	const text = markdown
		// A fence never closed runs to the end.
		.replace(/^[ \t]*(`{3,}|~{3,})[^\n]*(\n[\s\S]*?)??(\n[ \t]*\1[`~]*[ \t]*$|(?![\s\S]))/gm, "")
		.replace(/^[ \t]*\|.*$/gm, "")
		.replace(/!\[[^\]]*\]\([^)]*\)/g, "")
		.replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
		.replace(/<\/?[a-z][^>]*>/gi, "")
		.replace(/https?:\/\/\S+/g, "")
		.replace(/^[ \t]*(#{1,6}|>|[-*+]|\d+[.)])[ \t]+/gm, "")
		// Double square brackets are commands to macOS's `say`.
		.replace(/\[\[|\]\]|[`*]|__|~~|[\p{Cc}--\n]/gv, " ")
		.replace(/[ \t]+/g, " ")
		.replace(/ ?\n\s*/g, "\n")
		.trim();
	let first = "";
	for (const { segment } of new Intl.Segmenter(language, { granularity: "sentence" }).segment(text)) {
		if (first.length + segment.trimEnd().length > SPOKEN_MAX) {
			if (first === "") first = segment.slice(0, SPOKEN_MAX).replace(/\s+\S*$/, "");
			break;
		}
		first += segment;
	}
	return first.trim();
}
