// Where a session or project is, seen from a place above it: what may be told there, and whose role counts.
import {
	type Ctx,
	isChordError,
	type PiRoamPrincipal,
	type Reference,
	Workspace,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";

export type WorkspaceInfo = Reference<typeof Workspace>["info"]["value"];

/**
 * `below`: it is live, below the place. `open`: also nothing from it up to the place is Private, so whoever sees the
 * place may see it. `nested`: a project further down holds it, which has a bot of its own.
 */
export type Standing = { below: boolean; open: boolean; nested: boolean };
const AWAY: Standing = { below: false, open: false, nested: false };

/** `infoOf` answers undefined for a workspace that is archived or gone. */
export async function standingOf(
	place: WorkspaceId,
	workspace: WorkspaceId,
	infoOf: (workspace: WorkspaceId) => Promise<WorkspaceInfo | undefined>,
): Promise<Standing> {
	const found = { below: true, open: true, nested: false };
	let at: WorkspaceId | null = workspace;
	while (at !== place) {
		const info: WorkspaceInfo | undefined = at === null ? undefined : await infoOf(at);
		if (!info?.present) return AWAY;
		if (info.private) found.open = false;
		if (info.kind === Project.name) found.nested = true;
		at = info.parent;
	}
	return found;
}

/** Where `workspace` is now, read as the server. */
export const standingNow = (place: WorkspaceId, workspace: WorkspaceId, ctx: Ctx<PiRoamPrincipal>): Promise<Standing> =>
	standingOf(place, workspace, async (at) => {
		try {
			return (await ctx.get(Workspace, { workspace: at })).info.value;
		} catch (error) {
			if (isChordError(error, "forbidden")) return undefined;
			throw error;
		}
	});

/** Whether whoever sees `place` may see `workspace`. */
export const openTo = async (
	place: WorkspaceId,
	workspace: WorkspaceId | string,
	ctx: Ctx<PiRoamPrincipal>,
): Promise<boolean> => (await standingNow(place, workspace as WorkspaceId, ctx)).open;
