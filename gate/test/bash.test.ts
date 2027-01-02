// Which bash commands pass, and that what runs for them starts no program a repository names.
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "node:test";
import { mayHide, readOf } from "../bash.ts";

const READS = [
	...["git log", "git log --oneline -5", "git log -n 5 main..fix/cart", "git --no-pager log --format='%h %an: %s'"],
	...["git -C web log --since='2 weeks ago'", "git rev-parse HEAD", "git rev-parse --short 'HEAD^{commit}'"],
	...["git merge-base main HEAD", "gh pr view 12", "gh pr view 12 --json title,state -R a/b", "gh pr checks 12"],
	...["gh pr view https://github.com/a/b/pull/1 --comments", "ls", "ls -la src 'a b'", "wc -l README.md", "pwd"],
];
const ASKS = [
	// More than one command, or one in another.
	...[
		"ls; id",
		"ls && id",
		"ls || id",
		"ls & id",
		"ls &",
		"ls | sh",
		"ls\nid",
		"ls\rid",
		"ls\n",
		"ls \\\nid",
		"(ls)",
		"{ ls; }",
	],
	...["ls $(id)", "ls `id`", 'ls "$(id)"', 'ls "`id`"', "ls <(id)", "! ls", "ls #x", "git log\0id"],
	// To and from files.
	...["ls > x", "ls >> x", "ls 2>x", "wc -l < x", "wc <<< x", "git log >x"],
	// What the shell makes of a word.
	...[
		"ls $HOME",
		`ls \${HOME}`,
		'ls "$HOME"',
		"ls *",
		"ls a?",
		"ls [ab]",
		"ls {a,b}",
		"ls ~",
		"ls ~/x",
		"ls '~'x$A",
		"ls 'a",
		"ls \\a",
	],
	...[
		"ls $'a'",
		"git log HEAD@{1",
		"PATH=. ls",
		"GIT_PAGER=id git log",
		"env ls",
		"command ls",
		"sudo ls",
		"/bin/ls",
		"./ls",
	],
	...["l\u200bs", "ls \u00a0-la", "ls\t-la"],
	// Programs, by an option or the configuration.
	...[
		"git -c core.pager=id log",
		"git -c alias.log=!id log",
		"git --config-env=a=b log",
		"git --exec-path=. log",
		"git -p log",
	],
	...[
		"git --git-dir=x log",
		"git --work-tree=x log",
		"git -C a -C b log",
		"git -C -c log",
		"git -C",
		"git",
		"git l",
		"git --paginate log",
	],
	...[
		"git log -p",
		"git log --ext-diff",
		"git log --textconv",
		"git log --show-signature",
		"git log --format=%GK",
		"git log --stat",
	],
	...[
		"git log --format='%(trailers)'",
		"git log --format=mine",
		"git log --pretty=mine",
		"git log --output=x",
		"git log --output x",
	],
	...[
		"git log -n",
		"git log -n -p",
		"git log -- x",
		"git log --remotes",
		"git log -S x",
		"git log ../x",
		"git log :/x",
	],
	...["git rev-parse --git-path x", "git rev-parse --parseopt", "git rev-parse --sq-quote x"],
	// Git that runs filters, shows files or writes.
	...[
		"git status",
		"git diff",
		"git show",
		"git push",
		"git push origin main",
		"git merge main",
		"git tag v1",
		"git tag",
		"git branch -D x",
	],
	...[
		"git fetch",
		"git commit -m x",
		"git checkout x",
		"git config -l",
		"git remote -v",
		"git stash",
		"git clean -fd",
		"git reset --hard",
	],
	...[
		"gh pr merge 1",
		"gh pr create",
		"gh pr close 1",
		"gh pr edit 1",
		"gh pr view",
		"gh pr view main",
		"gh pr view 1 --web",
		"gh pr view 1 -w",
	],
	...[
		"gh pr view 1 2",
		"gh pr view 1 --json title --jq env",
		"gh pr view 1 -q env",
		"gh pr view 1 --template x",
		"gh pr view 1 -R h/a/b",
	],
	...[
		"gh pr view https://x.test/a/b/pull/1",
		"gh pr checks 1 --watch",
		"gh api x",
		"gh release create v1",
		"gh auth token",
		"gh repo view",
	],
	...[
		"ls -R",
		"ls --color",
		"wc",
		"wc -l",
		"wc --files0-from=x x",
		"wc -L x",
		"pwd -P",
		"ls a -l",
		"wc a -c",
		"ls '~'",
		"ls '~/x'",
		"ls file:///tmp",
		"ls 'FILE:/tmp'",
		"git -C '~/x' log",
		"git log --format=%aN",
		"git log '--format=%cE'",
		"cat x",
		"find .",
		"rm x",
		"npm publish",
		"echo x",
	],
	...["", " ", "cd x", "exec ls", "eval ls", `ls ${"a".repeat(1_000)}`],
];

it("knows what only reads", () => {
	for (const command of READS) assert.ok(readOf({ command }), command);
	assert.ok(readOf({ command: "ls", timeout: 5 }));
});

it("leaves everything else to a person", () => {
	for (const command of ASKS) assert.equal(readOf({ command }), undefined, JSON.stringify(command));
	for (const args of [
		{},
		{ command: 1 },
		{ command: "ls", cwd: "/" },
		{ command: "ls", timeout: "1" },
		{ command: ["ls"] },
	])
		assert.equal(readOf(args), undefined, JSON.stringify(args));
});

