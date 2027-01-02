// What of a shell command a person is always asked about, also where the coordinator has a free hand: merging, tags and
// releases, publishing and deploying, pushes that overwrite or delete, production, Pi itself, secrets. What destroys files or
// data is the plugin Guards' part. This reads words, so a command made to get past it can: it is no wall.
import { type Command, commandsOf, OPEN } from "./shell.ts";

const LONGEST = 20_000;
/** So many commands in one are read, those in the words of others too. */
const MOST = 500;
const set = (words: string) => new Set(words.split(" "));

/** Programs that reach another machine, a service people pay for or publish with, this machine's settings, or an agent without this gate. */
const ALWAYS = set(
	"ssh autossh mosh scp sftp ssh-copy-id ssh-add prod-vm-human xenia-gate nc ncat netcat telnet socat " +
		"pi pi-roam claude codex gemini opencode cursor-agent osascript open expect tmux screen parallel at batch " +
		"sudo su doas launchctl systemctl crontab security op pass vault alias " +
		"kubectl oc helm terraform tofu pulumi ansible ansible-playbook cdk serverless sls sst " +
		"aws gcloud az doctl fly flyctl vercel netlify wrangler heroku firebase railway supabase eas fastlane " +
		"semantic-release goreleaser twine http https xh",
);
/** Programs that run what stands in their words. */
const WRAPS = set(
	"env command builtin exec nohup time timeout gtimeout nice ionice stdbuf setsid caffeinate arch xargs find fd watch " +
		"npx bunx pnpx uvx coproc",
);
const SHELLS = set("sh bash zsh dash ksh fish");
const CODE = /^(?:node|nodejs|deno|bun|tsx|ts-node|python[\d.]*|ruby|perl|php)$/;
const RUNNERS = set("npm pnpm yarn bun make gmake just task rake gradle gradlew mvn mvnw ant invoke turbo nx lerna");
const PUBLISHERS = set("npm pnpm yarn bun cargo gem poetry uv hatch flit pdm changeset lerna");
const PUBLISHES = set(
	"publish unpublish version login logout adduser token owner access deprecate dist-tag team org yank push",
);
const CONTAINERS = set("docker podman nerdctl docker-compose");
const DATABASES = set("psql pg_dump pg_restore mysql mysqldump mariadb mongosh mongo mongodump mongorestore redis-cli");

/** A name that says that something is shipped or put back, and not one that only looks at that. */
const SHIPS = /(?:^|[._:-])(?:deploy|release|publish|rollback|promote|restore)(?:$|[._:-])/i;
const LOOKS_ON = /(?:^|[._:-])(?:tests?|spec|checks?|notes?|status|lint|dry-?run)(?:$|[._:-])/i;
const ships = (word: string) => !word.includes("/") && SHIPS.test(word) && !LOOKS_ON.test(word);
/** The same as an argument of a script. */
const SHIPS_TO = /^(?:-*[\w-]+=)?-*(?:deploy|release|publish|rollback|promote|restore|prod|production)$/i;
const GATE = /^(?:[\w.-]*gate[\w.-]*install[\w.-]*|[\w.-]*install[\w.-]*gate[\w.-]*|gate\.sh)$/i;

/** Pi's own files and its program, by whatever way they are named. */
const PI =
	/(?:Application Support\/Pi|\.config\/pi)(?:\/|$)|earendil-works\/pi-roam\/(?:bin|dist\/main)|supervisor\.sock/i;
const SECRET =
	/(?:^|[/=@:])(?:\.env(?:\.(?!example$|sample$|template$)[\w.-]+)?|\.(?:ssh|aws|gnupg|kube|netrc|npmrc|pgpass|git-credentials)|id_(?:rsa|ed25519|ecdsa)|[\w.-]+\.(?:pem|p12|pfx|key|keychain(?:-db)?))(?:\/|$)/i;
