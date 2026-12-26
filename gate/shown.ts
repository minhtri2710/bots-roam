// A held call's arguments as text for a person, and back.

/** The arguments as a person reads them, whole: what would hide or turn round text is written out. */
export const shownOf = (args: unknown): string =>
	JSON.stringify(args, null, 2).replace(
		/[\p{Cf}\p{Zl}\p{Zp}]/gu,
		(mark) => `\\u{${mark.codePointAt(0)!.toString(16)}}`,
	);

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
