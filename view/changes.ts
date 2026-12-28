// What a job changed, as Pi's own review reads it from the folder its session works in.
import type { Context, Reference } from "@earendil-works/pi-roam/v1";
import type { Location } from "@earendil-works/pi-roam/v1/harness";
import type { ChangedFiles, Vcs } from "@earendil-works/pi-roam/v1/vcs";

export type Changes =
	/** Its folder is in no repository. */
	| { readonly kind: "none" }
	/** It works in the project's own checkout, where anybody's changes are. */
	| { readonly kind: "shared" }
	/** Nothing to compare its branch with: Pi would list the whole history. */
	| { readonly kind: "no-base" }
	| ({ readonly kind: "read"; readonly branch: string } & ChangedFiles);

type Review = Pick<Reference<typeof Vcs>, "stack" | "files">;

/** `at`: where the job's session works. `project`: the folder new sessions of its project start in; null: none of its own. */
export async function readChanges(
	vcs: Review,
	{ at, project }: { readonly at: Location; readonly project: Location | null },
	ctx: Context,
): Promise<Changes> {
	const read = await vcs.stack({ at }, ctx);
	if (read.kind === "none") return { kind: "none" };
	const { root, branch, base, revisions, cut } = read.stack;
	const theirs = new Set<string>();
	if (project !== null && project.machine === at.machine) {
		// By the checkout's root: the session may stand in a folder of it.
		const own = project.folder === at.folder ? read : await vcs.stack({ at: project }, ctx);
		if (own.kind === "repository") {
			if (own.stack.root === root) return { kind: "shared" };
			for (const { kind, revision } of own.stack.revisions) if (kind !== "working") theirs.add(revision);
		}
	}
	if (base === null) return { kind: "no-base" };
	// The job's branch may have left one of the project's that isn't merged yet: those commits aren't the job's.
	const mine = revisions.filter(({ revision }) => !theirs.has(revision));
	const [newest, oldest] = [mine[0], mine.at(-1)];
	if (newest === undefined || oldest === undefined)
		return { kind: "read", branch, files: [], folders: [], cut: false };
	const range = { from: oldest.revision, to: newest.revision };
	const changed = await vcs.files({ at, range }, ctx);
	// A cut stack lacks the oldest commits, so their files too, unless it reaches the project's.
	return { kind: "read", branch, ...changed, cut: (cut && oldest === revisions.at(-1)) || changed.cut };
}
