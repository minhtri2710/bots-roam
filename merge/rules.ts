// What a change may hold that people decide on, and what shows that a repository has checks or deploys: pure.

/** A repository's owner and name on GitHub. */
export const REPO = /^[A-Za-z\d](?:[A-Za-z\d-]{0,38})\/(?!\.{1,2}$)[\w.-]{1,100}$/;
export const sameRepo = (a: string, b: string): boolean => a.toLowerCase() === b.toLowerCase();

/** The repository that an address of GitHub names; undefined for any other address. */
export function repoOf(url: string): string | undefined {
	const found =
		/^(?:https:\/\/(?:[^@/\s]+@)?github\.com\/|(?:ssh:\/\/)?git@github\.com[:/])([^/\s]+\/[^/\s]+?)(?:\.git)?\/?$/i.exec(
			url.trim(),
		)?.[1];
	return found !== undefined && REPO.test(found) ? found : undefined;
}

/** Files of services that check or deploy a repository by themselves. */
const SERVICES = [
	/^\.github\/(?:workflows|actions)\//,
	/^\.(?:circleci|buildkite|semaphore|gitea|forgejo|woodpecker|teamcity)\//,
	/^(?:\.gitlab-ci|\.travis|\.appveyor|appveyor|\.cirrus|\.drone|azure-pipelines|bitbucket-pipelines|cloudbuild|buildspec|codefresh|\.woodpecker)\.ya?ml$/,
	/^Jenkinsfile$/,
];
const DEPLOYS = [
	/^(?:vercel|netlify|firebase|now|app|railway)\.(?:jsonc?|toml)$/,
	/(?:^|\/)wrangler\.(?:toml|jsonc?)$/,
	/^(?:fly|railway|nixpacks|render)\.(?:toml|ya?ml)$/,
	/^(?:serverless|app|amplify|render)\.ya?ml$/,
	/^(?:Procfile|CNAME|\.releaserc.*|release\.config\.\w+|\.goreleaser\.ya?ml)$/,
	/^(?:\.do|\.vercel|\.netlify|\.ebextensions|\.platform)\//,
];
/** As `DEPLOYS`, but of a kind that by itself starts nothing at a merge. */
const DEPLOY_FILES = [
	...DEPLOYS,
	/(?:^|\/)(?:Dockerfile[^/]*|(?:docker-)?compose[^/]*\.ya?ml|[^/]+\.tf(?:vars)?)$/i,
	/(?:^|\/)(?:deploy|deployment|k8s|kubernetes|helm|terraform|infra|ansible)\//i,
	/(?:^|\/)deploy[^/]*$/i,
];

const any = (rules: readonly RegExp[], path: string): boolean => rules.some((rule) => rule.test(path));
/** Files that show that something outside checks the repository: its own rule holds then. */
export const checkFiles = (paths: readonly string[]): string[] => paths.filter((path) => any(SERVICES, path));
/** Files that show that a merge may by itself deploy or publish. */
export const deployFiles = (paths: readonly string[]): string[] => paths.filter((path) => any(DEPLOYS, path));

/**
 * In Bots itself: what lets an agent do something, this way of merging, and what both stand on. Kept wide: a file here only
 * means that a person is asked.
 */
const BOTS_OWN =
	/^(?:gate|merge|jobs|stopall)\/|^src\/(?:people|place|roles|store|stored|secrets|names|words)\.ts$|^dream\/(?:places|dream|store)\.ts$|^[^/]+\.(?:tsx?|json|mjs)$/;
export type Kind = "bots" | "guards" | "other";

/** What the repository is, by its name and by the id of the plugin it holds: a copy by another name is one too. */
export function kindOf(repo: string, plugin: string | undefined): Kind {
	const name = repo.split("/")[1]?.toLowerCase();
	if (name === "guards-roam" || plugin === "beowulf.guards") return "guards";
	return name === "bots-roam" || plugin === "beowulf.bots" ? "bots" : "other";
}

/** The changed files that a person decides on, whatever the evidence says. */
export const guarded = (kind: Kind, changed: readonly string[]): string[] =>
	changed.filter(
		(path) =>
			kind === "guards" ||
			(kind === "bots" && BOTS_OWN.test(path)) ||
			any(SERVICES, path) ||
			any(DEPLOY_FILES, path) ||
			/^\.github\//.test(path) ||
			path === ".gitmodules",
	);

const COUNTS = [
	// node --test, as spec and as TAP.
	/^(?:ℹ|#) tests (\d+)$/gm,
	// Jest and Vitest.
	/^\s*Tests:?\s.*?(\d+) (?:total|passed \(\d+\))/gm,
	// pytest.
	/^=+ .*?(\d+) passed.* in [\d.]+.*=+$/gm,
];
// biome-ignore lint/suspicious/noControlCharactersInRegex: a terminal's colours begin with it.
const COLOURS = /\x1b\[[\d;]*m/g;

/** How many tests the output says it ran; null where it doesn't say it in a way known here. */
export function countTests(output: string): number | null {
	const text = output.replace(COLOURS, "");
	for (const rule of COUNTS) {
		const found = [...text.matchAll(rule)];
		if (found.length > 0) return found.reduce((sum, one) => sum + Number(one[1]), 0);
	}
	return null;
}

/** Characters that don't show, or that turn the order of a line around: as what they are. */
export const visible = (text: string): string =>
	text.replace(
		/\p{Default_Ignorable_Code_Point}|\p{Bidi_Control}|[\u2028\u2029]/gu,
		(one) => `\\u{${one.codePointAt(0)!.toString(16)}}`,
	);
