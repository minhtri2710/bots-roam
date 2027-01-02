// What look_at runs and how it cuts what that prints, pure: fixed read-only commands. A ref is checked and is one argument of
// its own, never a shell's.
import type { LOOK_AT } from "./contract.ts";

/**
 * A branch, a commit, a range or a file at a commit. Never an option, never a space or a control character, and no ".." as a
 * part of a path: git's diff would take one that leads out of the repository for a file to compare.
 */
export const GIT_REF = /^(?!(?:.*\/)?\.\.(?:\/|$))[\p{L}\p{N}_@][\p{L}\p{N}_@./^~{}+=:#-]*$/u;
/** A branch, or a number; no address, which would name another repository. */
const GH_REF = /^[\p{L}\p{N}_][\p{L}\p{N}_@./+=#-]*$/u;
export const NUMBER = /^[1-9]\d{0,18}$/;

const PATCH = ["--no-ext-diff", "--no-textconv", "--ignore-submodules=all", "--stat", "--patch"];
const PULLS = "number,title,author,headRefName,headRefOid,baseRefName,isDraft,state,reviewDecision,updatedAt,url";
const RUNS = "databaseId,workflowName,displayTitle,headBranch,headSha,event,status,conclusion,createdAt,url";

const PULLS_MAX = 30;
const THREADS = `totalCount pageInfo { hasNextPage hasPreviousPage endCursor } nodes {
	path line originalLine isResolved isOutdated
	comments(first: 100) { totalCount nodes { author { login } createdAt body } }
}`;
const inRepository = (variables: string, what: string) =>
	`query($owner: String!, $name: String!${variables}) { repository(owner: $owner, name: $name) { ${what} } }`;
const THREADS_OF_ONE = inRepository(
	", $number: Int!, $endCursor: String",
	`pullRequest(number: $number) { number state reviewThreads(first: 100, after: $endCursor) { ${THREADS} } }`,
);
const THREADS_OF_ALL = inRepository(
	"",
	`pullRequests(first: ${PULLS_MAX}, orderBy: { field: UPDATED_AT, direction: DESC }) {
		totalCount nodes { number state reviewThreads(first: 100) { ${THREADS} } }
	}`,
);
/** In jq, a line of JSON for each thread of the pull request it is given. An outdated one has only the line it was written for. */
const THREAD_LINES = `def lines: . as $pull | .reviewThreads.nodes[] | {
	pr: $pull.number, prState: $pull.state, file: .path, line: (.line // .originalLine),
	resolved: .isResolved, outdated: .isOutdated,
	comments: [.comments.nodes[] | { author: (.author.login // "ghost"), date: .createdAt, text: .body }]
} + (.comments | (.nodes | length) as $read | if .totalCount > $read
	then { cut: "only the first \\($read) of \\(.totalCount) comments" } else {} end);`;
/** Before the threads, as the reader may stop early: how many there are, here on the first page alone. */
const ONE_LINES = `${THREAD_LINES}
.data.repository.pullRequest | (select(.reviewThreads.pageInfo.hasPreviousPage | not)
	| { pr: .number, prState: .state, threads: .reviewThreads.totalCount }), lines | tojson`;
const ALL_LINES = `${THREAD_LINES}
.data.repository.pullRequests | .totalCount as $all | (.nodes | length) as $read
| [.nodes[] | lines | select(.resolved | not)] as $open
| ({ unresolved: ($open | length), pullRequestsRead: $read, pullRequestsInAll: $all } + if $all > $read
	then { cut: "only the \\($read) pull requests updated last were read; for another give its number as ref" } else {} end),
(.nodes[] | (.reviewThreads.nodes | length) as $some | select(.reviewThreads.totalCount > $some)
	| { pr: .number, cut: "only the first \\($some) of \\(.reviewThreads.totalCount) threads were read; for all give ref \\(.number)" }),
$open[] | tojson`;

/** The arguments that name the repository `address`, as owner/name, to the gh command `args`. */
export function inRepo(args: readonly string[], address: string): readonly string[] {
	if (args[0] !== "api") return [...args, `--repo=github.com/${address}`];
	const [owner, name] = address.split("/");
	return [...args, `--raw-field=owner=${owner}`, `--raw-field=name=${name}`];
}

/** A path that goes only down. Whether what is there lies in the folder too, past the links, only its machine can tell. */
export const isPathDown = (path: string): boolean =>
	!/[\\\p{Cc}]/u.test(path) && path.split("/").every((part) => part !== "" && part !== "." && part !== "..");

/** How much of `text`, which is cut at its end, to give: its whole lines, or of a longer line whole signs. */
export function wholeOf(text: string): number {
	const lines = text.lastIndexOf("\n") + 1;
	if (lines > 0) return lines;
	return /[\ud800-\udbff]$/.test(text) ? text.length - 1 : text.length;
}

/** The command for `what`, or why there is none. */
export function commandOf(what: (typeof LOOK_AT)[number], ref?: string): readonly string[] | { why: string } {
	const git = ref === undefined || GIT_REF.test(ref);
	const gh = ref === undefined || GH_REF.test(ref);
	const bad = { why: `${what} takes no such ref` };
	const revision = (first: string) => ["--end-of-options", ref ?? first, "--"];
	switch (what) {
		case "status":
			if (ref !== undefined) return { why: "status takes no ref" };
			return ["git", "status", "--short", "--branch", "--ignore-submodules=all"];
		case "log":
			if (!git) return bad;
			return ["git", "log", "--max-count=30", "--date=iso-strict", "--format=%h %ad %an: %s", ...revision("HEAD")];
		case "diff":
			return git ? ["git", "diff", ...PATCH, ...revision("HEAD")] : bad;
		case "show":
			return git ? ["git", "show", "--format=fuller", ...PATCH, ...revision("HEAD")] : bad;
		case "pull-requests":
			if (ref === undefined) return ["gh", "pr", "list", "--limit=30", `--json=${PULLS}`];
			if (!NUMBER.test(ref)) return { why: "pull-requests takes a pull request's number" };
			return ["gh", "pr", "view", ref, `--json=${PULLS},body,mergeable,statusCheckRollup,files`];
		case "runs":
			if (!gh) return bad;
			if (ref !== undefined && NUMBER.test(ref)) return ["gh", "run", "view", ref, `--json=${RUNS},jobs`];
			return [
				"gh",
				"run",
				"list",
				"--limit=20",
				`--json=${RUNS}`,
				...(ref === undefined ? [] : [`--branch=${ref}`]),
			];
		case "checks":
			if (ref === undefined) return { why: "checks takes a pull request's number or its branch" };
			return gh ? ["gh", "pr", "checks", ref, "--json=name,workflow,state,bucket,link"] : bad;
		case "review-threads": {
			const ask = ["gh", "api", "graphql", "--hostname=github.com"];
			if (ref === undefined) return [...ask, `--raw-field=query=${THREADS_OF_ALL}`, `--jq=${ALL_LINES}`];
			if (!NUMBER.test(ref)) return { why: "review-threads takes a pull request's number" };
			const query = `--raw-field=query=${THREADS_OF_ONE}`;
			return [...ask, "--paginate", query, `--field=number=${ref}`, `--jq=${ONE_LINES}`];
		}
	}
}
