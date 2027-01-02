// Which bash commands surely only read, pure: one simple command from a short list, every word of it known. What is read here
// is written anew with each word in quotes, so the shell runs what was read and nothing it could read otherwise. All else, also
// what is harmless but not understood, is for a person to answer.
import { GH_ENV, GIT_ENV, GIT_OPTIONS } from "../looks/run.ts";
import { GIT_REF, NUMBER } from "./look.ts";

/**
 * `run`: the command as it is to run. `paths`: what it looks at, from the folder it runs in. `below`: it goes into every folder
 * below them too, the hidden ones only with "all".
 */
export type Read = { readonly run: string; readonly paths: readonly string[]; readonly below?: "all" | "shown" };

const LONGEST = 1_000;
/** A word of plain letters and signs, parts of it in quotes. No sign here means anything to a shell, but for a "~" at its start. */
const WORD = /(?:[\w./:@,+=%^~-]|'[\w ./:@,+=%^~{}|-]*'|"[\w ./:@,+=%^~{}|-]*")+/;
const COMMAND = new RegExp(`^ *${WORD.source}(?: +${WORD.source})* *$`);

/** The words of `command`; undefined where it is more than one simple command of plain words. */
function wordsOf(command: string): string[] | undefined {
	if (command.length > LONGEST || !COMMAND.test(command)) return undefined;
	const words = command.match(new RegExp(WORD, "g"))!;
	const read = words.map((word) => word.replace(/['"]/g, ""));
	// To a shell, in quotes, a name like any other; to who looks it up a home folder or an address.
	return read.some((word) => /^(?:~|file:)/i.test(word)) ? undefined : read;
}

const quoted = (words: readonly string[]) => words.map((word) => `'${word}'`).join(" ");
/** What a commit is shown as. Not "%G…", for which git runs the program that checks signatures, nor "%(…)", which can run git, nor "%aN", which reads a file that the configuration names. */
const FORMAT =
	/^(?:oneline|short|medium|full|fuller|reference|(?:t?format:)?(?=.*%)(?:[^%]|%(?:[HhTtPpsbBdDn%]|[ac][neldDrtiIsh]|x[\da-f]{2}))*)$/;
/** The name "--format" takes could be one that the repository's configuration made up. */
const isFormat = (flag: string) => {
	const [, format] = /^--(?:format|pretty)=(.*)$/.exec(flag) ?? [];
	return format !== undefined && FORMAT.test(format);
};

/** Whether a flag, or one and its value with a space between, is known; `takes`: those whose value is the next word. */
type Flags = { readonly is: (flag: string) => boolean; readonly takes?: readonly string[] };
const only = (form: RegExp, takes: readonly string[] = []): Flags => ({ is: (flag) => form.test(flag), takes });

/** The words that are no flags; undefined where a flag isn't known. */
function argumentsOf(words: readonly string[], { is, takes = [] }: Flags): string[] | undefined {
	const rest: string[] = [];
	for (let at = 0; at < words.length; at++) {
		const word = words[at]!;
		if (!word.startsWith("-")) rest.push(word);
		else if (!is(takes.includes(word) ? `${word} ${words[++at] ?? ""}` : word)) return undefined;
	}
	return rest;
}

const LOG = only(
	/^(?:--(?:oneline|graph|reverse|merges|no-merges|first-parent|all|decorate|no-decorate|abbrev-commit)|-n?\d{1,6}|-n \d{1,6}|--(?:max-count|skip)=\d{1,6}|--(?:since|until|after|before|author|grep)=.+|--date=[a-z-]+)$/,
	["-n"],
);
/**
 * Of git, what reads commits and names alone. Not status, diff and show: a filter, whose name only the repository knows, would
 * run. look_at has those.
 */
const GIT: ReadonlyMap<string, Flags> = new Map([
	["log", { ...LOG, is: (flag: string) => LOG.is(flag) || isFormat(flag) }],
	[
		"rev-parse",
		only(/^--(?:short|short=\d{1,2}|abbrev-ref|verify|show-toplevel|git-dir|git-common-dir|is-inside-work-tree)$/),
	],
	["merge-base", only(/^--(?:all|is-ancestor)$/)],
]);
/** Over `GIT_OPTIONS`: a format from the configuration could check signatures. */
const GIT_MORE = ["-c", "format.pretty=medium"];
/** Over `GIT_ENV`, for a git that doesn't know its GIT_NO_LAZY_FETCH: it may ask no other repository for what is missing. */
const ENV = Object.entries({ ...GIT_ENV, ...GH_ENV, GIT_ALLOW_PROTOCOL: "none" })
	.map(([name, value]) => `${name}='${value}'`)
	.join(" ");

function git(words: readonly string[]): Read | undefined {
	const paths: string[] = [];
	let at = 0;
	for (; words[at]?.startsWith("-"); at++) {
		if (words[at] === "--no-pager") continue;
		const folder = words[at] === "-C" ? words[++at] : undefined;
		if (!folder || folder.startsWith("-") || paths.length > 0) return undefined;
		paths.push(folder);
	}
	const [name = "", ...rest] = words.slice(at);
	const flags = GIT.get(name);
	const refs = flags && argumentsOf(rest, flags);
	if (!refs?.every((ref) => GIT_REF.test(ref))) return undefined;
	const options = [...paths.flatMap((path) => ["-C", path]), ...GIT_OPTIONS, ...GIT_MORE];
	return { run: `${ENV} git ${quoted([...options, name, ...rest])}`, paths: paths.length > 0 ? paths : ["."] };
}

const REPO = "[\\w-][\\w.-]*/[\\w-][\\w.-]*";
const PULL = new RegExp(`^https://github\\.com/${REPO}/pull/[1-9]\\d{0,18}$`);
/** Not "--jq" and "--template", which can read the environment, nor "--web", which starts a browser. */
const GH = only(new RegExp(`^(?:--comments|--json[ =][a-zA-Z,]+|(?:-R |--repo[ =])${REPO})$`), [
	"--json",
	"-R",
	"--repo",
]);

function gh([thing, verb = "", ...rest]: readonly string[]): Read | undefined {
	if (thing !== "pr" || !["view", "checks"].includes(verb)) return undefined;
	const [pull = "", ...more] = argumentsOf(rest, GH) ?? [];
	if (more.length > 0 || !(NUMBER.test(pull) || PULL.test(pull))) return undefined;
	return { run: `${ENV} gh ${quoted([thing, verb, ...rest])}`, paths: [] };
}

/** `least`: without a file it would wait for one to be typed. */
function files(name: string, words: readonly string[], flags: Flags, least: number): Read | undefined {
	const paths = argumentsOf(words, flags);
	// After a path, macOS takes a flag for another one.
	const last = words.findLastIndex((word) => word.startsWith("-"));
	if (words.slice(0, Math.max(0, last)).some((word) => !word.startsWith("-"))) return undefined;
	if (!paths || paths.length < least) return undefined;
	return { run: quoted([name, ...words]), paths: paths.length > 0 ? paths : ["."] };
}

/** Not "-L" and "-H": with them, "-R" would go where links lead. */
export const LS_FLAGS = "-1aAdFhlprRStu";
const LS = only(new RegExp(`^-[${LS_FLAGS.slice(1)}]+$`));
function ls(words: readonly string[]): Read | undefined {
	const read = files("ls", words, LS, 0);
	const has = (sign: RegExp) => words.some((word) => word.startsWith("-") && sign.test(word));
	return read && has(/R/) ? { ...read, below: has(/a/i) ? "all" : "shown" } : read;
}

/** The command of a call of bash; undefined where the call has more to it. */
function commandIn(args: object): string | undefined {
	const { command, timeout, ...others } = args as { command?: unknown; timeout?: unknown };
	if (typeof command !== "string" || Object.keys(others).length > 0) return undefined;
	return timeout === undefined || typeof timeout === "number" ? command : undefined;
}

/** What a call of bash reads, and nothing else; undefined where that isn't sure. */
export function readOf(args: object): Read | undefined {
	const [name, ...words] = wordsOf(commandIn(args) ?? "") ?? [];
	switch (name) {
		case "git":
			return git(words);
		case "gh":
			return gh(words);
		case "ls":
			return ls(words);
		case "wc":
			return files(name, words, only(/^-[clmw]+$/), 1);
		case "pwd":
			return words.length === 0 ? { run: "pwd", paths: [] } : undefined;
		default:
			return undefined;
	}
}

/**
 * A word as a shell reads it, one of a command that is refused and never run: so signs that stay as they are in quotes, or
 * behind a "\\", are fine. Nothing that could start a second command, name a file to write to, or become other words.
 */
const ANY_WORD =
	/(?:[\w\p{L}\p{M}./:@,+=%^~-]|\{[\w-]*\}|'[^'\p{Cc}]*'|"(?:[^"$`\\\p{Cc}]|\$(?=")|\\[^"$`\\\p{Cc}])*"|\\[()!|.*?+[\]])+|!/u;
const ANY_COMMAND = new RegExp(`^ *(?:${ANY_WORD.source})(?: +(?:${ANY_WORD.source}))* *$`, "u");
function anyWordsOf(command: string): string[] | undefined {
	if (command.length > LONGEST || !ANY_COMMAND.test(command)) return undefined;
	const words = command.match(new RegExp(ANY_WORD, "gu"))!;
	return words.map((word) => word.replace(/'([^']*)'|"([^"]*)"|\\(.)/g, "$1$2$3"));
}

/** What writes ("--output") or starts a program ("--ext-diff", "--textconv") isn't here, nor what begins like it: git takes that for the whole. */
const PATCH = only(
	/^(?:--|-[abpsuwzRW]+|-[UMCB]\d*%?|-\d+|--(?:(?:short|num|dir)?stat|compact-summary|color-words|date=[a-z:-]+|diff-algorithm=[a-z]+|find-copies|(?:pretty|format)=(?:format:)?|stat=[\d,]+|summary|name-only|name-status|cached|staged|merge-base|raw|patch|patch-with-stat|no-patch|unified=\d+|word-diff(?:=[a-z]+)?|color(?:=[a-z]+)?|no-color|check|quiet|exit-code|diff-filter=[a-zA-Z]+|no-ext-diff|no-textconv|no-renames|find-renames(?:=\d+%?)?|function-context|minimal|patience|histogram|ignore-(?:all-space|space-change|space-at-eol|blank-lines)|full-index|abbrev(?:=\d+)?|relative|text|oneline|abbrev-commit|no-notes))$/,
);
const LOOKS: ReadonlyMap<string, Flags> = new Map([
	[
		"status",
		only(
			/^(?:--|-[bsvz]+|-u(?:no|normal|all)?|--(?:short|branch|long|verbose|show-stash|no-renames|porcelain(?:=(?:v?[12]))?|(?:ignored|untracked-files|ignore-submodules)(?:=[a-z]+)?))$/,
		),
	],
	["diff", PATCH],
	["show", { is: (flag) => PATCH.is(flag) || isFormat(flag) }],
]);

/** What picks files by their names may mean a secret's, with signs of a pattern in it too. */
const picksSecret = (name: string) => mayHide(name) || /\.env(?![a-z])/i.test(name.replace(/[\\[\]{]/g, ""));
const PICKS = /^(?:-g ?|--(?:i?glob|include)[= ]|-i?(?:name|path|wholename|regex) )/;
const picking = (form: RegExp, takes: readonly string[]): Flags => ({
	is: (flag) => {
		if (!form.test(flag)) return false;
		if (!PICKS.test(flag)) return true;
		const name = flag.replace(PICKS, "");
		// What is left out, and for find, which tells names alone, git's own folder.
		return (
			name.startsWith("!") ||
			!picksSecret(/^-i?[npwr]/.test(flag) ? name.replace(/(^|\/)\.git(?=[/*]|$)/, "$1") : name)
		);
	},
	takes,
});
const GREP_TAKES = [
	...["--include", "--exclude", "--exclude-dir", "--regexp", "--max-count", "--after-context"],
	"--before-context",
];
/** Not "-f", which reads what to look for from a file, nor a long flag cut short, which grep takes for the whole. */
const GREP = picking(
	new RegExp(
		`^(?:--|-[\\da-eg-zA-Z]+(?: .+)?|(?:${GREP_TAKES.join("|")})[= ].*|--(?:recursive|line-number|(?:no-)?ignore-case|files-with-matches|files-without-match|count|only-matching|invert-match|word-regexp|line-regexp|extended-regexp|fixed-strings|perl-regexp|no-messages|quiet|with-filename|no-filename|text|null|context=\\d+|colou?r(?:=[a-z]+)?))$`,
	),
	["-A", "-B", "-C", "-m", "-e", "-d", "-D", ...GREP_TAKES],
);
/** Not "--pre" and "--hostname-bin", which start a program, nor "-z", which starts one that unpacks. */
const RG = picking(
	/^(?:--|-[abchilnopqsuvwxFHILNPSU.0]+|-[cinlopqsuvwxFHILNPSU]*[ABCMmdj] ?\d+|-[tT] ?\w+|-[egr] ?.+|--(?:files|files-with-matches|files-without-match|(?:no-)?line-number|(?:no-)?heading|hidden|no-ignore(?:-[a-z]+)?|ignore-case|smart-case|case-sensitive|fixed-strings|word-regexp|line-regexp|count|count-matches|only-matching|multiline|multiline-dotall|pcre2|json|vimgrep|stats|trim|null|invert-match|follow|column|no-messages|with-filename|no-filename)|--(?:i?glob|type|type-not|max-count|max-depth|max-columns|max-filesize|(?:after-|before-)?context|color|sort|sortr|replace|regexp)[= ].+)$/,
	[
		...[
			"-A",
			"-B",
			"-C",
			"-M",
			"-m",
			"-d",
			"-j",
			"-t",
			"-T",
			"-e",
			"-g",
			"-r",
			"--glob",
			"--iglob",
			"--type",
			"--type-not",
		],
		...["--max-count", "--max-depth", "--max-columns", "--max-filesize", "--context", "--after-context"],
		...["--before-context", "--color", "--sort", "--sortr", "--replace", "--regexp"],
	],
);
const FIND_TAKES = [
	...["-name", "-iname", "-path", "-ipath", "-wholename", "-iwholename", "-regex", "-iregex", "-regextype", "-type"],
	...["-maxdepth", "-mindepth", "-size", "-mtime", "-mmin", "-ctime", "-cmin", "-atime", "-amin", "-perm", "-user"],
	...["-group", "-newermt"],
];
/** Nothing that deletes ("-delete"), starts a program ("-exec", "-ok") or writes ("-fprint", "-fls"). */
const FIND = picking(
	new RegExp(
		`^-(?:[HLPEXdsx]|a|o|and|or|not|depth|empty|follow|ls|mount|print0?|prune|quit|true|false|xdev|(?:${FIND_TAKES.map((one) => one.slice(1)).join("|")}) .+)$`,
	),
	FIND_TAKES,
);

/** What does in place of a command: look_at, read, both with a search by hand, or ls in the form that passes. */
export type Instead = "look_at" | "read" | "search" | "ls";
/**
 * For a command that surely only reads and yet doesn't pass: what reads the same without a question, and the paths named.
 * Such a call is refused, so this allows nothing. A comment isn't understood on purpose: with one, a person is asked.
 */
export function insteadOf(args: object): { readonly use: Instead; readonly paths: readonly string[] } | undefined {
	const [name, ...words] = anyWordsOf(commandIn(args) ?? "") ?? [];
	const found = (use: Instead, paths: readonly string[] | undefined, least = 0) =>
		paths && paths.length >= least ? { use, paths: paths.length > 0 ? paths : ["."] } : undefined;
	switch (name) {
		case "git": {
			const folders: string[] = [];
			let at = 0;
			for (; words[at] === "-C" || words[at] === "--no-pager"; at++)
				if (words[at] === "-C") folders.push(words[++at] ?? "");
			const flags = LOOKS.get(words[at] ?? "");
			const refs = flags && argumentsOf(words.slice(at + 1), flags);
			// A ref is no path to look up, but may name a file, at a commit too.
			return found("look_at", refs?.some((ref) => ref.split(":").some(picksSecret)) ? undefined : refs && folders);
		}
		case "ls":
			// Its flags, their place or a "~" are what it can be told to change, not what a folder is called.
			return wordsOf(String(commandIn(args)).replace(/ ~/g, " ")) && found("ls", argumentsOf(words, only(/^-/)));
		case "cat":
			return found("read", argumentsOf(words, only(/^(?:--|-[a-zA-Z]+)$/)), 1);
		case "head":
		case "tail":
			return found(
				"read",
				argumentsOf(
					words,
					only(/^(?:--|-[qvfFr]+|-\d+f?|-[nc] ?[+-]?\d+[bkKMG]?|--(?:lines|bytes)=[+-]?\d+[bkKMG]?)$/, [
						"-n",
						"-c",
					]),
				),
				1,
			);
		case "grep":
		case "rg": {
			const isRg = name === "rg";
			// "-rne x" is "-rn -e x", but in "-ename x" the value is there already.
			const ends = isRg ? /^-[bchilnopqsuvwxFHILNPSU.0]+e$/ : /^-[abchilnoqrsvwxyzEFGHILPRSTUVZ]+e$/;
			const each = words.flatMap((word) => (ends.test(word) ? [word.slice(0, -1), "-e"] : [word]));
			const flags = isRg ? RG : GREP;
			// What looks like a flag and is a value, or a word after "--": which it is, is left to a person.
			if (each.some((word, at) => word === "--" || (flags.takes!.includes(word) && each[at + 1]?.startsWith("-"))))
				return undefined;
			const rest = argumentsOf(each, flags);
			const given = isRg ? /^(?:-e|--regexp|--files$)/ : /^(?:-[\da-zA-Z]*e|--regexp)/;
			const isGiven = each.some((word) => given.test(word));
			return found("search", isGiven ? rest : rest?.slice(1));
		}
		case "find":
			return found("search", argumentsOf(words, FIND));
		default:
			return undefined;
	}
}

/** A hidden file or folder (.env, .ssh, .git, Pi's own data), macOS' Library with its keychains, and names that speak of secrets. */
const HIDING =
	/^(?:\.(?!\.?$).*|library)$|^id_|secret|credential|passw|passphrase|token|key|vault|wallet|cert|netrc|mnemonic|kubeconfig|service.?account|cookie|login.?data|recovery|^g?shadow$|^auth\.json$|(?:^|[._-])(?:pass|pw|pwd|otp|rsa|seed)(?:[._-]|$)|\.(?:pem|der|p12|pfx|ppk|jks|kdbx?|gpg|asc|ovpn|tfstate)(?:\.|$)/i;
/** What is no file, and what the system connects to once it is looked at. */
const SYSTEM = /^\/(?:private\/)?(?:dev|proc|sys|net|network)(?:\/|$)/i;
/** Whether what stands at `path` may have to do with a secret, going by the names alone. */
export const mayHide = (path: string): boolean =>
	SYSTEM.test(path) || path.split(/[\\/]/).some((part) => HIDING.test(part));
