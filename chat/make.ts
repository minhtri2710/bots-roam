// Gives a coordinator that has no session its reader can open a new one, and opens it.
import { sessionOf, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { CodingApp } from "@earendil-works/pi-roam/v1/coding";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { useAction, useLinks, useThing, useWorkspace } from "@earendil-works/pi-roam/v1/web";
import { useRef } from "react";
import { type CoordinatorId, CoordinatorKind } from "../contract.ts";

const NOTHING = [] as const;

/** `start` is undefined where the reader may not. `needed`: only then is it asked what they may. */
export function useMakeChat(place: WorkspaceId, coordinator: CoordinatorId, name: string, needed: boolean) {
	const links = useLinks();
	const here = useWorkspace(needed ? place : undefined, NOTHING);
	const hold = useThing(CoordinatorKind, place, needed ? coordinator : undefined, NOTHING);
	const action = useAction();
	/** The one made last: another press before its row shows it doesn't make a second. */
	const made = useRef<WorkspaceId>(undefined);
	const make = here.kind === "ready" ? here.held.can.make?.makeWorkspace : undefined;
	const takeOn = hold.kind === "ready" ? hold.held.can.edit?.takeOn : undefined;
	const start =
		make === undefined || takeOn === undefined
			? undefined
			: async () => {
					if (action.pending) return;
					const done = await action.run(async (ctx) => {
						const last = made.current;
						if (last !== undefined)
							try {
								await takeOn({ session: sessionOf(last) }, ctx);
								return last;
							} catch {
								// Archived, deleted or no longer open to the reader: they get another.
							}
						made.current = (await make({ kind: SessionWorkspace.name, name, input: {} }, ctx)).workspace;
						await takeOn({ session: sessionOf(made.current) }, ctx);
						return made.current;
					});
					if (done.kind === "done")
						links.open({ kind: "workspace", workspace: done.value }, { kind: "app", app: CodingApp });
				};
	return { start, pending: action.pending, error: action.error };
}
