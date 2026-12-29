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
		/\bsk-(?:proj|ant|svcacct)-[\w-]{16,}/,
		/\b[Aa]uthorization["']?\s?[:=]\s?["']?Basic [\w+/]{8,}=*/,
		/\b[rs]k_(?:live|test)_\w{16,}/,
		/\bgh[pousr]_\w{20,}|\bgithub_pat_\w{20,}|\bglpat-[\w-]{16,}/,
		/\bxox[a-z]-[\w-]{10,}|\bxapp-[\w-]{20,}|\bhooks\.slack\.com\/services\/[\w/]{20,}/,
		/\bA[KS]IA[A-Z\d]{16}|\bAIza[\w-]{30,}|\bya29\.[\w-]{20,}|\bGOCSPX-[\w-]{20,}/,
		/\bnpm_\w{30,}|\bhf_\w{30,}|\bpypi-[\w-]{40,}|\bdop_v1_\w{40,}|\bSG\.[\w-]{16,}\.[\w-]{16,}/,
		/\beyJ[\w-]{10,2000}\.eyJ[\w-]{10,4000}\.[\w-]{10,}/,
		/(?<!\d)\d{8,10}:AA[\w-]{33}/,
		/\b(?:gsk|whsec|sbp|ntn|lin_api|figd|glsa|dckr_pat|vercel|shp(?:at|ca|pa|ss))_(?=[\w-]{0,200}\d)[\w-]{20,}/,
		/\b(?:secret|r8|re)_(?=\w{0,200}\d)(?:[a-zA-Z\d]{8}_)?[a-zA-Z\d]{20,}/,
		/\b(?:xai|tvly|pplx|sq0(?:atp|csp))-(?=[\w-]{0,200}\d)[\w-]{20,}|\bkey-[\da-f]{32}\b/,
		/\bATATT[\w=-]{30,}|\bEAAG(?=[a-zA-Z\d]{0,200}\d)[a-zA-Z\d]{30,}/,
		/\bdiscord(?:app)?\.com\/api\/webhooks\/\d+\/[\w-]{20,}/,
		/\bprivate-[\da-f]{20,}(?=\/)/,
		/\bBearer (?=[\w.~+/-]{0,200}\d)[\w.~+/-]{16,}=*/,
	]
		.map(({ source }) => source)
		.join("|"),
	"g",
);

const PASSWORD =
	/(?<![\p{L}\d])(?:passwords?|passwd|pwd|passphrase|passcode|m[aậ]t ?kh[aẩ]u|mật mã(?! học)|(?:recovery|backup) codes?|mã khôi phục)(?![\p{L}\d])/giu;
const KEY_NAME =
	/(?<![\p{L}\d])(?:(?:api|access|secret|auth|client|refresh|bot|deploy)[\s_-]?(?:key|token|secret)|token|secret|key|kh(?:oá|óa) (?:api|bí mật))(?![\p{L}\d])/giu;