/** What has git or docker do another thing than its words say. */
const STEERS = /^(?:DOCKER_(?:HOST|CONTEXT)|GIT_(?:SSH\w*|CONFIG_(?:COUNT|PARAMETERS|KEY_\d+|VALUE_\d+)))=/;
/** The same matters in text that is no shell: code, or a file that is written. */
const TEXT = new RegExp(
	[
		String.raw`\bgh\W+(?:pr\W+(?:merge|close)|release\W+(?:create|edit|delete|upload)|workflow\W+run|secret|api)\b`,
		String.raw`\bgit\W+(?:push|tag)\b`,
		String.raw`\b(?:ssh|scp|sftp)['"]?[\s,]+['"]?[\w@-]`,
		String.raw`\bprod-vm-human\b|\bgate\.sh\b|\bgate-install`,
		String.raw`\bpi-roam\W+(?:plugin|apply|login|stop|restart|config|secret)\b`,
		String.raw`\b(?:npm|pnpm|yarn|cargo)\W+publish\b|\bdocker\W+push\b|\bapi\.github\.com\b`,
	].join("|"),
	"i",
);

const isOption = (word: string) => word.startsWith("-");
const nameOf = (word: string) => word.slice(word.lastIndexOf("/") + 1).toLowerCase();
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
	/^(?:refs\/|HEAD$|@$|(?:main|master|trunk|develop|production|prod|staging|stable|gh-pages)$|(?:release|deploy|production|hotfix)(?:[/-]|$)|v?\d)/i;
const pushes = (args: readonly string[]): boolean => {
	if (args.some((arg) => isOption(arg) && !PUSH_OPTION.test(arg))) return true;
	const [remote, ...refs] = args.filter((arg) => !isOption(arg));
	// Without a name, only git knows what goes where.
	if (remote === undefined || refs.length === 0 || !/^[\w.-]+$/.test(remote)) return true;
	return refs.some((ref) => !/^[\w./-]+$/.test(ref) || SHARED.test(ref));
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
	if (thing !== "api")
		return GH.get(thing)?.has(verb) !== true || (thing === "auth" && rest.some((word) => /^-t|^--show/.test(word)));
	const args = words.slice(1);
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
/** A database that isn't plainly one of this machine. */
const isAway = (args: readonly string[]): boolean =>
	args.some((arg, at) => {
		const [, url] = /:\/\/(?:[^@/]*@)?(\[[^\]]*\]|[^:/?]*)/.exec(arg) ?? [];
		const [, flag] = /^(?:-h|--host)=?(.*)$/.exec(arg) ?? [];
		const host = url ?? (flag === undefined ? undefined : flag || (args[at + 1] ?? ""));
		return arg.includes(OPEN) || (host !== undefined && host !== "" && !LOCAL.test(host.replace(/[[\]]/g, "")));
	});

class Judge {
	#left = MOST;

	/** Whether a person is asked about the script "text". */
	script(text: string, depth: number): boolean {
		const commands = text.length > LONGEST ? undefined : commandsOf(text, depth);
		return commands === undefined || commands.some((command) => this.#command(command, depth));
	}

	#command({ words, input, files }: Command, depth: number): boolean {
		const all = [...words, ...files];
		if (all.some((word) => PI.test(word) || SECRET.test(word))) return true;
		if (files.some((file) => /(?:^|\/)\.pi(?:\/|$)/.test(file))) return true;
		if (words.some((word) => STEERS.test(word))) return true;
		const own = words.slice(words.findIndex((word) => !/^\w+\+?=/.test(word)));
		if (words.every((word) => /^\w+\+?=/.test(word))) return false;
		const [name = ""] = own.map(nameOf);
		// A message to git or GitHub may speak of anything.
		if (!SHELLS.has(name) && name !== "git" && name !== "gh" && input.some((text) => TEXT.test(text))) return true;
		if (SHELLS.has(name)) return this.#shell(own, input, depth);
		if (CODE.test(name) && own.slice(1).every((word) => word === "-" || word.startsWith("--")) && input.length === 0)
			return !own.slice(1).some((word) => /^--(?:version|help|test|run|check)/.test(word));
		return WRAPS.has(name) ? this.#inside(own, depth) : this.#program(own, depth);
	}

