// Text people and agents wrote, as an agent may read it: in the prompt and in the tools' answers alike.

/** Every control character but the tab counts as a line end, and so do Unicode's own: a model may take any for one. */
const LINE_END = /\r\n|[^\P{Cc}\t]|[\u2028\u2029]/gu;

const plain = (text: string): string => text.replace(LINE_END, "\n").replaceAll("<", "&lt;");
/** `text` with plain line ends, and with tags that stay readable but open and close nothing. */
export const quoted = (text: string): string => plain(text).trim();

/** The same on one line, so that it can't pass for a heading or for another entry. */
export const line = (text: string): string => quoted(text).replace(/\s*\n\s*/g, " / ");

/** What an agent wrote after reading `quoted` text, with the tags it stands for. */
export const unquoted = (text: string): string => text.replaceAll("&lt;", "<");

/** What `text` says, whoever wrote it: as a person did, as an agent reads it, on one line or on more. */
export const bare = (text: string): string =>
	unquoted(text)
		.replace(LINE_END, "\n")
		.replace(/\s+\/\s+|\s+/g, " ")
		.trim();

/** `text` that is nobody's word to the reader, with no line that could pass for one of ours. */
export const block = (text: string, max = Number.POSITIVE_INFINITY): string => {
	const all = quoted(text);
	const cut = all.length > max ? `${all.slice(0, max)} [cut]` : all;
	return cut.replace(/^/gm, "> ");
};

/** The same of a file's text or a part of one, whose spaces and empty lines at either end count too. */
export const blockOfFile = (text: string): string => plain(text).replace(/\n$/, "").replace(/^/gm, "> ");

/** `text` as a title: one line, without marks that hide or turn round what it says; empty when it shows nothing. */
export function titled(text: string): string {
	// The two joiners stay: letters and emoji need them.
	const seen = text
		.replace(/(?![\u200c\u200d])\p{Cf}/gu, "")
		.replace(/[\s\p{Cc}]+/gu, " ")
		.trim();
	return /[^\p{C}\p{Z}]/u.test(seen) ? seen : "";
}

/** `text` as a person who allows it reads it: what would hide or turn round text is written out. */
export const written = (text: string): string =>
	text.replace(
		/(?![\n\t])[\p{Cc}\p{Cf}\p{Zl}\p{Zp}\p{Default_Ignorable_Code_Point}]/gu,
		(mark) => `\\u{${mark.codePointAt(0)!.toString(16)}}`,
	);

/** `value` with every text in it quoted: a tool's answer. */
export function quotedAll<T>(value: T): T {
	if (typeof value === "string") return quoted(value) as T;
	if (Array.isArray(value)) return value.map(quotedAll) as T;
	if (typeof value !== "object" || value === null) return value;
	return Object.fromEntries(Object.entries(value).map(([key, one]) => [key, quotedAll(one)])) as T;
}
