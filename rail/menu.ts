// What the menu of a project's row asks of the group above the tree, which alone reads the bots: Pi calls an item outside of
// React and tells it the row alone.
import type { SessionId, WorkspaceId } from "@earendil-works/pi-roam/v1";
import type { Destination } from "@earendil-works/pi-roam/v1/web";
import { useLayoutEffect } from "react";

/** Where a bot's chat is, or what waits there for the reader. */
export type Lead = { readonly workspace: WorkspaceId | SessionId; readonly to: Destination };
type Group = {
	has(project: WorkspaceId): boolean;
	/** Answers once it is read, or undefined when replaced or closed. */
	chat(project: WorkspaceId): Promise<Lead | undefined>;
	arrange(project: WorkspaceId): void;
};
let drawn: Group | undefined;

/** Undefined where no rail has the group. */
export const groupOfBots = (): Group | undefined => drawn;

export function useAnswerMenus(group: Group): void {
	useLayoutEffect(() => {
		drawn = group;
		return () => {
			if (drawn === group) drawn = undefined;
		};
	});
}
