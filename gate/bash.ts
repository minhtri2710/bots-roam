// Which bash commands surely only read, pure: one simple command from a short list, every word of it known. What is read here
// is written anew with each word in quotes, so the shell runs what was read and nothing it could read otherwise. All else, also
// what is harmless but not understood, is for a person to answer.
import { GH_ENV, GIT_ENV, GIT_OPTIONS } from "../looks/run.ts";
import { GIT_REF, NUMBER } from "./look.ts";

/** `run`: the command as it is to run. `paths`: what it looks at, from the folder it runs in. */
export type Read = { readonly run: string; readonly paths: readonly string[] };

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

/** What a call of bash reads, and nothing else; undefined where that isn't sure. */
export function readOf(args: object): Read | undefined {
	const { command, timeout, ...others } = args as { command?: unknown; timeout?: unknown };
	if (typeof command !== "string" || Object.keys(others).length > 0) return undefined;
	if (timeout !== undefined && typeof timeout !== "number") return undefined;
	const [name, ...words] = wordsOf(command) ?? [];
	switch (name) {
		case "git":
			return git(words);
		case "gh":
			return gh(words);
		case "ls":
			return files(name, words, only(/^-[1aAdFhlprStu]+$/), 0);
		case "wc":
			return files(name, words, only(/^-[clmw]+$/), 1);
		case "pwd":
			return words.length === 0 ? { run: "pwd", paths: [] } : undefined;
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
