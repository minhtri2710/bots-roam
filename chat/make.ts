// Gives a coordinator that has no session its reader can open a new one, and opens it; and makes the first coordinator.
import { PI_WORKSPACE, sessionOf, type WorkspaceId, withTicks } from "@earendil-works/pi-roam/v1";
import { CodingApp } from "@earendil-works/pi-roam/v1/coding";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	useAction,
	useHost,
	useLinks,
	useMakeIn,
	useMessages,
	useThing,
	useWorkspace,
} from "@earendil-works/pi-roam/v1/web";
import { useRef, useState } from "react";
import { type CoordinatorId, CoordinatorKind } from "../contract.ts";
import { messages } from "./messages.ts";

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

const HOME = ["makes", "info"] as const;

/**
 * Makes a coordinator in Pi and gives it a session. What a press got done is kept, so the next one goes on from there.
 * `start` is undefined where the reader may not. `coordinator`: the one it made; `isDone`: with its session.
 */
export function useMakeCoordinator(needed: boolean) {
	const { t } = useMessages(messages);
	const host = useHost();
	const makeIn = useMakeIn();
	const action = useAction();
	const home = useWorkspace(needed ? PI_WORKSPACE : undefined, HOME);
	const [made, setMade] = useState<{ coordinator?: CoordinatorId; session?: WorkspaceId; isDone?: boolean }>({});
	const held = home.kind === "ready" ? home.held : undefined;
	const make = held?.can.make?.makeWorkspace;
	const start =
		held === undefined || make === undefined || !held.data.makes.includes(CoordinatorKind.name)
			? undefined
			: () =>
					void action.run(async (ctx) => {
						const workspace = held.data.info.workspace;
						const name = t("coordinatorName");
						let { coordinator, session } = made.isDone ? {} : made;
						if (coordinator === undefined) {
							coordinator = (await makeIn(workspace, CoordinatorKind, { name, input: {} }, ctx))
								.thing as CoordinatorId;
							setMade({ coordinator });
						}
						if (session === undefined) {
							session = (await make({ kind: SessionWorkspace.name, name, input: {} }, ctx)).workspace;
							setMade({ coordinator, session });
						}
						const ref = await host.get(CoordinatorKind.contract, { workspace, thing: coordinator }, ctx);
						try {
							await withTicks(ref, "edit")!.takeOn({ session: sessionOf(session) }, ctx);
						} finally {
							ref.release();
						}
						setMade({ coordinator, session, isDone: true });
					});
	return { ...made, start, pending: action.pending, error: action.error };
}
