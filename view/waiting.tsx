// The sessions with a request the reader may answer, from their own Inbox: Pi Roam keeps no such state on a session's row.
import { RequestInbox, type RequestView } from "@earendil-works/pi-roam/v1";
import { useAction, useHeld } from "@earendil-works/pi-roam/v1/web";
import { createContext, type ReactNode, useContext, useEffect, useMemo, useState } from "react";
import { type Job, ProfileRequest } from "../contract.ts";

type Asked = {
	readonly sessions: ReadonlySet<string>;
	readonly requests: readonly RequestView[];
	/** The last try to read them failed: there may be others. */
	readonly unread: boolean;
};
const Waiting = createContext<Asked | undefined>(undefined);
const NONE: Asked = { sessions: new Set(), requests: [], unread: false };
const REVISION = ["revision"] as const;

export const useWaiting = (): ReadonlySet<string> => (useContext(Waiting) ?? NONE).sessions;
/** The open requests themselves, the newest first. */
export const useRequests = (): readonly RequestView[] => (useContext(Waiting) ?? NONE).requests;
/** The question a job waits for: the first its session asked. No job waits for its proposals. */
export const questionOf = ({ state, session }: Job, all: readonly RequestView[]): RequestView | undefined =>
	state === "waiting"
		? all.findLast(({ type, conversation }) => conversation?.session === session && type !== ProfileRequest.name)
		: undefined;
/** Whether the Inbox couldn't be read. */
export const useInboxUnread = (): boolean => (useContext(Waiting) ?? NONE).unread;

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
			if (!current) return;
			if (result.kind !== "done") return setAsked((now) => ({ ...now, unread: true }));
			const { rows } = result.value;
			const sessions = rows.map(({ conversation, workspace }) => conversation?.session ?? workspace);
			setAsked({ sessions: new Set(sessions), requests: rows, unread: false });
		});
		return () => {
			current = false;
		};
	}, [held, overlap, revision]);
	const refused = hold.kind === "failed" || hold.kind === "unavailable";
	const own = useMemo(() => (refused ? { ...asked, unread: true } : asked), [asked, refused]);
	return <Waiting value={outer ?? own}>{children}</Waiting>;
}
