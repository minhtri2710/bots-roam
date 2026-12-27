// What the live mode reads aloud, and whether what it hears is that.
import { type Language, spoken } from "./text.ts";

/** The sentences of an answer that may be read now; a longer answer only adds to them. `done`: it is finished. */
export function ready(answer: string, language: Language, done: boolean): string[] {
	const sentences: string[] = [];
	// A line that has only its mark yet, as of a list, would be a sentence now and none later.
	const written = done ? answer : answer.replace(/\n[^\p{L}\p{N}\n]*$/u, "\n");
	for (const line of spoken(written, language)
		.replace(/ +([.,!?;:])/g, "$1")
		.split("\n"))
		for (const { segment } of new Intl.Segmenter(language, { granularity: "sentence" }).segment(line))
			if (segment.trim() !== "") sentences.push(segment.trim());
	return done ? sentences : sentences.slice(0, -1);
}

const wordsOf = (text: string): readonly string[] =>
	text
		.normalize("NFC")
		.toLowerCase()
		.match(/[\p{L}\p{N}]+/gu) ?? [];
const pairsOf = (words: readonly string[]) => words.slice(1).map((word, at) => `${words[at]} ${word}`);
/** From this share of its word pairs on, what was heard is what was read. */
const ECHO = 0.5;

/** Whose words `heard` are, while `read` is or was just read aloud. Only "mine" may be sent. */
export function whose(heard: string, read: string): "mine" | "echo" | "unsure" {
	const words = wordsOf(heard);
	if (words.length === 0) return "echo";
	const readWords = wordsOf(read);
	if (words.length < 3) return words.some((word) => readWords.includes(word)) ? "unsure" : "mine";
	const readPairs = new Set(pairsOf(readWords));
	const pairs = pairsOf(words);
	const shared = pairs.filter((pair) => readPairs.has(pair)).length;
	if (shared === 0) return "mine";
	return shared / pairs.length >= ECHO ? "echo" : "unsure";
}
