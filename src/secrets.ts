// What no memory keeps: one list for what is written into one and for what a dream reads and answers. It knows forms and the
// words before a value, so a password of plain words in a sentence passes.

export type SecretKind = "privateKey" | "key" | "password" | "code" | "card" | "signIn";
type Found = { readonly kind: SecretKind; readonly from: number; readonly to: number };

const PRIVATE_KEY =
	/-----BEGIN [A-Z ]*PRIVATE KEY(?: BLOCK)?-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY(?: BLOCK)?-----|$)|\bAGE-SECRET-KEY-1[A-Z\d]{20,}/g;
/** Keys of a well-known form, and addresses that are one. */
const KEYS = new RegExp(
	[
		/\bsk-(?=[\w-]{0,200}\d)[\w-]{16,}/,
		/\b[rs]k_(?:live|test)_\w{16,}/,
		/\bgh[pousr]_\w{20,}|\bgithub_pat_\w{20,}|\bglpat-[\w-]{16,}/,
		/\bxox[a-z]-[\w-]{10,}|\bxapp-[\w-]{20,}|\bhooks\.slack\.com\/services\/[\w/]{20,}/,
		/\bA[KS]IA[A-Z\d]{16}|\bAIza[\w-]{30,}|\bya29\.[\w-]{20,}|\bGOCSPX-[\w-]{20,}/,
		/\bnpm_\w{30,}|\bhf_\w{30,}|\bpypi-[\w-]{40,}|\bdop_v1_\w{40,}|\bSG\.[\w-]{16,}\.[\w-]{16,}/,
		/\beyJ[\w-]{10,2000}\.eyJ[\w-]{10,4000}\.[\w-]{10,}/,
		/\b\d{8,10}:AA[\w-]{33}/,
		/\bdiscord(?:app)?\.com\/api\/webhooks\/\d+\/[\w-]{20,}/,
		/\bprivate-[\da-f]{20,}(?=\/)/,
		/\bBearer (?=[\w.~+/-]{0,200}\d)[\w.~+/-]{16,}=*/,
	]
		.map(({ source }) => source)
		.join("|"),
	"g",
);

const PASSWORD =
	/(?<![\p{L}\d])(?:passwords?|passwd|pwd|passphrase|passcode|m[aậ]t kh[aẩ]u|(?:recovery|backup) codes?|mã khôi phục)(?![\p{L}\d])/giu;
const KEY_NAME =
	/(?<![\p{L}\d])(?:(?:api|access|secret|auth|client|refresh|bot|deploy)[\s_-]?(?:key|token|secret)|token|secret|kh(?:oá|óa) (?:api|bí mật))(?![\p{L}\d])/giu;