	/** What stands in the words of a command that runs them: wherever in them it begins. */
	#inside(words: readonly string[], depth: number): boolean {
		const given = nameOf(words[0]!) === "xargs" ? [...words, OPEN] : words;
		const isSearch = /^(?:find|fd)$/.test(nameOf(words[0]!));
		const first = isSearch
			? given[given.findIndex((word) => /^(?:-exec|-execdir|-ok|-okdir|-x|-X|--exec|--exec-batch)$/.test(word)) + 1]
			: given.slice(1).find((word) => !/^-|^\w+=|^\d+(?:\.\d+)?[smhd]?$|^(?:\{\}|%)$/.test(word));
		if (first !== undefined && first !== given[0] && first !== OPEN && isOpen(nameOf(first))) return true;
		return given.some((word, at) => {
			if (at === 0) return false;
			if (/\s/.test(word) && this.script(word, depth + 1)) return true;
			const name = nameOf(word);
			if (isOpen(name) || isOption(word)) return false;
			return SHELLS.has(name) ? this.#shell(given.slice(at), [], depth) : this.#program(given.slice(at), depth);
		});
	}

	#shell(words: readonly string[], input: readonly string[], depth: number): boolean {
		const at = words.findIndex((word, index) => index > 0 && !/^[-+]/.test(word));
		const options = words.slice(1, at < 0 ? undefined : at);
		if (options.some((word) => /^(?:--version|--help)$/.test(word))) return false;
		if (options.some((word) => /^-[a-zA-Z]*c/.test(word))) return at < 0 || this.script(words[at]!, depth + 1);
		if (at >= 0 && !options.includes("-s")) return this.#file(words.slice(at));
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
			ships(name) ||
			args.some((arg) => SHIPS_TO.test(arg))
		);
	}

	#program(words: readonly string[], depth: number): boolean {
		if (--this.#left < 0) return true;
		const [program = "", ...args] = words;
		const name = nameOf(program);
		const operands = args.filter((arg) => !isOption(arg));
		if (isOpen(name) || ALWAYS.has(name) || GATE.test(name) || name.startsWith("mkfs")) return true;
		if (name === "git") return this.#git(args, depth);
		if (name === "gh") return asksGithub(args);
		if (name === "eval") return this.script(args.join(" "), depth + 1);
		if (name === "trap") return operands.length > 1 && this.script(operands[0]!, depth + 1);
		if (name === "source" || name === ".") return this.#file(args);
		if (name === "curl" || name === "wget") return sends(name, args);
		if (name === "rsync") return args.some((arg) => /^[^/]*:/.test(arg) || arg.includes(OPEN));
		if (DATABASES.has(name)) return isAway(args);
		if (CONTAINERS.has(name)) {
			if (/^(?:push|login|context|stack|service|swarm|secret)$/.test(operands[0] ?? "")) return true;
			if (args.some((arg) => /^(?:-H|--host|--context|--push)/.test(arg) || arg === "push")) return true;
			return /^(?:run|exec|compose)$/.test(operands[0] ?? "") && this.#inside(args, depth);
		}
		if (PUBLISHERS.has(name) && operands.some((arg) => PUBLISHES.has(arg))) return true;
		if (RUNNERS.has(name) && operands.some(ships)) return true;
		if (/^(?:npm|pnpm|yarn|bun|uv)$/.test(name) && /^(?:exec|x|dlx|run)$/.test(operands[0] ?? ""))
			return this.#inside(args, depth);
		if (CODE.test(name)) {
			if (args.some((arg) => TEXT.test(arg))) return true;
			const isCode = args.some((arg) => /^-[a-zA-Z]*[cep]$|^--(?:eval|print)/.test(arg));
			return !isCode && operands.length > 0 && this.#file(operands);
		}
		// A script of a repository, by the name it goes by.
		return program.includes("/") ? this.#file(words) : ships(name);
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
		if (verb === "remote") return args.includes("--push") || args.some((arg) => arg.startsWith("--mirror"));
		if ((verb === "submodule" && args.includes("foreach")) || (verb === "bisect" && args[0] === "run"))
			return this.#inside(args, depth);
		const [, steps] = (verb === "rebase" && /(?:^|\n)(?:-x|--exec)[=\n]?([^\n]+)/.exec(args.join("\n"))) || [];
		return steps !== undefined && this.script(steps, depth + 1);
	}
}

/** Whether a person is asked about "command" also where the coordinator has a free hand; so they are where it can't be read whole. */
export const alwaysAsks = (command: string): boolean => command.includes(OPEN) || new Judge().script(command, 0);
