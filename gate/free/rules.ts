// What of a shell command a person is always asked about, also where the coordinator has a free hand: merging, tags and
// releases, publishing and deploying, pushes that overwrite or delete, production, Pi itself, secrets, deleting a database. What else
// destroys files is the plugin Guards' part. This reads words, so a command made to get past it can: it is no wall.
import { type Command, commandsOf, OPEN } from "./shell.ts";

const LONGEST = 20_000;
/** So many commands in one are read, those in the words of others too. */
const MOST = 500;
const set = (words: string) => new Set(words.split(" "));

/** Programs that reach another machine, a service people pay for or publish with, this machine's settings, or an agent without this gate. */
const ALWAYS = set(
	"ssh autossh sshpass tailscale vagrant limactl orb multipass utmctl mosh scp sftp ssh-copy-id ssh-add prod-vm-human xenia-gate nc ncat netcat telnet socat " +
		"pi pi-roam claude claude-code codex gemini gemini-cli pi-coding-agent aider amp opencode cursor-agent osascript open expect tmux screen parallel at batch " +
		"sudo su doas launchctl systemctl crontab security op pass vault sops printenv alias pkill killall glab hub dropdb " +
		"gpg age bw rclone s3cmd gsutil cf render argocd flux skaffold surge gh-pages eas-cli helmfile terragrunt kubectl oc helm terraform tofu pulumi ansible ansible-playbook cdk serverless sls sst " +
		"aws gcloud az doctl fly flyctl vercel netlify wrangler heroku firebase railway supabase eas fastlane " +
		"semantic-release release-it standard-version bumpp np goreleaser twine http https xh",
);
/** Programs that run what stands in their words. */
const WRAPS = set(
	"env command builtin exec nohup time timeout gtimeout nice ionice stdbuf setsid caffeinate arch fnm volta nvm xargs find fd watch " +
		"npx bunx pnpx uvx coproc script rtk direnv mise doppler dotenv bundle poetry pipx",
);
const SHELLS = set("sh bash zsh dash ksh fish csh tcsh");
const CODE = /^(?:node|nodejs|deno|bun|tsx|ts-node|python[\d.]*|ruby|perl|php)$/;
const RUNNERS = set("npm pnpm yarn bun make gmake just task rake gradle gradlew mvn mvnw ant invoke turbo nx lerna");
const PUBLISHERS = set("npm pnpm yarn bun cargo gem poetry uv hatch flit pdm changeset lerna");
const PUBLISHES = set(
	"publish unpublish version login logout adduser token owner access deprecate dist-tag team org yank push",
);
const CONTAINERS = set("docker podman nerdctl docker-compose");
const DATABASES = set(
	"psql pg_dump pg_restore mysql mysqldump mariadb mongosh mongo mongodump mongorestore redis-cli sqlcmd cqlsh mysqladmin pg_dumpall pgcli mycli",
);
/** Programs that only show, look for or check what their words name. */
const LOOKS = set(
	"echo printf ls cat head tail less wc stat file tree cd mkdir touch test [ rg grep egrep fgrep ag ack sed awk gawk jq yq sort uniq cut tr diff " +
		"vitest jest mocha pytest playwright tsc eslint biome prettier ruff mypy",
);
/** What a package manager does that ships nothing, whatever it names. */
const PACKS = set("view info show ls list outdated why install i add ci test t remove uninstall update audit pack");

/** A name that says that something is shipped or put back, and not one that only looks at that. */
const SHIPS = /(?:^|[._:-])(?:deploy|release|publish|rollback|promote|restore)(?:$|[._:-])/i;
const AND_THEN = /(?:^|[._:-])(?:and|then)(?:$|[._:-])/i;
const LOOKS_ON = /(?:^|[._:-])(?:tests?|spec|checks?|notes?|status|lint|dry-?run)(?:$|[._:-])/i;
/** The same as a task of Gradle and the like: publishToMavenCentral. */
const SHIPS_TASK = /(?:^|:)(?:deploy|release|publish|rollback|promote)[A-Z]/;
const ships = (word: string) =>
	!word.includes("/") && (SHIPS.test(word) || SHIPS_TASK.test(word)) && (!LOOKS_ON.test(word) || AND_THEN.test(word));