it("names every path that the command looks at", () => {
	const pathsOf = (command: string) => readOf({ command })?.paths;
	assert.deepEqual(pathsOf("ls -l a 'b c'"), ["a", "b c"]);
	assert.deepEqual(pathsOf("wc a"), ["a"]);
	assert.deepEqual(pathsOf("git -C web log"), ["web"]);
	for (const command of ["ls", "ls -l", "git log"]) assert.deepEqual(pathsOf(command), ["."], command);
});

it("takes a path for a secret's by its name, or by that of a folder around it", () => {
	const hide = [
		...[
			".env",
			".env.local",
			"a/.ssh/config",
			".ssh",
			"id_ed25519",
			"server.pem",
			"certs/a",
			"x/secrets/a",
			".git/config",
		],
		...[
			"/home/a/.local/share/pi",
			"/Users/a/Library/Keychains",
			"api-keys.txt",
			"credentials.json",
			".npmrc",
			"/proc/1/environ",
			"TOKEN",
		],
		...[
			"passphrase.txt",
			"pw.txt",
			"auth.json",
			"_netrc",
			"kubeconfig",
			"service-account.json",
			"cookies.sqlite",
			"Login Data",
		],
		...["private.der", "client.ovpn", "putty.ppk", "recovery-codes.txt", "terraform.tfstate.backup", "/net/host/a"],
		...["/etc/shadow", "app.jks", "id.rsa", "otp.txt", "seed.txt", "mnemonic.txt"],
	];
	for (const path of hide) assert.equal(mayHide(path), true, path);
	for (const path of [".", "..", "../a", "src/a.ts", "/work/app", "src/auth/pwa.ts"])
		assert.equal(mayHide(path), false, path);
});

it("runs no program that a repository's configuration names, and writes nothing", () => {
	const dir = mkdtempSync(join(tmpdir(), "bots-reads-"));
	try {
		const repo = join(dir, "repo");
		const ran = join(dir, "ran");
		const program = join(dir, "program");
		writeFileSync(program, `#!/bin/sh\necho "$0 $*" >> '${ran}'\ncat\n`);
		chmodSync(program, 0o755);
		const git = (...args: string[]) =>
			execFileSync("git", ["-c", "user.name=a", "-c", "user.email=a@a.test", ...args], {
				cwd: repo,
				env: { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null" },
			});
		execFileSync("git", ["init", "-q", repo], { env: { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null" } });
		writeFileSync(join(repo, ".gitattributes"), "* diff=x filter=x\n");
		writeFileSync(join(repo, "a"), "a\n");
		git("add", ".");
		git("commit", "-qm", "First");
		const head = git("rev-parse", "HEAD").toString().trim();
		// A commit that says it is signed, for which git would ask gpg.
		const raw = git("cat-file", "commit", "HEAD")
			.toString()
			.replace("\n\n", "\ngpgsig -----BEGIN PGP SIGNATURE-----\n \n x\n -----END PGP SIGNATURE-----\n\n");
		const signed = execFileSync("git", ["hash-object", "-t", "commit", "-w", "--stdin"], { cwd: repo, input: raw })
			.toString()
			.trim();
		git("update-ref", "HEAD", signed);
		for (const [key, value] of [
			...[
				"core.pager",
				"pager.log",
				"pager.rev-parse",
				"core.fsmonitor",
				"core.editor",
				"core.sshCommand",
				"core.askPass",
			].map((name) => [name, program]),
			...[
				"diff.external",
				"diff.x.textconv",
				"diff.x.command",
				"filter.x.clean",
				"filter.x.smudge",
				"filter.x.process",
			].map((name) => [name, program]),
			...["gpg.program", "gpg.openpgp.program", "core.alternateRefsCommand", "credential.helper"].map((name) => [
				name,
				program,
			]),
			...["alias.log", "alias.rev-parse", "alias.merge-base"].map((name) => [name, `!${program}`]),
			...[
				["log.showSignature", "true"],
				["format.pretty", "%GK %h"],
				["pretty.oneline", "%GK"],
				["log.diffMerges", "on"],
			],
			...[
				["core.hooksPath", dir],
				["hook.x.command", program],
				["hook.x.event", "post-index-change"],
			],
		] as [string, string][])
			git("config", key, value);
		for (const bin of ["/usr/bin", "/opt/homebrew/bin"].filter((at) => existsSync(join(at, "git"))))
			for (const command of [
				...["git log", "git log --oneline --all", "git log --format='%h %an'", "git --no-pager log --graph"],
				...["git rev-parse HEAD", "git merge-base HEAD HEAD", "git -C . log", "git log --pretty=oneline"],
			]) {
				const env = { ...process.env, PATH: `${bin}:${process.env.PATH}` };
				const { status, stdout, stderr } = spawnSync("bash", ["-c", readOf({ command })!.run], { cwd: repo, env });
				assert.equal(status, 0, `${bin} ${command}: ${stderr}`);
				assert.match(stdout.toString(), new RegExp(`${signed.slice(0, 7)}|First`), command);
				assert.equal(existsSync(ran), false, `${bin} ${command} ran a program`);
			}
		assert.notEqual(head, signed);
		// Without what is added it would have: the programs are there to be run.
		spawnSync("git", ["log", "--show-signature"], { cwd: repo });
		assert.equal(existsSync(ran), true);
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});

it("has the shell run the words as they were read", () => {
	const run = (command: string) => spawnSync("bash", ["-c", readOf({ command })!.run], { cwd: tmpdir() });
	const dir = mkdtempSync(join(tmpdir(), "bots-words-"));
	try {
		writeFileSync(join(dir, "a b"), "1\n");
		assert.match(run(`wc -l '${dir}/a b'`).stdout.toString(), /^\s*1 /);
		assert.equal(run(`ls "${dir}"`).stdout.toString(), "a b\n");
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});
