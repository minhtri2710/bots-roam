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
	}
}
