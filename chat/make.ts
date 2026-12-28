// Gives a coordinator that has no session its reader can open a new one, and opens it; and makes a coordinator with its chat.
import {
	BACKGROUND_CONTEXT,
	isChordError,
	PI_WORKSPACE,
	reportWarning,
	sessionOf,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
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
import { type CoordinatorId, CoordinatorKind, type Look } from "../contract.ts";
import { Greeter } from "./contract.ts";
import { messages } from "./messages.ts";

const NOTHING = [] as const;

/** Has the coordinator say its first line. Nobody waits for it, and a chat without it is as good. */
async function greet(
	host: ReturnType<typeof useHost>,
	coordinator: CoordinatorId,
	session: WorkspaceId,
): Promise<void> {
	try {
		const ref = await host.get(Greeter, {}, BACKGROUND_CONTEXT);
		try {
			await ref.greet({ coordinator, session: sessionOf(session) }, BACKGROUND_CONTEXT);
		} finally {
			ref.release();
		}
	} catch (error) {
		// The page closed, or lost its server.
		if (isChordError(error, "unavailable") || isChordError(error, "released")) return;
		reportWarning(`bots: the first line of a chat: ${(error as Error).message}`, BACKGROUND_CONTEXT);
	}
}

/** `start` is undefined where the reader may not. `needed`: only then is it asked what they may. */
export function useMakeChat(place: WorkspaceId, coordinator: CoordinatorId, name: string, needed: boolean) {
	const links = useLinks();
	const host = useHost();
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
								void greet(host, coordinator, last);
								return last;
							} catch {
								// Archived, deleted or no longer open to the reader: they get another.
							}
						made.current = (await make({ kind: SessionWorkspace.name, name, input: {} }, ctx)).workspace;
						await takeOn({ session: sessionOf(made.current) }, ctx);
						void greet(host, coordinator, made.current);
						return made.current;
					});
					if (done.kind === "done")
						links.open({ kind: "workspace", workspace: done.value }, { kind: "app", app: CodingApp });
				};
	return { start, pending: action.pending, error: action.error };
}

const HOME = ["makes", "info"] as const;

type New = { readonly name: string; readonly role?: string; readonly soul?: string; readonly look?: Look };
type Made = {
	readonly coordinator?: CoordinatorId;
	/** What it was made with, or changed to since, and its profile's revision. */
	readonly as?: New;
	readonly rev?: number;
	readonly session?: WorkspaceId;
	readonly isDone?: boolean;
};

/**
 * Makes a coordinator at `at` and, where the reader may make one there, gives it a session. What a press got done is kept,
 * so the next one goes on from there, with what is asked for then. `chats`: it gets a session. `isDone`: nothing is left
 * to do, and another press makes another one.
 */
export function useMakeAt(at: WorkspaceId | undefined) {
	const host = useHost();
	const makeIn = useMakeIn();
	const action = useAction();
	const home = useWorkspace(at, HOME);
	const [made, setMade] = useState<Made>({});
	const held = home.kind === "ready" ? home.held : undefined;
	const makes = held?.data.makes ?? [];
	const make = makes.includes(SessionWorkspace.name) ? held?.can.make?.makeWorkspace : undefined;
	/** Answers the session, null where it gets none. */
	const start = (workspace: WorkspaceId, asked: New) =>
		action.run(async (ctx) => {
			let now = made.isDone ? {} : made;
			const keep = (more: Made) => {
				now = { ...now, ...more };
				setMade(now);
			};
			if (now.coordinator === undefined) {
				const { name, ...input } = asked;
				const { thing } = await makeIn(workspace, CoordinatorKind, { name, input }, ctx);
				keep({ coordinator: thing as CoordinatorId, as: asked, rev: 0 });
			}
			const coordinator = now.coordinator!;
			const ref = await host.get(CoordinatorKind.contract, { workspace, thing: coordinator }, ctx);
			try {
				const edit = withTicks(ref, "edit")!;
				if (JSON.stringify(now.as) !== JSON.stringify(asked)) {
					const { rev } = await edit.editProfile({ rev: now.rev!, ...asked }, ctx);
					keep({ as: asked, rev });
				}
				if (make !== undefined) {
					if (now.session === undefined)
						keep({
							session: (await make({ kind: SessionWorkspace.name, name: asked.name, input: {} }, ctx)).workspace,
						});
					await edit.takeOn({ session: sessionOf(now.session!) }, ctx);
					void greet(host, coordinator, now.session!);
				}
			} finally {
				ref.release();
			}
			keep({ isDone: true });
			return { coordinator, session: now.session ?? null };
		});
	return {
		...{ made, start, chats: make !== undefined, mayMake: makes.includes(CoordinatorKind.name) },
		...{ home: held?.data.info.workspace, isLoading: home.kind === "loading" },
		...{ pending: action.pending, error: action.error },
	};
}

/** The first coordinator, in Pi. `start` is undefined where the reader may not make it with its chat. */
export function useMakeCoordinator(needed: boolean) {
	const { t } = useMessages(messages);
	const { made, start, chats, mayMake, home, pending, error } = useMakeAt(needed ? PI_WORKSPACE : undefined);
	const { coordinator, session, isDone } = made;
	return {
		...{ coordinator, session, isDone, pending, error },
		start:
			home === undefined || !chats || !mayMake ? undefined : () => void start(home, { name: t("coordinatorName") }),
	};
}
