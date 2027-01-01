// Which projects' bots have a row above the tree.
import type { WorkspaceId } from "@earendil-works/pi-roam/v1";

/**
 * The projects no row in the tree tells of: a row tells once it is drawn and its bot is known. Who needs the reader is never
 * held back; what only works waits until the tree and the faces are read, which mostly tell of it.
 */
export function untoldOf(one: {
	readonly needs: Iterable<WorkspaceId>;
	readonly working: readonly WorkspaceId[];
	readonly isRead: boolean;
	readonly tells: (project: WorkspaceId) => boolean;
}): Set<WorkspaceId> {
	const asked = [...one.needs, ...(one.isRead ? one.working : [])];
	return new Set(asked.filter((project) => !one.tells(project)));
}