/** After such a word: up to ten others, what joins them to a value, and the value, in quotes or up to the next space. */
const VALUE =
	/^(_\w{1,30})?["'`”’*]{0,3}((?:\s+[^\s:=.;!?]{1,30}){0,10}?)(?:\s*([:=→]|=>|->)|\s*(?:\||\s[-–—](?=\s))|\s+(?:re)?(?:set|changed)\s+to(?=\s)|\s+(?:is|are|was|(?:has|have) been|(?:would|will|should) be|là|la|thành)(?=[\s:])|['’]s(?=\s))(?:\s*(?:now|currently|still|again|(?:changed|set|reset) to|hiện là|bây giờ là|vẫn là)(?=[\s:]))?[\s:*]*(?:"([^"\n]{1,200})"|'([^'\n]{1,200})'|`([^`\n]{1,200})`|“([^”\n]{1,200})”|(\S{1,200}))/iu;
/** What a secret is for, between the word and the value. */
const PLACE = String.raw`(?:\s+(?:\([^()\n]{1,40}\)|wi-?fi|admin|root|router|thẻ|cửa|card|door|sim)(?!\p{L})){0,2}`;
/** Right after the word: "password hunter2", "passcode 482193". */
const NEXT = new RegExp(
	String.raw`^${PLACE}\s+["'\x60“]?((?=\S{0,200}\d)(?=\S{0,200}\p{L})\S{6,200}|\d(?:-?\d){5,18}(?![\p{L}\d]))`,
	"iu",
);
/** After the word for a key, with up to three others between. */
const NEXT_KEY = /^((?:\s+[^\s:=.;!?]{1,30}){0,3}?)\s+["'`“]?((?=[\w+/=-]{0,200}\d)[\w+/=-]{16,200})(?![\w+/=-])/;
/** "Set the password to hunter2". */
const SET =
	/(?<!\p{L})(?:set|chang|reset|updat)\p{L}{0,5}\s+(?:[^\s:=.,;!?]{1,30}\s+){0,3}?(?:password|passcode|passphrase)\s+(?:[^\s:=.,;!?]{1,30}\s+){0,3}?to\s+(\S{1,200})/giu;
/** Before the word: "hunter2 is the password". */
const BEFORE =
	/(?<!\S)(\S{4,200})\s+(?:is|was|as|là|làm)\s+(?:the|my|our|his|her|their|a)?\s*(?:[^\s:=.,;!?()]{1,30}\s+){0,2}?(?=(?:password|passcode|passphrase|mật khẩu)(?![\p{L}\d]))/giu;
const PASS = new RegExp(
	String.raw`(?<![\p{L}\d])(?:pass|mk|pw)(?:${PLACE}\s*[:=]|\s(?:[^\s:=.,;!?()]{1,30}\s+){0,3}?là\s)\s*(\S{1,200})`,
	"giu",
);
/** "pass hunter2" is mostly the verb: only a value of capitals, small letters and digits counts. */
const PASS_NEXT = /(?<![\p{L}\d])(?:pass|mk|pw)\s+(\S{8,200})(?!\s+(?:to|into|as|through|along|in|on)(?!\p{L}))/giu;

/** "wifi pass 88889999", "mk hunter22", "the pass is hunter22": no colon. */
const SHORT = new RegExp(
	String.raw`(?<![\p{L}\d.])(?:(wi-?fi|admin|root|router|guest)\s+)?(pass|mk|pw)(${PLACE}(?:\s+(?:is|was|là))?)\s+["'\x60“]?(\S{4,200})`,
	"giu",
);
/** "120 tests pass 200000 rows". */
const COUNTED =
	/^\s(?:rows?|lines?|records?|items?|files?|tokens?|bytes|characters|requests?|users?|times|ms|m|km|cases|tests|events|đồng(?!\s+ý)|vnd|triệu|usd|k|tr)(?!\p{L})/iu;
/** Whether what ends at `to` is a number of something: not over a comma. */
const isCounted = (text: string, to: number) =>
	!/[,.;:!?]/.test(text[to - 1]!) && COUNTED.test(text.slice(to, to + 12));
/** "mk 2026": of marketing, a year. */
const YEAR_OF = /^20[23]\d$/;
const FOR_WORDS = String.raw`(?:[*_]{0,2} (?:[^\s:=.;!?]|\.(?=[^\s.])){1,40})`;
/** "mk email: hunter22", "pass for the tablet: 24681012". Looked at ahead, so that a word in it can begin the next. */
const SHORT_FOR = new RegExp(
	String.raw`(?<![\p{L}\d.])(pass|mk|pw|password|passcode|passphrase|m[aậ]t ?kh[aẩ]u)(?=(${FOR_WORDS}{1,8}?)( ?[:=])[\s*_]{0,4}["'\x60“]?(\S{4,200}))`,
	"giu",
);
/** "mk két 24681012", "mật khẩu két 24681012": after "pass", mostly the verb, it isn't looked for. */
const NEXT_FOR = new RegExp(
	String.raw`(?<![\p{L}\d.])(mk|pw|m[aậ]t ?kh[aẩ]u)(?=(${FOR_WORDS}{1,5}?) ["'\x60“]?((?=\S{0,200}\d)\S{6,200}))`,
	"giu",
);
/** Between "mật khẩu" and digits without a colon, these begin another thought. */
const THEN =
	/(?<!\p{L})(?:and|or|but|when|if|because|và|hoặc|nhưng|khi|nếu|vì|từ|ngày|lúc|năm|hết|tăng|giảm|chi|còn|đạt)(?!\p{L})/iu;
/** Who passes something, or what does: "tests pass on CI". */
const PASSES =
	/(?:(?<![\p{L}'’])(?!windows |previous )[\p{L}\d]{2,30}(?<!s)s|(?<!\p{L})(?:all|we|they|you|I|to|must|should|will|can|may|not|and|or|now|only|still|also)|n['’]t) $/iu;
const RATE = /^ (?:rate|count|number|score|mark)s?(?!\p{L})/iu;
const DATE = /^20\d\d-\d\d-\d\d$/;

const MANAGER = /\b(?:1password|bitwarden|vaultwarden|keepass\w*|lastpass|dashlane|keychain|nordpass|vault)\b/i;
/** Said of a password or a code, these name something about it, not the value. */
const ABOUT =
	/(?<!\p{L})(?:manager|store|reset|policy|rules?|fields?|inputs?|forms?|page|hash\w*|file|length|minimum|min|max|rotation|expir\w*|changed?|prompt|checks?|validation|timeout|limit|port|endpoint|url|version|commit|sha|fix|format|type|độ dài|hết hạn|đổi)(?!\p{L})/iu;
const ORDINARY =
	/^(?:required|optional|none|null|undefined|redacted|empty|blank|unknown|string|str|int|bool|text|boolean|true|false|hidden|changed|unchanged|same|wrong|missing|invalid|expired|weak|strong|ok|yes|no|n\/a|tbd|không|trống|chưa|(?:sha|md|argon|oauth|bcrypt|scrypt|pbkdf|base|utf)-?\d\w*)$/i;
/** It stands for a value kept elsewhere, or names a place. */
const POINTS =
	/^(?:[[<{*$%•…]|https?:\/\/|~?\.{0,2}\/|(?:process|env|config|os|secrets)\.|\S+@[\w-]+\.\w|[A-Z][A-Z\d]*(?:_[A-Z\d]+)+$|[\w.-]+\/\S*\.\w{1,5}$)|\(/;
/** Said right after "the password is", these tell of it: any other word there may be the password itself. */
const TELLS = new RegExp(
	`^(?:${[
		"a|an|the|this|that|it|its|my|our|your|his|her|their|in|on|at|by|for|from|with|without|within|of|to|into|as|under|behind|inside|near",
		"not|never|no|none|now|only|always|also|still|already|just|too|very|so|again|yet|often|usually|currently|probably|really|then|there|here",
		"stored|kept|saved|set|sent|given|shown|hidden|masked|hashed|salted|encrypted|encoded|required|needed|used|unused|shared|known|unknown",
		"changed|reset|rotated|generated|created|asked|entered|typed|checked|validated|verified|accepted|rejected|refused|expected|supported",
		"allowed|forbidden|stolen|leaked|lost|forgotten|gone|removed|deleted|disabled|enabled|locked|found|written|read|taken|passed|logged",
		"incorrect|correct|right|wrong|valid|invalid|bad|good|safe|unsafe|secure|insecure|important|necessary|optional|mandatory|private|public",
		"secret|secrets|personal|temporary|permanent|default|different|similar|identical|same|long|short|longer|shorter|simple|complex|easy|hard",
		"old|new|ready|available|unavailable|up|due|about|being|going|expiring|working|broken|case-sensitive|something|anything|nothing|everything",
		"what|which|who|where|when|why|how|if|because|and|or|but|see|ask|look|use|check|read|try|let|must|should|can|may|will|enter|type|choose",
		"minimum|maximum|min|max|between|more|less|over|one|two|three|four|five|six|seven|eight|nine|ten|twelve|expire|expires|str|bool|bytes|char",
		"varchar|any|object|field|input|placeholder|2fa(?:-only)?|configurable|hers|contact|request|redacted|liên|tùy|tuỳ|trường",
		"ở|trong|trên|nằm|được|đã|đang|sẽ|bị|không|chưa|phải|do|của|cần|lưu|dài|ngắn|tối|ít|gồm|hỏi|xem|để|có|như|giống|riêng|gì|bắt|sai|đúng",
		"mới|cũ|chung|cho|từ|tại|một|hai|cái|thứ|khác|bằng|nên|rất|quá|tạm|mặc|bí|mạnh|yếu|hết|vẫn|cùng|theo|nơi|ai|này|đó|quan|tự",
	].join("|")})$`,
	"iu",
);
/** Between the word and a plain word as its value, these make a sentence about something else. */
const APART =
	/(?<!\p{L})(?:and|or|but|when|if|while|because|that|which|who|whose|managers|dialog|screen|link|button|box|label|email|mail|step|flow|strength|generator|protection|column|table|variable|question|problem|bug|và|hoặc|nhưng|khi|nếu|mà|vì|trang)(?!\p{L})/iu;
const AMOUNT = /^\d{1,3}(?:\+|[-–]\d{1,3}|(?:\.\d)?[GM]Hz)?$/;

const trimmed = (text: string) => text.replace(/^["'`“(]+|["'`”),.;:!?]+$/gu, "");
/** Capitals, small letters and digits in one word, which is no path and no address. */
const isMixed = (value: string) =>
	value.length >= 8 && /\d/.test(value) && /\p{Lu}/u.test(value) && /\p{Ll}/u.test(value) && !/[/.(]/.test(value);
/** A value in brackets or behind a sign is mostly a place for one, or a variable: what it says itself, if it is none. */
function inside(value: string): string {
	const [mark = ""] = /^[[<{$%]+/.exec(value) ?? [];
	if (mark === "") return value;
	const said = value.slice(mark.length).replace(/[\]>}]+$/, "");
	if (POINTS.test(said) || /(?:^|[-_ ])(?:your|my|password|secret|value)(?:$|[-_ ])/i.test(said)) return value;
	return isMixed(said) || (/^[[<{]+$/.test(mark) && /^(?=.*\d)(?=.*\p{L})\S{6,}$/u.test(said)) ? said : value;
}
/** "First pass: v2_draft": a round, and no password. */
const ROUND = /(?<![\p{L}\d])(?:tests?:?|first|second|third|last|next|boarding|backstage)\s{1,3}$/iu;
/** Words joined by dashes with one number among them: a name, where the text says that it is one. */
const NAME = /^[a-z]{2,15}(?:[-_][a-z]{1,15})*[-_]v?\d{1,4}(?:[-_][a-z]{2,15})*$/;
const KEY_FILE = /^id_(?:rsa|dsa|ecdsa|ed25519)(?:_[a-z]{1,15})?$/;
const DESIGN = /^(?:color|colour|spacing|space|size|font|radius|border|shadow)(?:-[a-z]{1,10}|-\d{1,4}(?:px)?){1,4}$/;
/** scikit-learn's own names. */
const SK_LEARN = /^sk-(?:learn|toggleable)(?:[-_]{1,2}(?:[a-z]{1,15}\d?|20\d\d))+$/;
/** What an address of a page of instructions has in place of a password. */
const SAMPLE = /^(?:postgres|password|redis|root|guest)$/;
const isPlain = (value: string) =>
	value === "" || ORDINARY.test(value) || POINTS.test(value) || AMOUNT.test(value) || MANAGER.test(value);
const GROUPS = /^(?=.*\d)(?:[a-z\d]{4,8}-){2,8}[a-z\d]{4,12}$/i;
const LONG = /[a-z\d]{24}/i;
/** Whether a word is none a sentence would have there. */
const isOdd = (value: string) =>
	value.length >= 4 &&
	((/\d/.test(value) && /\p{L}/u.test(value)) || /^\d+$/.test(value) || /[@#$%^&*!_+=~|\\]/.test(value));

/** A plain word, or some joined by dashes, where a password would stand. */
const isWord = (value: string) => /^\p{L}[\p{L}\d'’_-]{2,}$/u.test(value) && !TELLS.test(value) && !isPlain(value);

function isPassword(said: string, { quotes, joined, after }: { quotes: boolean; joined: boolean; after: string }) {
	const value = inside(trimmed(said));
	if (isPlain(value)) return false;
	if (quotes) return joined || !/\s/.test(value);
	return (
		isOdd(value) ||
		(joined && value.length >= 3 && /\p{L}/u.test(value) && /[.!]?\s*(?:\n|$)|[,;] ?[\p{L} ]{1,20}[:=]/uy.test(after))
	);
}
const isKey = (said: string) => {
	const value = trimmed(said);
	return !isPlain(value) && (/^(?=.*\d)(?=.*[a-z])[\w.~+/=-]{12,}$/i.test(value) || /^[a-z]{24,}$/i.test(value));
};

function* named(text: string, name: RegExp, kind: "password" | "key"): Generator<Found> {
	for (const { 0: word, index } of text.matchAll(name)) {
		const isBare = /^key$/i.test(word);
		const start = index + word.length;
		const rest = text.slice(start, start + 600);
		// What `masked` put there itself.
		if (rest.startsWith(" left out]")) continue;
		const found = VALUE.exec(rest);
		if (found !== null) {
			const [all, suffix = "", between = "", joint, ...values] = found;
			const said = values.find((one) => one !== undefined)!;
			const quotes = values[4] === undefined;
			const to = start + all.length;
			const from = to - said.length - (quotes ? 1 : 0);
			// A comma after the value was read with it.
			const how = {
				quotes,
				joined: joint !== undefined,
				after: (/[,;]$/.exec(said)?.[0] ?? "") + text.slice(to, to + 30),
			};
			const isTo = /thành[\s:]*$/iu.test(all.slice(0, -said.length));
			const about = (suffix.replaceAll("_", " ") + between).replace(isTo ? /đổi\s*$/iu : /$^/, "");
			const isAbout = ABOUT.test(about) || MANAGER.test(about);
			const isSaid = kind === "password" && !quotes && !/s$/i.test(word) && !isAbout && !APART.test(about);
			// "correct" tells of it, unless words follow a colon: "Password: correct horse battery staple".
			const isPhrase =
				/^[:=]$/.test(joint ?? "") && /^correct$/i.test(said) && /^ \p{L}/u.test(text.slice(to, to + 3));
			// "The password is printed on the router".
			const isDone =
				!/^[:=]$/.test(joint ?? "") &&
				/^[a-z]{3,}ed$/.test(said) &&
				/^ (?:by|in|on|to|at|with|for) /.test(text.slice(to, to + 6));
			// "Password: Lan has it".
			const isHeld =
				/^\p{L}+$/u.test(said) &&
				/^ (?:(?:has|knows|keeps|holds) (?:it|them)|giữ|biết)[.!]?\s*(?:$|\n)/u.test(text.slice(to, to + 20));
			if (isSaid && !isDone && !isHeld && about.split(" ").length <= 7 && (isPhrase || isWord(trimmed(said)))) {
				// More words may belong to it.
				const [more] = /[,.;:!?]$/.test(said)
					? [""]
					: /^(?: [^\s,.;:!?]{1,30}){0,5}/.exec(text.slice(to, to + 160))!;
				yield { kind, from, to: to + more!.length };
				continue;
			}
			if (kind === "key") {
				const value = trimmed(said);
				const isNamed = /(?<!\p{L})name\s*$/iu.test(about) && NAME.test(value);
				const isDesign =
					DESIGN.test(value) && /(?<!\p{L})design\s$/iu.test(text.slice(Math.max(0, index - 8), index));
				if (isNamed || isDesign || KEY_FILE.test(value)) continue;
			}
			if (kind === "key" ? !isAbout && isKey(said) && (!isBare || LONG.test(said)) : isPassword(said, how))
				if (!isAbout || isMixed(inside(trimmed(said)))) yield { kind, from, to: to - (quotes ? 1 : 0) };
			if (kind === "password" || !isAbout) continue;
		}
		if (kind === "key") {
			const next = found === null ? NEXT_KEY.exec(rest) : null;
			if (next === null || ABOUT.test(next[1]!) || MANAGER.test(next[1]!) || !isKey(next[2]!)) continue;
			const said = next[2]!;
			if (
				isBare
					? LONG.test(said)
					: /[a-z\d]{16}/i.test(said) || GROUPS.test(said) || isMixed(said.replaceAll("/", ""))
			)
				yield { kind, from: start + next[0].length - said.length, to: start + next[0].length };
			continue;
		}
		const next = NEXT.exec(rest);
		if (next !== null && !isPlain(trimmed(next[1]!)) && isOdd(trimmed(next[1]!).replace(/(?<=\d)-(?=\d)/g, "")))
			yield { kind, from: start + next[0].length - next[1]!.length, to: start + next[0].length };
	}
}

const ACCOUNT = String.raw`(?<![\p{L}\d])(?:log-?ins?|log in|sign-?in|sign in|credentials?|creds?|accounts?|user(?:name)?|wi-?fi|ssid|tài khoản|tk|đăng nhập|htpasswd)(?![\p{L}\d])`;
/** "Login: admin / hunter2", "credentials are ann:hunter2". */
const PAIR = new RegExp(
	String.raw`${ACCOUNT}(?:/mk)?(?:\s+[^\s:=.,;!?/|]{1,30}){0,3}?\s*[:=]?\s*["'\x60(]?([^\s:/|,;"'\x60(]{1,100})(\s?[:/|]\s?)([^\s"'\x60]{4,200})`,
	"giu",
);
/** "Login for staging: admin / hunter2": what it is for stands before the colon. */
const PAIR_FOR = new RegExp(
	String.raw`${ACCOUNT}(?:\s+(?:[^\s:=.;!?/|]|\.(?=[^\s.])){1,60}){1,8}?\s*[:=]\s*["'\x60(]?([^\s:/|,;"'\x60(]{1,100})(\s?[:/|]\s?|,\s)([^\s"'\x60]{4,200})`,
	"giu",
);
/** "Wifi HomeNet pass 12345678", "Login with ann@acme.com and hunter2". */
const PAIR_WORD = new RegExp(
	String.raw`${ACCOUNT}(?:\s+(?:with|for|bằng|là))?\s*:?\s*([^\s:,;]{1,100}),?\s+(pass|mk|pw|and|with|và)\s*:?\s*([^\s"'\x60]{4,200})`,
	"giu",
);
const COMMANDS = [
	/\b(?:mysql|mysqldump|mysqladmin|mariadb)\b[^\n|;]{0,150}?\s-p["']?([^\s"'-][^\s"']{0,200})/g,
	/\b(?:sshpass|docker login|podman login|mongosh?)\b[^\n|;]{0,150}?\s-p\s?["']?([^\s"'-][^\s"']{0,200})/g,
	/\bcurl\b[^\n|;]{0,150}?\s(?:-u|--user)[\s=]?["']?[^\s:"']{1,100}:([^\s"']{1,200})/g,
	/\bredis-cli\b[^\n|;]{0,150}?\s-a\s["']?([^\s"'-][^\s"']{0,200})/g,
];
/** "JWT_SECRET=...": in capitals, whatever the value is made of. */
const VARIABLE =
	/(?<![\p{L}\d_])(?:[A-Z\d]{1,20}_){0,5}(?:[A-Z\d]{0,10}(?:PASSWORD|PASSWD|PASS|PWD)|SECRET|TOKEN|(?:API|SECRET|ACCESS|AUTH|PRIVATE|SIGNING|ENCRYPTION)_KEY)\s?[=:]\s?["']?([^\s"']{6,200})/gu;

function* pairs(text: string): Generator<Found> {
	for (const { 0: all, 1: user, 2: joint, 3: said, index } of [...text.matchAll(PAIR), ...text.matchAll(PAIR_FOR)]) {
		const value = trimmed(said!);
		if (isPlain(value) || !isOdd(value) || value.startsWith("/") || /^\d+$/.test(user!)) continue;
		if (joint!.startsWith(",") && !isMixed(value)) continue;
		// A port, a time or a line; and a path.
		if (joint === ":" && /^\d{1,5}(?:\D|$)/.test(value)) continue;
		if (joint === "/" && !isMixed(value) && !/^(?:admin|root)$/i.test(user!)) continue;
		yield { kind: "password", from: index + all.length - said!.length, to: index + all.length };
	}
	for (const { 0: all, 1: user, 2: joint, 3: said, index } of text.matchAll(PAIR_WORD)) {
		const value = trimmed(said!);
		const isJoined = /^(?:pass|mk|pw)$/i.test(joint!);
		if (
			isPlain(value) ||
			(isJoined ? !isOdd(value) || /^(?:\p{L}*tests?|checks?|all)$/iu.test(user!) : !isMixed(value))
		)
			continue;
		yield { kind: "password", from: index + all.length - said!.length, to: index + all.length };
	}
	for (const form of COMMANDS)
		for (const { 0: all, 1: said, index } of text.matchAll(form))
			if (!isPlain(trimmed(said!)))
				yield { kind: "password", from: index + all.length - said!.length, to: index + all.length };
	for (const { 0: all, 1: said, index } of text.matchAll(VARIABLE)) {
		const value = trimmed(said!);
		if (!isPlain(value) && !TELLS.test(value) && !/^\d{1,7}$/.test(value))
			yield {
				kind: /PASS|PWD/.test(all.slice(0, -said!.length)) ? "password" : "key",
				from: index + all.length - said!.length,
				to: index + all.length,
			};
	}
}

function* passwords(text: string): Generator<Found> {
	yield* named(text, PASSWORD, "password");
	for (const { 1: said, index } of text.matchAll(BEFORE))
		if (!isPlain(trimmed(said!)) && isOdd(trimmed(said!)))
			yield { kind: "password", from: index, to: index + said!.length };
	const isRound = (index: number) => ROUND.test(text.slice(Math.max(0, index - 14), index));
	for (const form of [PASS, SET])
		for (const { 0: all, 1: said, index } of text.matchAll(form))
			if (
				!isPlain(trimmed(said!)) &&
				isOdd(trimmed(said!)) &&
				(form === SET || isMixed(trimmed(said!)) || !isRound(index))
			)
				yield { kind: "password", from: index + all.length - said!.length, to: index + all.length };
	for (const { 0: all, 1: said, index } of text.matchAll(PASS_NEXT))
		if (!isPlain(trimmed(said!)) && isMixed(trimmed(said!)) && !isRound(index))
			yield { kind: "password", from: index + all.length - said!.length, to: index + all.length };
	for (const { 0: all, 1: place, 2: word, 3: joint, 4: said, index } of text.matchAll(SHORT)) {
		const value = trimmed(said!);
		if (isPlain(value) || !isOdd(value) || DATE.test(value)) continue;
		const isPlaced = place !== undefined || joint !== "" || !/^pass$/i.test(word!);
		const digits = /^\d(?:-?\d)*$/.test(value) ? value.replaceAll("-", "").length : 0;
		if (/^mk$/i.test(word!) && joint === "" && YEAR_OF.test(value)) continue;
		if (digits > 0 ? digits < (isPlaced ? 4 : 6) : !isPlaced || value.length < 6 || isRound(index)) continue;
		if (digits > 0 && isCounted(text, index + all.length)) continue;
		yield { kind: "password", from: index + all.length - said!.length, to: index + all.length };
	}
	const end = ({ 0: word, 2: between, index }: RegExpExecArray, said: string) =>
		text.indexOf(said, index + word.length + between!.length + 1) + said.length;
	for (const one of text.matchAll(SHORT_FOR)) {
		const { 1: word, 2: between, 3: joint, 4: said, index } = one;
		const value = trimmed(said!);
		const to = end(one, said!);
		if (isPlain(value) || !isOdd(value) || DATE.test(value) || /^[\d.,]+%$/.test(value)) continue;
		if (/^\d+$/.test(value) && isCounted(text, to)) continue;
		if (isRound(index) && !isMixed(value)) continue;
		// `named` reads these, but not over a dot: "password for shop.acme.com: ...".
		if (word!.length > 4 && (!between!.includes(".") || ABOUT.test(between!) || MANAGER.test(between!))) continue;
		// "Pass timeout=5000 to the call".
		if (/^pass$/i.test(word!) && joint!.endsWith("=") && !isMixed(value)) continue;
		const isClear = isMixed(value) || /^\d{6,}$/.test(value);
		if (
			!isClear &&
			/^pass$/i.test(word!) &&
			(RATE.test(between!) || PASSES.test(text.slice(Math.max(0, index - 34), index)))
		)
			continue;
		yield { kind: "password", from: to - said!.length, to };
	}
	for (const one of text.matchAll(NEXT_FOR)) {
		const { 2: between, 3: said } = one;
		const value = trimmed(said!);
		const to = end(one, said!);
		if (isPlain(value) || !(/^\d(?:-?\d){5,}$/.test(value) || isMixed(value)) || DATE.test(value)) continue;
		if (
			ABOUT.test(between!) ||
			THEN.test(between!) ||
			MANAGER.test(between!) ||
			(/^[\d-]+$/.test(value) && isCounted(text, to))
		)
			continue;
		yield { kind: "password", from: to - said!.length, to };
	}
	const phrase = /\b(?:seed|recovery) phrase\s*(?:is|:|=)?\s*((?:[a-z]{3,8}[\s,]+){11,23}[a-z]{3,8})\b/gi;
	for (const { 0: all, 1: said, index } of text.matchAll(phrase))
		yield { kind: "password", from: index + all.length - said!.length, to: index + all.length };
}

const CODE_NAME = `(?:OTP|code (?:to|for|of) the (?:(?:front|back|main|garage|office) )?(?:door|gate|alarm|safe|lock)|CVV2?|CVC2?|(?:one[- ]time|verification|security|confirmation|2FA|MFA|login|sign-in|auth(?:entication)?|unlock|door|gate|alarm|PIN|access|entry|safe|voicemail) (?:pass)?codes?|mã (?:PIN|OTP|xác nhận|xác thực|xác minh|bảo mật|mở khóa|mở khoá|CVV)|mã (?:số )?(?:(?:mở|khóa|khoá) )?(?:cửa(?! hàng)|két|cổng)|mã (?:(?:mở|khóa|khoá) )?nhà(?! (?:cung cấp|thầu|sản xuất|phân phối|xe)))`;
const DIGITS = String.raw`((?:[A-Z]-)?\d(?:[ -]?\d){2,7})(?![\d]|[-/.:,]\d|[-\s]?\p{L}{0,3}\d)`;
const JOINT = String.raw`(?:\s*[:=→]|\s+(?:is|was|are|là))(?:\s+(?:now|still|hiện là))?`;
const CODES = [
	new RegExp(
		String.raw`(?<![\p{L}\d])${CODE_NAME}((?:\s+[^\s:=.,;!?()\d]{1,30}){0,4}?)${JOINT}\s*["'*#]*${DIGITS}`,
		"giu",
	),
	new RegExp(String.raw`(?<![\p{L}\d])${CODE_NAME}()${PLACE}\s+${DIGITS}`, "giu"),
	// In small letters it is mostly the verb, or a pin of a chip.
	new RegExp(
		String.raw`(?<![\p{L}\d])PINs?((?:\s+[^\s:=.,;!?()\d]{1,30}){0,4}?)(?:${JOINT})?\s*["'*#]*${DIGITS}`,
		"gu",
	),
	new RegExp(String.raw`(?<![\p{L}\d])[Pp]in()(?:${JOINT})?\s*["'*#]*${DIGITS}`, "gu"),
	new RegExp(
		String.raw`(?<![\p{L}\d.:/-])(\d{4,8})()\s+(?:is|was|là)\s+(?:the |my |our |his |her |your )?(?:[^\s\d]{1,30}\s+){0,2}?(?:PIN(?!\p{L})|${CODE_NAME})`,
		"gu",
	),
];

/** After "security code", these make it the program's, and the number a year. */
const WORK = /^\s(?:review|scan\p{L}*|rewrite|audit|year)(?!\p{L})/iu;
const YEAR = /^20\d\d$/;
/** Of a program's code, a number of lines is its length. */
const LINES = /^\slines(?!p{L})/;
const OF_PROGRAM =
	/^(?:login|sign-in|auth(?:entication)?|verification|security|confirmation|access|entry) code(?!p{L})/i;

function* codes(text: string): Generator<Found> {
	for (const [at, form] of CODES.entries())
		for (const { 0: all, 1: one = "", 2: two = "", index } of text.matchAll(form)) {
			const isFirst = at === CODES.length - 1;
			const [said, about] = isFirst ? [one, ""] : [two, one];
			const least = /CV[VC]/i.test(all) ? 3 : 4;
			if (said.replace(/\D/g, "").length < least || ABOUT.test(about)) continue;
			const after = text.slice(index + all.length, index + all.length + 12);
			if (YEAR.test(said) && WORK.test(isFirst ? after : about)) continue;
			if (OF_PROGRAM.test(all) && LINES.test(after)) continue;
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
	// In groups of four, however they are parted, and either with what stands behind it.
	const groups = /(?<![\w.]|\d[ -])(?:\d{4}(?:[\s.–—-]\d{4}){3}|\d{16})(?!\w)/g;
	for (const { 0: said, index } of text.matchAll(groups))
		if (isCard(said.replace(/\D/g, ""))) yield { kind: "card", from: index, to: index + said.length };
}

function* signIns(text: string): Generator<Found> {
	for (const { 0: all, 1: user, 2: said, 3: here = "", index } of text.matchAll(
		/\b[a-z][a-z\d+.-]{1,20}:\/\/([^\s/?#@:]{0,100}):([^\s/?#@]{1,200})@((?:localhost|127\.0\.0\.1|example\.com)(?![\w.-]))?/gi,
	))
		if (
			!POINTS.test(said!) &&
			!(user === "anonymous" && /^(?:anonymous|guest)$/.test(said!)) &&
			!(here !== "" && SAMPLE.test(said!))
		) {
			const to = index + all.length - here.length - 1;
			yield { kind: "signIn", from: to - said!.length, to };
		}
	for (const { 1: said, index } of text.matchAll(/(?<=:\/\/)((?=[\w-]{0,200}\d)[\w-]{20,200})@/g))
		yield { kind: "signIn", from: index, to: index + said!.length };
	const query =
		/[?&#](?:access_token|refresh_token|id_token|session_token|client_secret|secret_key|token|api[_-]?key|key|secret|password|passwd|pwd|pw|sig|signature|auth|x-amz-signature)=([^&\s#"'<>]{1,500})/gi;
	for (const { 0: all, 1: said, index } of text.matchAll(query))
		if (!isPlain(said!) && said!.length >= 6 && (!/^.(?:key|auth|sig)/i.test(all) || /\d/.test(said!)))
			yield { kind: "signIn", from: index + all.length - said!.length, to: index + all.length };
}

function* shapes(text: string): Generator<Found> {
	for (const { 0: said, index } of text.matchAll(PRIVATE_KEY))
		yield { kind: "privateKey", from: index, to: index + said.length };
	for (const { 0: said, index } of text.matchAll(KEYS))
		if (!SK_LEARN.test(said)) yield { kind: "key", from: index, to: index + said.length };
	yield* signIns(text);
	yield* cards(text);
	yield* named(text, KEY_NAME, "key");
	yield* codes(text);
	yield* passwords(text);
	yield* pairs(text);
}

/** Letters with their marks in one, and without what isn't seen: neither hides a word. */
const seen = (text: string) =>
	text
		.normalize("NFC")
		.replace(/\p{Cf}/gu, "")
		.replace(/[\uff01-\uff5e]/g, (wide) => String.fromCharCode(wide.charCodeAt(0) - 0xfee0))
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