/** The same as an argument of a script. */
const SHIPS_WORD = /^(?:deploy|release|publish|rollback|promote|restore|prod|production)$/i;
/** Options whose next word is a name or a kind of build, and no order. */
const NAMES = /^(?:-[cktg]|--(?:configuration|config|mode|profile|grep|filter|test-name-pattern))$/;
const shipsTo = (word: string, at: number, all: readonly string[]) =>
	SHIPS_WORD.test(word.slice(word.lastIndexOf("=") + 1).replace(/^-{1,2}/, "")) &&
	(/prod/i.test(word) || !NAMES.test(all[at - 1] ?? ""));
const GATE = /^(?:[\w.-]*gate[\w.-]*install[\w.-]*|[\w.-]*install[\w.-]*gate[\w.-]*|gate\.sh)$/i;

/** Pi's own files and its program, by whatever way they are named. */
const PI =
	/Application Support(?:\/Pi)?(?:\/?$|\/Pi\/)|(?:^|\/)Pi\/pis(?:\/|$)|\.config\/pi(?:\/|$)|earendil-works\/pi-roam\/(?:bin|dist)(?:\/|$)|supervisor\.sock/i;
/** Its package as a whole: what only looks at it may name it. */
const PI_PACKAGE = /earendil-works\/pi-roam(?:@[^/]*)?\/?$/i;
const SECRET =
	/(?:^|[/=@:])(?:\.env(?:rc|[*?[{].*|\.(?!example$|sample$|template$)[\w.*?-]+)?|\.(?:ssh|aws|gnupg|kube|netrc|npmrc|pgpass|git-credentials)|id_(?:rsa|ed25519|ecdsa)|\.?(?:credentials|secrets?)\.(?:json|ya?ml|toml|env|txt)|\.?credentials|\.secrets?|secrets?\/(?!.*\.(?:[cm]?[jt]sx?|md)$).+|(?!process\.)[\w-]+\.env|\.dev\.vars|gh\/hosts\.yml|[\w.-]+\.(?:pem|p12|pfx|key|keychain(?:-db)?))(?:\/|$)/i;
/** What has git or docker do another thing than its words say. */
const STEERS = /^(?:DOCKER_(?:HOST|CONTEXT)|GIT_(?:SSH\w*|CONFIG_(?:COUNT|PARAMETERS|KEY_\d+|VALUE_\d+)))=/;
const DATABASE_URL =
	/^(?:[\w-]+=)?(?:postgres(?:ql)?|mysql|mariadb|mongodb(?:\+srv)?|rediss?|mssql|sqlserver|clickhouse):\/\//i;
/** What names the server of a database for the programs started with it. */
const DATABASE_AT =
	/^(?:PGHOST(?:ADDR)?|PGSERVICE|(?:DATABASE|DB|PG|POSTGRES|MYSQL|MONGO(?:DB)?|REDIS)_?(?:HOST|URL|URI|DSN))=(.*)$/s;
/** Files that hold a database or a copy of one, and the folders such things lie in. */
const DATA =
	/\.(?:db|sqlite3?|mdb|rdb|dump|sql|bak)(?:-wal|-shm)?$|(?:^|\/)(?:data|databases?|db|backups?|uploads|storage|pgdata)\/?\*?$/i;
/** A database itself: whatever is written there takes its place. */
const DATABASE_FILE = /\.(?:db|sqlite3?|mdb|rdb)$/i;
const DELETES = /\b(?:drop|truncate|flushall|flushdb|dropdatabase|deletemany)\b|\bdelete\s+from\b|\.drop\(/i;
/** A task that empties a database. */
const EMPTIES = /(?:^|:)(?:db|migrat(?:e|ion)|database|schema):(?:drop|reset|fresh|refresh|wipe|purge|truncate)/i;
/** A variable that is named like a secret, and what shows all of them. */
const SECRET_VALUE =
	/\$\{?[A-Z0-9_]*(?:TOKEN(?!S)|SECRET|PASS(?:W(?:OR)?D)?(?![A-Z])|_PAT(?![A-Z])|API_?KEY|PRIVATE_?KEY|ACCESS_?KEY|CREDENTIAL)/;
/** Code that shows all of them. */
const SHOWS_ALL = /\bprocess\.env\b(?!\s*(?:\?\.|[.[]))|\bos\.environ\b(?!\s*[.[])/;
/** Words in a comment or a label that have a program merge or ship. */
const ORDERS =
	/@(?:dependabot|renovate|mergify\w*|bors)\b|(?:^|[=\n])[ \t]*\/(?:merge|deploy|ship|release|promote)\b|^auto-?merge$/i;
/** The same matters in text that is no shell: code, or a file that is written. */
const TEXT = new RegExp(
	[
		String.raw`\bgh\W+(?:pr\W+(?:merge|close)|release\W+(?:create|edit|delete|upload)|workflow\W+run|secret|api)\b`,
		String.raw`\bgit\W+(?:push|tag)\b`,
		String.raw`\b(?:ssh|scp|sftp)['"]?[\s,]+['"]?[\w@-]`,
		String.raw`\bprod-vm-human\b|\bgate\.sh\b|\bgate-install`,
		String.raw`\bpi-roam\W+(?:plugin|apply|login|stop|restart|config|secret)\b`,
		String.raw`\b(?:npm|pnpm|yarn|cargo)\W+publish\b|\bdocker\W+push\b|\bapi\.github\.com\b`,
		String.raw`\brequests\.(?:post|put|patch|delete)\b|\bmethod['"]?\s*[:=]\s*['"](?:post|put|patch|delete)\b`,
	].join("|"),
	"i",
);

const isOption = (word: string) => word.startsWith("-");
/** Without its folder, and without the version that npx and the like take. */
const nameOf = (word: string) =>
	word
		.slice(word.lastIndexOf("/") + 1)
		.replace(/(.)@.*$/s, "$1")
		.toLowerCase();
/** A word that only the shell knows once it runs. */
const isOpen = (word: string) => !/^\[\[?$/.test(word) && (word.includes(OPEN) || /[*?[{]/.test(word));

const GIT = set(
	"add am annotate apply archive bisect blame branch cat-file check-ignore checkout cherry cherry-pick clean clone commit " +
		"config count-objects describe diff diff-tree fetch for-each-ref format-patch fsck gc grep hash-object help init log " +
		"ls-files ls-remote ls-tree merge merge-base merge-tree mv name-rev pull push range-diff rebase reflog remote reset " +
		"restore rev-list rev-parse revert rm shortlog show show-ref sparse-checkout stash status submodule switch " +
		"symbolic-ref tag update-index var verify-commit version whatchanged worktree write-tree",
);
const HARMLESS_SETTING =
	/^(?:user\.|color\.|advice\.|core\.quotepath|init\.defaultbranch|commit\.gpgsign|protocol\.version)/i;
const PUSH_OPTION = /^(?:-[uqvn]+|--(?:set-upstream|quiet|verbose|progress|no-progress|dry-run|porcelain))$/;
/** Names a push may not go to by itself: what others build on or ship from, and what may be a tag. */
const SHARED =
	/^(?:refs\/|HEAD$|@$|(?:main|master|trunk|dev|develop|next|live|nightly|latest|canary|edge|beta|production|prod|staging|stable|gh-pages|tag)$|(?:release|deploy|production|hotfix)(?:[/-]|$)|v?\d+(?:\.|$)|(?:.*[-_/@])?(?:v\d+(?:\.\d+)*|\d+\.\d+\.\d+)(?:[-.+][\w.]+)?$|(?:.*[-_/])?rc[-.]?\d+$)/i;
const pushes = (args: readonly string[]): boolean => {
	if (args.some((arg) => isOption(arg) && !PUSH_OPTION.test(arg))) return true;
	const [remote, ...refs] = args.filter((arg) => !isOption(arg));
	// Without a name, only git knows what goes where.
	if (remote === undefined || refs.length === 0 || !/^[\w.-]+$/.test(remote)) return true;
	return refs.some((ref) => {
		const [, to] = /^(?:[\w./-]+:)?([\w./-]+)$/.exec(ref) ?? [];
		return to === undefined || SHARED.test(to);
	});
};
const TAG_LISTS =
	/^(?:-l|--list|-n\d*|--(?:points-at|contains|no-contains|merged|no-merged|sort|format|column|ignore-case)(?:=.*)?)$/;
const tags = ([first, ...rest]: readonly string[]): boolean =>
	first !== undefined && (!TAG_LISTS.test(first) || rest.some((arg) => isOption(arg) && !TAG_LISTS.test(arg)));
const configures = (args: readonly string[]): boolean => {
	const [first, ...rest] = args.filter((arg) => !isOption(arg));
	if (first === undefined || first === "get" || first === "list" || args.some((arg) => /^--(?:get|list)/.test(arg)))
		return false;
	const isRead = rest.length === 0 && !args.some((arg) => /^--(?:unset|remove|add|replace|edit)|^-e$/.test(arg));
	const key = first === "set" || first === "unset" ? rest[0] : first;
	return !isRead && !HARMLESS_SETTING.test(key ?? "");
};

const GH: ReadonlyMap<string, ReadonlySet<string>> = new Map([
	["pr", set("view list diff checks status create comment edit checkout")],
	["issue", set("view list status create comment edit")],
	["run", set("view list watch download")],
	["release", set("view list download")],
	["repo", set("view list clone")],
	["workflow", set("view list")],
	["auth", set("status")],
	["label", set("list")],
	["cache", set("list")],
	["ruleset", set("view list check")],
	["gist", set("view list")],
	["search", set("code commits issues prs repos")],
]);
function asksGithub(words: readonly string[]): boolean {
	const [thing, verb = "", ...rest] = words;
	if (thing === undefined || /^(?:--version|version|--help|help|status)$/.test(thing)) return false;
	if (words.some((word) => ORDERS.test(word))) return true;
	if (thing !== "api")
		return GH.get(thing)?.has(verb) !== true || (thing === "auth" && rest.some((word) => /^-t|^--show/.test(word)));
	const args = words.slice(1);
	if (args.includes(OPEN)) return true;
	const methods = args.flatMap((arg, at) => {
		const [, given] = /^(?:-[a-zA-Z]*?X|--method)=?(.*)$/.exec(arg) ?? [];
		return given === undefined ? [] : [given || (args[at + 1] ?? "")];
	});
	if (methods.some((method) => !/^get$/i.test(method)) || args.some((arg) => arg.startsWith("--input"))) return true;
	const isGraph = args.some((arg) => /^\/?graphql$/.test(arg));
	if (isGraph)
		return args.some(
			(arg) =>
				/mutation/i.test(arg) ||
				(/^(?:-[a-zA-Z]*[fF]|--(?:raw-)?field=)?query=/.test(arg) && (arg.includes(OPEN) || arg.includes("@"))),
		);
	return methods.length === 0 && args.some((arg) => /^-[a-zA-Z]*[fF]|^--(?:raw-)?field/.test(arg));
}

const sends = (name: string, args: readonly string[]): boolean =>
	name === "wget"
		? args.some((arg) => /^--(?:post|method|body)/.test(arg))
		: args.some(
				(arg, at) =>
					/^-[a-zA-Z]*[dFTK]|^--(?:data|form|json|upload-file|config|unix-socket|abstract-unix-socket)/.test(
						arg,
					) ||
					(/^(?:-[a-zA-Z]*X|--request)/.test(arg) &&
						!/^(?:get|head|options)$/i.test(
							arg.replace(/^(?:-[a-zA-Z]*X|--request)=?/, "") || (args[at + 1] ?? ""),
						)),
			);
const LOCAL = /^(?:localhost|127\.\d+\.\d+\.\d+|::1|\/.*)$/i;
const isLocal = (host: string) => host === "" || LOCAL.test(host.replace(/[[\]]/g, ""));
/** A database that isn't plainly one of this machine. */
const isAway = (args: readonly string[]): boolean =>
	args.some((arg, at) => {
		const [, url] = /:\/\/(?:[^@/]*@)?(\[[^\]]*\]|[^:/?]*)/.exec(arg) ?? [];
		const [, flag] = /^(?:-h|--host)=?(.*)$/.exec(arg) ?? [];
		const [, named] = /(?:^|[\s=])host(?:addr)?\s*=\s*'?([^\s']+)/.exec(arg) ?? [];
		const host = url ?? named ?? (flag === undefined ? undefined : flag || (args[at + 1] ?? ""));
		return arg.includes(OPEN) || /(?:^|\s)service\s*=/.test(arg) || (host !== undefined && !isLocal(host));
	});
/** What is set for a program that it may reach another machine's database with. */
const setsAway = (word: string): boolean => {
	const [, at] = DATABASE_AT.exec(word) ?? [];
	if (at !== undefined && /^(?:file|sqlite):/.test(at)) return false;
	if (at !== undefined && !at.includes("://"))
		return word.startsWith("PGSERVICE") || at.includes(OPEN) || !isLocal(at);
	return (at !== undefined || DATABASE_URL.test(word)) && isAway([word]);
};

const REMOVES = /^(?:-delete|(?:.*\/)?(?:rm|unlink|shred|truncate))$/;
/** Alone each of these shows what is set, keys too. */
const showsAll = ([program = "", ...args]: readonly string[]): boolean => {
	const name = nameOf(program);
	if (name === "set") return args.length === 0;
	if (name === "env") return args.every((arg) => isOption(arg) || /^\w+=/.test(arg));
	return /^(?:export|declare|typeset)$/.test(name) && args.every(isOption);
};

class Judge {
	#left = MOST;

	/** Whether a person is asked about the script "text". */
	script(text: string, depth: number): boolean {
		const commands = text.length > LONGEST || SECRET_VALUE.test(text) ? undefined : commandsOf(text, depth);
		if (commands === undefined) return true;
		const names = (program: RegExp, word: RegExp) =>
			commands.some(({ words }) => program.test(nameOf(words[0] ?? "")) && words.some((one) => word.test(one)));
		// What one finds, another removes.
		if (names(/^xargs$/, REMOVES) && names(/^(?:find|fd|ls|git|echo|printf)$/, DATA)) return true;
		if (names(/^rm$/, REMOVES) && names(/^for$/, DATA)) return true;
		return commands.some((command) => this.#command(command, depth));
	}

	#command({ words, input, files }: Command, depth: number): boolean {
		const all = [...words, ...files];
		if (all.some((word) => PI.test(word) || SECRET.test(word))) return true;
		if (words.some(setsAway)) return true;
		if (files.some((file) => /(?:^|\/)\.pi(?:\/|$)/.test(file))) return true;
		if (words.some((word) => STEERS.test(word))) return true;
		const writesNothing = /^(?::|true|)$/.test(words[0] ?? "");
		if (files.some((file) => DATABASE_FILE.test(file) || (writesNothing && DATA.test(file)))) return true;
		const own = words.slice(words.findIndex((word) => !/^\w+\+?=/.test(word)));
		if (words.every((word) => /^\w+\+?=/.test(word))) return false;
		const [name = ""] = own.map(nameOf);
		// A message to git or GitHub may speak of anything.
		if (CODE.test(name) && input.some((text) => SHOWS_ALL.test(text))) return true;
		if (
			own.some(
				(word, at) => nameOf(word) === "manage.py" && /^(?:flush|reset_db|reset_schema)$/.test(own[at + 1] ?? ""),
			)
		)
			return true;
		if (own.includes("/dev/null") && own.some((word) => DATABASE_FILE.test(word))) return true;
		const isData = (word: string) => /^(?:psql|mysql|mariadb|sqlite3|mongosh?|sqlcmd|cqlsh)$/.test(nameOf(word));
		if (input.some((text) => text === OPEN || DELETES.test(text)) && own.some(isData)) return true;
		if (!LOOKS.has(name) && name !== "git" && name !== "gh" && own.some((word) => EMPTIES.test(word))) return true;
		// As a word to look for it is no folder.
		const seeks = /^(?:rg|grep|ag|ack|git|gh|echo|printf)$/.test(name);
		if (own.some((word, at) => at > 0 && /(?:^|\/)secrets?\/?$/i.test(word) && !(seeks && !word.includes("/"))))
			return true;
		const isNote =
			/^(?:cat|tee)$/.test(name) && files.length > 0 && files.every((file) => /\.(?:md|txt)$/.test(file));
		if (!SHELLS.has(name) && name !== "git" && name !== "gh" && !isNote && input.some((text) => TEXT.test(text)))
			return true;
		if (!LOOKS.has(name) && name !== "git" && words.some((word) => PI_PACKAGE.test(word))) return true;
		if (name === "cd" && words.some((word) => PI_PACKAGE.test(word))) return true;
		if (SHELLS.has(name)) return this.#shell(own, input, depth);
		if (CODE.test(name) && own.slice(1).every((word) => word === "-" || word.startsWith("--")) && input.length === 0)
			return !own.slice(1).some((word) => /^--(?:version|help|test|run|check)/.test(word));
		return WRAPS.has(name) ? this.#inside(own, depth) : this.#program(own, depth);
	}

	/** What stands in the words of a command that runs them: wherever in them it begins. */
	#inside(words: readonly string[], depth: number): boolean {
		const given = nameOf(words[0]!) === "xargs" ? [...words, OPEN] : words;
		if (nameOf(words[0]!) === "command" && /^-[vV]$/.test(words[1] ?? "")) return false;
		if (showsAll(words)) return true;
		const isSearch = /^(?:find|fd)$/.test(nameOf(words[0]!));
		const first = isSearch
			? given[given.findIndex((word) => /^(?:-exec|-execdir|-ok|-okdir|-x|-X|--exec|--exec-batch)$/.test(word)) + 1]
			: given.slice(1).find((word) => !/^-|^\w+=|^\d+(?:\.\d+)?[smhd]?$|^(?:\{\}|%)$/.test(word));
		if (first !== undefined && first !== given[0] && first !== OPEN && isOpen(nameOf(first))) return true;
		if (isSearch && given.some((word) => REMOVES.test(word)) && given.some((word) => DATA.test(word))) return true;
		// What it runs only looks or tests, so its words are no commands.
		const from = first === undefined ? -1 : given.indexOf(first);
		const isOne = !isSearch || given.filter((word) => /^-(?:exec|ok)(?:dir)?$/.test(word)).length === 1;
		const isPlain =
			WRAPS.has(nameOf(words[0]!)) && isOne && (from === 1 || isSearch || /^-\d$/.test(given[from - 1] ?? ""));
		if (from > 0 && isPlain && LOOKS.has(nameOf(first!)) && !nameOf(first!).endsWith("awk")) return false;
		return given.some((word, at) => {
			if (at === 0) return false;
			// Text in brackets and the like is no command.
			const isRead = /\s/.test(word) && commandsOf(word, depth + 1) !== undefined;
			if (/\s/.test(word) && (isRead ? this.script(word, depth + 1) : TEXT.test(word))) return true;
			const name = nameOf(word);
			if (isOpen(name) || isOption(word)) return false;
			return SHELLS.has(name) ? this.#shell(given.slice(at), [], depth) : this.#program(given.slice(at), depth);
		});
	}

	#shell(words: readonly string[], input: readonly string[], depth: number): boolean {
		let at = 1;
		let isText = false;
		let isStdin = false;
		for (; /^[-+]./.test(words[at] ?? ""); at++) {
			const word = words[at]!;
			if (word === "--") {
				at++;
				break;
			}
			if (/^--(?:version|help)$/.test(word)) return false;
			// A file or a text that it runs besides.
			if (/^--(?:rcfile|init-file|init-command)/.test(word) || (/^-C/.test(word) && nameOf(words[0]!) === "fish"))
				return true;
			if (/^--command/.test(word)) {
				if (word.includes("=")) return this.script(word.slice(word.indexOf("=") + 1), depth + 1);
				isText = true;
			}
			if (word.startsWith("--")) continue;
			if (word.includes("c")) isText = true;
			else if (word.startsWith("-") && word.includes("n")) return false;
			if (word.includes("s")) isStdin = true;
			// "-o" and "-O" take the next word each, also among others: -euo pipefail.
			at += word.match(/o/gi)?.length ?? 0;
		}
		if (isText) return words[at] === undefined || this.script(words[at], depth + 1);
		if (words[at] !== undefined && !isStdin) return this.#file(words.slice(at));
		// What it reads from elsewhere nobody has seen.
		return input.length === 0 || input.some((text) => text === OPEN || this.script(text, depth + 1));
	}
	/** A script by its file, which isn't read: by its name and arguments alone. */
	#file([file = "", ...args]: readonly string[]): boolean {
		const name = nameOf(file);
		return (
			name.includes(OPEN) ||
			name === "-" ||
			name === "stdin" ||
			GATE.test(name) ||
			ALWAYS.has(name.replace(/\.[cm]?js$/, "")) ||
			ships(name) ||
			SHIPS_TASK.test(file.slice(file.lastIndexOf("/") + 1)) ||
			/(?:^|[._-])prod(?:uction)?(?:$|[._-])/i.test(name) ||
			(ships(file.split("/").at(-2) ?? "") && !LOOKS_ON.test(name)) ||
			args.some((arg) => shipsTo(arg, 0, []))
		);
	}

	#program(words: readonly string[], depth: number): boolean {
		if (--this.#left < 0) return true;
		const [program = "", ...args] = words;
		const name = nameOf(program);
		const isPack = /^(?:npm|pnpm|yarn|bun)$/.test(name);
		const operands = args.filter(
			(arg, at) =>
				!isOption(arg) &&
				!(
					isPack &&
					(name === "npm" ? /^(?:-[wC]|--(?:workspace|prefix))$/ : /^(?:-[CF]|--(?:dir|filter|cwd))$/).test(
						args[at - 1] ?? "",
					)
				),
		);
		if (isOpen(name) || ALWAYS.has(name) || GATE.test(name) || name.startsWith("mkfs")) return true;
		if (name === "git") return this.#git(args, depth);
		if (name === "gh") return asksGithub(args);
		if (showsAll(words)) return true;
		if (name === "eval") return this.script(args.join(" "), depth + 1);
		if (name === "trap") return operands.length > 1 && this.script(operands[0]!, depth + 1);
		if (name === "source" || name === ".") return this.#file(args);
		if (name === "curl" || name === "wget")
			return sends(name, args) || operands.some((arg) => /\bhooks?\b|webhook|\/deploy\b/i.test(arg));
		if (/^(?:awk|gawk|mawk)$/.test(name)) return args.some((arg) => /\bsystem\s*\(|\|&?\s*"(?=[\w/])/.test(arg));
		if (/^(?:rm|unlink|truncate|shred|srm|rmdir)$/.test(name))
			return operands.some((arg) => DATA.test(arg) && !/^(?:\/private)?\/tmp\/./.test(arg));
		if (LOOKS.has(name)) return false;
		if (name === "rsync") return args.some((arg) => /^[^/]*:/.test(arg) || arg.includes(OPEN));
		if (DATABASES.has(name))
			return (
				isAway(args) ||
				name.endsWith("restore") ||
				// It reads what to do from elsewhere.
				(/^(?:psql|mysql|mariadb)$/.test(name) &&
					!args.some((arg) => /^(?:-[a-zA-Z]*[celV]|--(?:command|execute|list|version|help))/.test(arg))) ||
				args.some((arg) => DELETES.test(arg) || /^(?:-[a-zA-Z]*f|--file)/.test(arg))
			);
		if (name === "sqlite3")
			return (
				(operands.length < 2 && !/^--?(?:version|help)$/.test(args[0] ?? "")) ||
				args.some((arg) => DELETES.test(arg))
			);
		if (CONTAINERS.has(name)) {
			if (/^(?:push|login|context|stack|service|swarm|secret)$/.test(operands[0] ?? "")) return true;
			if (
				/^(?:rm|volume|system)$/.test(operands[0] ?? "") &&
				!/^(?:ls|inspect|create|df|info)$/.test(operands[1] ?? "")
			)
				return true;
			if (operands.includes("down") && args.some((arg) => /^(?:-v|--volumes)$/.test(arg))) return true;
			if (args.some((arg) => /^(?:-H|--host|--context|--push)/.test(arg) || arg === "push") || args[0] === "-c")
				return true;
			return /^(?:run|exec|compose)$/.test(operands[0] ?? "") && this.#inside(words, depth);
		}
		const [first = "", second = ""] = operands;
		const packs = /^(?:npm|pnpm|yarn|bun|cargo|gem)$/.test(name) && PACKS.has(first);
		if (PUBLISHERS.has(name) && !packs && (PUBLISHES.has(first) || (PUBLISHES.has(second) && first !== "run")))
			return true;
		if (packs) return false;
		if (RUNNERS.has(name)) {
			const own = operands.slice(0, args.includes("--") ? args.slice(0, args.indexOf("--")).length : undefined);
			if (own.some((arg) => ships(arg) || shipsTo(arg, 0, []))) return true;
			if (/^(?:make|gmake|just|task)$/.test(name) && own.some((arg) => /(?:^|[._:-])(?:push|upload)$/.test(arg)))
				return true;
		}
		// The program of a package, called without "exec".
		if (/^(?:pnpm|yarn|bun)$/.test(name) && first !== "" && ALWAYS.has(nameOf(first))) return true;
		if (/^(?:npm|pnpm|yarn|bun|uv)$/.test(name) && /^(?:exec|x|dlx|run)$/.test(operands[0] ?? ""))
			return this.#inside(args, depth);
		if (CODE.test(name)) {
			const module = name.startsWith("python") ? args.indexOf("-m") : -1;
			if (module >= 0 && args.slice(0, module).every(isOption)) return this.#program(args.slice(module + 1), depth);
			if (args.some((arg) => TEXT.test(arg))) return true;
			if (args.some((arg) => SHOWS_ALL.test(arg))) return true;
			if (args.slice(0, first === "" ? undefined : args.indexOf(first)).includes("--test")) return false;
			const isCode = args.some((arg) => /^-[a-zA-Z]*[cep]$|^--(?:eval|print)/.test(arg));
			return !isCode && operands.length > 0 && this.#file(operands);
		}
		// A script of a repository, by the name it goes by.
		if (program.includes("/")) return this.#file(words);
		return ships(name) || args.some((arg, at) => (arg === first || arg === second) && shipsTo(arg, at, args));
	}

	#git(words: readonly string[], depth: number): boolean {
		let at = 0;
		for (; isOption(words[at] ?? ""); at++) {
			const word = words[at]!;
			if (word === "-C") at++;
			else if (word === "-c") {
				if (!HARMLESS_SETTING.test(words[++at] ?? "")) return true;
			} else if (!/^(?:--no-pager|-P|--version|--help|--no-optional-locks|--(?:git-dir|work-tree)=.*)$/.test(word))
				return true;
		}
		const [verb, ...args] = words.slice(at);
		if (verb === undefined) return false;
		if (!GIT.has(verb)) return true;
		if (verb === "push") return pushes(args);
		if (verb === "tag") return tags(args);
		if (verb === "config") return configures(args);
		if (verb === "remote")
			return args[0] === "set-url" || args.includes("--push") || args.some((arg) => arg.startsWith("--mirror"));
		if ((verb === "submodule" && args.includes("foreach")) || (verb === "bisect" && args[0] === "run"))
			return this.#inside(args, depth);
		if (verb !== "rebase")
			return args.some(
				(arg) => /^--(?:upload-pack|exec|open-files-in-pager)|^-O/.test(arg) || (verb === "clone" && arg === "-u"),
			);
		const steps = args.join("\n").matchAll(/(?:^|\n)(?:-x|--exec)[=\n]?([^\n]+)/g);
		return [...steps].some(([, step]) => this.script(step!, depth + 1));
	}
}

/** Whether a person is asked about "command" also where the coordinator has a free hand; so they are where it can't be read whole. */
export const alwaysAsks = (command: string): boolean => command.includes(OPEN) || new Judge().script(command, 0);
