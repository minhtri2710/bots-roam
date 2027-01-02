// What a change may hold that people decide on, and what shows that a repository has checks or deploys: pure.

/** A repository's owner and name on GitHub. */
export const REPO = /^[A-Za-z\d](?:[A-Za-z\d-]{0,38})\/(?!\.{1,2}$)[\w.-]{1,100}$/;
export const sameRepo = (a: string, b: string): boolean => a.toLowerCase() === b.toLowerCase();

/** The repository that an address of GitHub names; undefined for any other address. */
export function repoOf(url: string): string | undefined {
	const found =
		/^(?:https:\/\/(?:[^@/\s]+@)?github\.com\/|(?:ssh:\/\/)?git@github\.com[:/]|ssh:\/\/git@ssh\.github\.com:443\/)([^/\s]+\/[^/\s]+?)(?:\.git)?\/?$/i.exec(
			url.trim(),
		)?.[1];
	return found !== undefined && REPO.test(found) ? found : undefined;
}

/** Files of services that check or deploy a repository by themselves. */
const SERVICES = [
	/^\.github\/(?:workflows|actions)\//,
	/^\.(?:circleci|buildkite|semaphore|gitea|forgejo|woodpecker|teamcity|tekton|azure-pipelines|builds)\//,
	/(?:^|\/)(?:\.gitlab-ci|\.travis|\.?appveyor|\.cirrus|\.drone|\.?azure-pipelines|bitbucket-pipelines|cloudbuild|buildspec|codefresh|\.woodpecker|bitrise|codemagic|\.?zuul|\.build)\.ya?ml$/,
	/^(?:circle|wercker)\.ya?ml$/,
	/(?:^|\/)(?:\.?azure-pipelines[^/]*\.ya?ml|cloudbuild\.json)$/,
	/(?:^|\/)(?:Jenkinsfile[^/]*|\.drone\.(?:star|jsonnet)|\.cirrus\.star)$/,
];
const DEPLOYS = [
	/(?:^|\/)(?:vercel|netlify|firebase|now|app|nixpacks|cdk)\.(?:jsonc?|toml)$/,
	/(?:^|\/)(?:railway|wrangler|fly|render|Pulumi)(?:\.[\w-]+)?\.(?:jsonc?|toml|ya?ml)$/,
	/(?:^|\/)(?:vercel|sst|alchemy)(?:\.config)?\.[cm]?[jt]s$/,
	/^serverless\.[cm]?[jt]s$/,
	/(?:^|\/)(?:serverless|app|amplify|nixpacks|heroku|skaffold)\.ya?ml$/,
	/(?:^|\/)(?:Procfile|CNAME|\.releaserc[^/]*|release\.config\.\w+|\.goreleaser\.ya?ml)$/,
	/(?:^|\/)(?:\.do|\.vercel|\.netlify|\.ebextensions|\.platform|\.kamal)\//,
];
/** As `DEPLOYS`, but of a kind that by itself starts nothing at a merge. */
const DEPLOY_FILES = [
	...DEPLOYS,
	/(?:^|\/)(?:[^/]*Dockerfile[^/]*|Containerfile[^/]*|(?:Chart|kustomization)\.ya?ml|(?:docker-)?compose[^/]*\.ya?ml|[^/]+\.tf(?:vars)?)$/i,
	/(?:^|\/)(?:deploy|deployments?|k8s|kubernetes|helm|terraform|infra|ansible)\//i,
	/(?:^|\/)deploy[^/]*$/i,
];

const any = (rules: readonly RegExp[], path: string): boolean => rules.some((rule) => rule.test(path));
/** Files that show that something outside checks the repository: its own rule holds then. */
export const checkFiles = (paths: readonly string[]): string[] => paths.filter((path) => any(SERVICES, path));
/** Files that show that a merge may by itself deploy or publish. */
export const deployFiles = (paths: readonly string[]): string[] => paths.filter((path) => any(DEPLOYS, path));

/**
 * In Bots itself: the files that neither let an agent do something, nor merge, nor carry what does. All else, and what comes
 * later, is a person's to merge. A test follows the imports.
 */
const BOTS_FREE =
	/^(?:README|CHANGELOG)\.md$|^docs\/|^(?:view|door|side|rail)\/(?:[^/]+\.(?:tsx|css)|test\/[^/]+\.tsx?)$/;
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
			(kind === "bots" && !BOTS_FREE.test(path)) ||
			any(SERVICES, path) ||
			any(DEPLOY_FILES, path) ||
			/^\.github\//.test(path) ||
			path === ".gitmodules",
	);

/** By which line a runner tells how many, and where in it. Nothing here may look for the same digits twice. */
const COUNTS = [
	// node --test, as spec and as TAP.
	[/^(?:ℹ|#) tests \d+$/, /(\d+)$/],
	// Jest and Vitest.
	[/^\s*Tests:?\s/, /(?<!\d)(\d+) (?:total|passed \(\d+\))/],
	// pytest.
	[/^=.*=$/, /(?<!\d)(\d+) passed/],
] as const;
/** The output is a stranger's, and this runs in Pi's server: only so much of it, and no long line. */
const COUNT_MAX = 1_000_000;
const LINE_MAX = 300;
// biome-ignore lint/suspicious/noControlCharactersInRegex: a terminal's colours begin with it.
const COLOURS = /\x1b\[[\d;]*m/g;

/** How many tests the output says it ran; null where it doesn't say it in a way known here. */
export function countTests(output: string): number | null {
	const lines = output
		.slice(-COUNT_MAX)
		.split("\n")
		.filter((line) => line.length <= LINE_MAX && /\d/.test(line))
		.map((line) => line.replace(COLOURS, ""));
	for (const [line, number] of COUNTS) {
		const found = lines.flatMap((one) => (line.test(one) && number.exec(one)?.[1]) || []);
		if (found.length > 0) return found.reduce((sum, one) => sum + Number(one), 0);
	}
	return null;
}

/** Characters that don't show, that turn the order of a line around, or that end or clear one: as what they are. */
export const visible = (text: string): string =>
	text.replace(
		/\p{Default_Ignorable_Code_Point}|\p{Bidi_Control}|[\u2028\u2029]|(?![\t\n]|\r\n)\p{Cc}/gu,
		(one) => `\\u{${one.codePointAt(0)!.toString(16)}}`,
	);