/** After such a word: up to ten others, what joins them to a value, and the value, in quotes or up to the next space. */
const VALUE =
	/^(_\w{1,30})?["'`”’*]{0,3}((?:\s+[^\s:=.;!?]{1,30}){0,10}?)(?:\s*([:=→]|=>|->)|\s+(?:is|are|was|là|la|thành)(?=[\s:])|['’]s(?=\s))(?:\s*(?:now|currently|still|again|(?:changed|set|reset) to|hiện là|bây giờ là|vẫn là)(?=[\s:]))?[\s:*]*(?:"([^"\n]{1,200})"|'([^'\n]{1,200})'|`([^`\n]{1,200})`|“([^”\n]{1,200})”|(\S{1,200}))/iu;
/** Right after the word, with nothing between: "password hunter2". */
const NEXT = /^\s+["'`“]?((?=\S{0,200}\d)(?=\S{0,200}\p{L})\S{6,200})/u;
/** Before the word: "hunter2 is the password". */
const BEFORE =
	/(?<!\S)(\S{4,200})\s+(?:is|was|as|là|làm)\s+(?:the|my|our|his|her|their|a)?\s*(?:[^\s:=.,;!?()]{1,30}\s+){0,2}?(?=(?:password|passcode|passphrase|mật khẩu)(?![\p{L}\d]))/giu;
const PASS =
	/(?<![\p{L}\d]|\btests?:?\s{1,3})(?:pass|mk|pw)\s*(?:[:=]|\s(?:[^\s:=.,;!?()]{1,30}\s+){0,3}?là\s)\s*(\S{1,200})/giu;

const MANAGER = /\b(?:1password|bitwarden|vaultwarden|keepass\w*|lastpass|dashlane|keychain|nordpass|vault)\b/i;
/** Said of a password or a code, these name something about it, not the value. */
const ABOUT =
	/(?<!\p{L})(?:manager|store|reset|policy|rules?|fields?|inputs?|forms?|page|hash\w*|file|length|minimum|min|max|rotation|expir\w*|changed?|prompt|checks?|validation|timeout|limit|port|endpoint|url|version|commit|sha|fix|format|type|độ dài|hết hạn|đổi)(?!\p{L})/iu;
const ORDINARY =
	/^(?:required|optional|none|null|undefined|empty|blank|unknown|string|text|boolean|true|false|hidden|changed|unchanged|same|wrong|missing|invalid|expired|weak|strong|ok|yes|no|n\/a|tbd|không|trống|chưa|(?:sha|md|argon|oauth|bcrypt|scrypt|pbkdf|base|utf)-?\d\w*)$/i;
/** It stands for a value kept elsewhere, or names a place. */
const POINTS =
	/^(?:[[<{*$%•…]|https?:\/\/|~?\.{0,2}\/|(?:process|env|config|os)\.|\S+@[\w-]+\.\w|[A-Z][A-Z\d]*(?:_[A-Z\d]+)+$|[\w.-]+\/\S*\.\w{1,5}$)|\(/;
const AMOUNT = /^\d{1,3}(?:\+|[-–]\d{1,3})?$/;

const trimmed = (text: string) => text.replace(/^["'`“(]+|["'`”),.;:!?]+$/gu, "");
const isPlain = (value: string) =>
	value === "" || ORDINARY.test(value) || POINTS.test(value) || AMOUNT.test(value) || MANAGER.test(value);
/** Whether a word is none a sentence would have there. */
const isOdd = (value: string) =>
	value.length >= 4 &&
	((/\d/.test(value) && /\p{L}/u.test(value)) || /^\d+$/.test(value) || /[@#$%^&*!_+=~|\\]/.test(value));

function isPassword(said: string, { quotes, joined, after }: { quotes: boolean; joined: boolean; after: string }) {
	const value = trimmed(said);
	if (isPlain(value)) return false;
	if (quotes) return joined || !/\s/.test(value);
	return isOdd(value) || (joined && value.length >= 3 && /\p{L}/u.test(value) && /[.!]?\s*(?:\n|$)/uy.test(after));
}
const isKey = (said: string) => {
	const value = trimmed(said);
	return !isPlain(value) && /^(?=.*\d)(?=.*[a-z])[\w.~+/=-]{12,}$/i.test(value);
};

function* named(text: string, name: RegExp, kind: "password" | "key"): Generator<Found> {
	for (const { 0: word, index } of text.matchAll(name)) {
		const start = index + word.length;
		const rest = text.slice(start, start + 600);
		const found = VALUE.exec(rest);
		if (found !== null) {
			const [all, suffix = "", between = "", joint, ...values] = found;
			const said = values.find((one) => one !== undefined)!;
			const quotes = values[4] === undefined;
			const to = start + all.length;
			const from = to - said.length - (quotes ? 1 : 0);
			const how = { quotes, joined: joint !== undefined, after: text.slice(to, to + 20) };
			const about = suffix.replaceAll("_", " ") + between;
			if (!ABOUT.test(about) && !MANAGER.test(about) && (kind === "key" ? isKey(said) : isPassword(said, how)))
				yield { kind, from, to: to - (quotes ? 1 : 0) };
			continue;
		}
		const next = kind === "password" ? NEXT.exec(rest) : null;
		if (next !== null && !isPlain(trimmed(next[1]!)) && isOdd(trimmed(next[1]!)))
			yield { kind, from: start + next[0].length - next[1]!.length, to: start + next[0].length };
	}
}

function* passwords(text: string): Generator<Found> {
	yield* named(text, PASSWORD, "password");
	for (const { 1: said, index } of text.matchAll(BEFORE))
		if (!isPlain(trimmed(said!)) && isOdd(trimmed(said!)))
			yield { kind: "password", from: index, to: index + said!.length };
	for (const { 0: all, 1: said, index } of text.matchAll(PASS))
		if (!isPlain(trimmed(said!)) && isOdd(trimmed(said!)))
			yield { kind: "password", from: index + all.length - said!.length, to: index + all.length };
	const phrase = /\b(?:seed|recovery) phrase\s*(?:is|:|=)?\s*((?:[a-z]{3,8}[\s,]+){11,23}[a-z]{3,8})\b/gi;
	for (const { 0: all, 1: said, index } of text.matchAll(phrase))
		yield { kind: "password", from: index + all.length - said!.length, to: index + all.length };
}

const CODE_NAME = `(?:OTP|code (?:to|for|of) the (?:door|gate|alarm|safe|lock)|CVV2?|CVC2?|(?:one[- ]time|verification|security|confirmation|2FA|MFA|login|sign-in|auth(?:entication)?|unlock|door|gate|alarm|PIN) (?:pass)?codes?|mã (?:PIN|OTP|xác nhận|xác thực|xác minh|bảo mật|mở khóa|mở khoá|cửa|CVV))`;
const DIGITS = String.raw`((?:[A-Z]-)?\d(?:[ -]?\d){2,7})(?![\d]|[-/.:,]\d|[-\s]?\p{L}{0,3}\d)`;
const JOINT = String.raw`(?:\s*[:=→]|\s+(?:is|was|are|là))(?:\s+(?:now|still|hiện là))?`;
const CODES = [
	new RegExp(
		String.raw`(?<![\p{L}\d])${CODE_NAME}((?:\s+[^\s:=.,;!?()\d]{1,30}){0,4}?)${JOINT}\s*["'*]*${DIGITS}`,
		"giu",
	),
	new RegExp(String.raw`(?<![\p{L}\d])${CODE_NAME}()\s+${DIGITS}`, "giu"),
	// In small letters it is mostly the verb, or a pin of a chip.
	new RegExp(
		String.raw`(?<![\p{L}\d])PINs?((?:\s+[^\s:=.,;!?()\d]{1,30}){0,4}?)(?:${JOINT})?\s*["'*]*${DIGITS}`,
		"gu",
	),
	new RegExp(String.raw`(?<![\p{L}\d])[Pp]in()${JOINT}\s*["'*]*${DIGITS}`, "gu"),
	new RegExp(
		String.raw`(?<![\p{L}\d.:/-])(\d{4,8})()\s+(?:is|was|là)\s+(?:the |my |our |his |her |your )?(?:[^\s\d]{1,30}\s+){0,2}?(?:PIN(?!\p{L})|${CODE_NAME})`,
		"gu",
	),
];

function* codes(text: string): Generator<Found> {
	for (const [at, form] of CODES.entries())
		for (const { 0: all, 1: one = "", 2: two = "", index } of text.matchAll(form)) {
			const isFirst = at === CODES.length - 1;
			const [said, about] = isFirst ? [one, ""] : [two, one];
			const least = /CV[VC]/i.test(all) ? 3 : 4;
			if (said.replace(/\D/g, "").length < least || ABOUT.test(about)) continue;
			// Without a word that joins them, other words between tell of something else.
			if (
				at === 2 &&
				about !== "" &&
				!/(?:[:=→]|\s(?:is|was|are|là|now|still))\s*["'*]*$/u.test(all.slice(0, -said.length))
			)
				continue;
			const from = isFirst ? index : index + all.length - said.length;
			yield { kind: "code", from, to: from + said.length };
		}
}

/** Each brand's first digits and lengths. */
const BRANDS =
	/^(?:4(?:\d{15}|\d{18})|5[1-5]\d{14}|2[2-7]\d{14}|3[47]\d{13}|3(?:0|6|8)\d{12}|35\d{14}|6\d{15,18}|9704\d{12,15})$/;
function isCard(digits: string): boolean {
	if (!BRANDS.test(digits)) return false;
	let sum = 0;
	for (const [at, digit] of [...digits].reverse().entries()) {
		const twice = Number(digit) * (at % 2 === 0 ? 1 : 2);
		sum += twice > 9 ? twice - 9 : twice;
	}
	return sum % 10 === 0;
}
function* cards(text: string): Generator<Found> {
	for (const { 0: said, index } of text.matchAll(/(?<![\w.]|\d[ -])\d(?:[ -]?\d){12,18}(?![\w]|[ -]?\d)/g))
		if (isCard(said.replace(/\D/g, ""))) yield { kind: "card", from: index, to: index + said.length };
}

function* signIns(text: string): Generator<Found> {
	for (const { 0: all, 1: said, index } of text.matchAll(
		/\b[a-z][a-z\d+.-]{1,20}:\/\/[^\s/?#@:]{0,100}:([^\s/?#@]{1,200})@/gi,
	))
		if (!POINTS.test(said!))
			yield { kind: "signIn", from: index + all.length - 1 - said!.length, to: index + all.length - 1 };
	const query =
		/[?&#](?:access_token|refresh_token|token|api[_-]?key|key|secret|password|passwd|pwd|sig|signature|auth|x-amz-signature)=([^&\s#"'<>]{1,500})/gi;
	for (const { 0: all, 1: said, index } of text.matchAll(query))
		if (!POINTS.test(said!) && said!.length >= 6 && /\d/.test(said!))
			yield { kind: "signIn", from: index + all.length - said!.length, to: index + all.length };
}

function* shapes(text: string): Generator<Found> {
	for (const { 0: said, index } of text.matchAll(PRIVATE_KEY))
		yield { kind: "privateKey", from: index, to: index + said.length };
	for (const { 0: said, index } of text.matchAll(KEYS)) yield { kind: "key", from: index, to: index + said.length };
	yield* signIns(text);
	yield* cards(text);
	yield* named(text, KEY_NAME, "key");
	yield* codes(text);
	yield* passwords(text);
}

/** Letters with their marks in one, and without what isn't seen: neither hides a word. */
const seen = (text: string) =>
	text
		.normalize("NFC")
		.replace(/\p{Cf}/gu, "")
		.replace(/\u00a0/g, " ");

/**
 * `text` with each run of blanks as one, and where each of its characters stands in `text`. Every form reads this one: over
 * a long run of blanks some would go back and forth for minutes.
 */
function tight(text: string): { short: string; at: (index: number) => number } {
	const cuts: { readonly from: number; readonly gone: number }[] = [];
	let gone = 0;
	const short = text.replace(/\s{2,}/g, (run, index: number) => {
		cuts.push({ from: index + 1 - gone, gone: gone + run.length - 1 });
		gone += run.length - 1;
		return run.includes("\n") ? "\n" : " ";
	});
	const at = (index: number) => {
		let [low, high] = [0, cuts.length];
		while (low < high) {
			const middle = (low + high) >> 1;
			if (cuts[middle]!.from <= index) low = middle + 1;
			else high = middle;
		}
		return index + (cuts[low - 1]?.gone ?? 0);
	};
	return { short, at };
}

/** What kind of secret is in `text`, the plainest first. */
export function secretIn(text: string): SecretKind | undefined {
	for (const { kind } of shapes(tight(seen(text)).short)) return kind;
	return undefined;
}

const LEFT_OUT: Record<SecretKind, string> = {
	privateKey: "[key left out]",
	key: "[key left out]",
	password: "[password left out]",
	code: "[code left out]",
	card: "[card number left out]",
	signIn: "[sign-in left out]",
};
/** `text` with every secret left out. */
export function masked(text: string): string {
	const clear = seen(text);
	const { short, at } = tight(clear);
	const found = [...shapes(short)].sort((a, b) => a.from - b.from || b.to - a.to);
	if (found.length === 0) return text;
	let out = "";
	let done = 0;
	for (const { kind, ...one } of found) {
		const [from, to] = [at(one.from), at(one.to - 1) + 1];
		if (from >= done) out += clear.slice(done, from) + LEFT_OUT[kind];
		done = Math.max(done, to);
	}
	return out + clear.slice(done);
}
