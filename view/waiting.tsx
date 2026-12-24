// The sessions with a request the reader may answer, from their own Inbox: Pi Roam keeps no such state on a session's row.
import { RequestInbox, type RequestView } from "@earendil-works/pi-roam/v1";
import { useAction, useHeld } from "@earendil-works/pi-roam/v1/web";
import { createContext, type ReactNode, useContext, useEffect, useState } from "react";

type Asked = { readonly sessions: ReadonlySet<string>; readonly requests: readonly RequestView[] };
const Waiting = createContext<Asked | undefined>(undefined);
const NONE: Asked = { sessions: new Set(), requests: [] };
const REVISION = ["revision"] as const;

export const useWaiting = (): ReadonlySet<string> => (useContext(Waiting) ?? NONE).sessions;
/** The open requests themselves, the newest first. */
export const useRequests = (): readonly RequestView[] => (useContext(Waiting) ?? NONE).requests;

/** Reads the Inbox once for everything below; inside another one it takes that one's. */
export function WaitingSessions({ children }: { readonly children: ReactNode }) {
	const outer = useContext(Waiting);
	const hold = useHeld(RequestInbox, outer === undefined ? {} : undefined, REVISION);
	const held = hold.kind === "ready" ? hold.held : undefined;
	const revision = held?.data.revision;
	const { overlap } = useAction(held);
	const [asked, setAsked] = useState(NONE);
	// biome-ignore lint/correctness/useExhaustiveDependencies: a new revision says the Inbox changed
	useEffect(() => {
		if (held === undefined) return;
		let current = true;
		overlap((ctx) => held.plain.actionablePage({ limit: 100 }, ctx)).then((result) => {
			if (!current || result.kind !== "done") return;
			const { rows } = result.value;
			const sessions = rows.map(({ conversation, workspace }) => conversation?.session ?? workspace);
			setAsked({ sessions: new Set(sessions), requests: rows });
		});
		return () => {
			current = false;
		};
	}, [held, overlap, revision]);
	return <Waiting value={outer ?? asked}>{children}</Waiting>;
}
