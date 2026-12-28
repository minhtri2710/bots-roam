// A held call's arguments as text for a person, and back.
import { written } from "../src/words.ts";

/** The arguments as a person reads them, whole: what would hide or turn round text is written out. */
export const shownOf = (args: unknown): string => written(JSON.stringify(args, null, 2));

const START_LINES = 4;
const START_LETTERS = 240;
/** The start of a held call's arguments, for a card in the chat. */
export function startOf(shown: string): { text: string; isCut: boolean } {
	const all = written(shown);
	const lines = all.split("\n").slice(0, START_LINES).join("\n");
	const text = [...lines].slice(0, START_LETTERS).join("");
	return { text, isCut: text !== all };
}

/** The arguments `shownOf` showed; undefined for a text that isn't one of its. */
export function argumentsOf(shown: string): Record<string, unknown> | undefined {
	// Every escape is taken whole, so that a backslash somebody wrote is never the start of one.
	const text = shown.replace(/\\(?:u\{([0-9a-f]{1,6})\}|[\s\S])/g, (all, mark?: string) =>
		mark === undefined ? all : String.fromCodePoint(Number.parseInt(mark, 16)),
	);
	try {
		const args: unknown = JSON.parse(text);
		return typeof args === "object" && args !== null && !Array.isArray(args)
			? (args as Record<string, unknown>)
			: undefined;
	} catch {
		return undefined;
	}
}
