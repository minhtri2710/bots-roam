// Text people and agents wrote, as an agent may read it: in the prompt and in the tools' answers alike.

/** Every control character but the tab counts as a line end, and so do Unicode's own: a model may take any for one. */
const LINE_END = /\r\n|[^\P{Cc}\t]|[\u2028\u2029]/gu;

/** `text` with plain line ends, and with tags that stay readable but open and close nothing. */
export const quoted = (text: string): string => text.replace(LINE_END, "\n").replaceAll("<", "&lt;").trim();

/** The same on one line, so that it can't pass for a heading or for another entry. */
export const line = (text: string): string => quoted(text).replace(/\s*\n\s*/g, " / ");

/** `value` with every text in it quoted: a tool's answer. */
export function quotedAll<T>(value: T): T {
	if (typeof value === "string") return quoted(value) as T;
	if (Array.isArray(value)) return value.map(quotedAll) as T;
	if (typeof value !== "object" || value === null) return value;
	return Object.fromEntries(Object.entries(value).map(([key, one]) => [key, quotedAll(one)])) as T;
}
