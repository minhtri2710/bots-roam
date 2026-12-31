// The sessions with a request the reader may answer: Pi Roam keeps no such state on a session's row. From Bots' own server
// object, which gives no words of a session with a calendar's mark; Pi's Inbox says when to read it again.
import { RequestInbox } from "@earendil-works/pi-roam/v1";
import { useAction, useHeld } from "@earendil-works/pi-roam/v1/web";
import { createContext, type ReactNode, useContext, useEffect, useMemo, useState } from "react";
import { type Ask, AsksForMe, type Job, LeaveRequest, ProfileRequest } from "../contract.ts";

type Asked = {
	readonly sessions: ReadonlySet<string>;
	readonly requests: readonly Ask[];
	/** The last try to read them failed: there may be others. */
	readonly unread: boolean;
	/** The marks they were read after. */
	readonly marks?: string;
};
const Waiting = createContext<Asked | undefined>(undefined);
const NONE: Asked = { sessions: new Set(), requests: [], unread: false };
const REVISION = ["revision"] as const;
const MARKS = ["marks"] as const;

export const useWaiting = (): ReadonlySet<string> => (useContext(Waiting) ?? NONE).sessions;
/** The open requests themselves, the newest first. */
export const useRequests = (): readonly Ask[] => (useContext(Waiting) ?? NONE).requests;
/** The question a job waits for: the first its session asked. No job waits for its proposals; what it may do is asked by itself. */
export const questionOf = ({ state, session: its }: Job, all: readonly Ask[]): Ask | undefined =>
	state === "waiting" && its !== null
		? all.findLast(
				({ type, session }) => session === its && type !== ProfileRequest.name && type !== LeaveRequest.name,
			)
		: undefined;
/** Whether the Inbox couldn't be read. */
export const useInboxUnread = (): boolean => (useContext(Waiting) ?? NONE).unread;
/** Whether it wasn't read yet, nor refused. */
export const useInboxPending = (): boolean => {
	const { marks, unread } = useContext(Waiting) ?? NONE;
	return marks === undefined && !unread;
};
/** Whether a request of `session` may not be named outside its chat: then the session isn't either. */
export const isUnnamed = (session: string, all: readonly Ask[]): boolean =>
	all.some((one) => (one.session ?? one.workspace) === session && !one.named);

/** They couldn't be read again, though a session got a mark since: any of them may be that one's. */
const unnamed = (asked: Asked): Asked => ({
	...asked,
	requests: asked.requests.map((one) => ({ ...one, named: false, description: "", place: "" })),
	unread: true,
});

/** Reads the Inbox once for everything below; inside another one it takes that one's. */
export function WaitingSessions({ children }: { readonly children: ReactNode }) {
	const outer = useContext(Waiting);
	const inbox = useHeld(RequestInbox, outer === undefined ? {} : undefined, REVISION);
	const hold = useHeld(AsksForMe, outer === undefined ? {} : undefined, MARKS);
	const revision = inbox.kind === "ready" ? inbox.held.data.revision : undefined;
	const held = hold.kind === "ready" ? hold.held : undefined;
	const marks = held?.data.marks;
	const { overlap } = useAction(held);
	const [asked, setAsked] = useState(NONE);
	useEffect(() => {
		if (held === undefined || revision === undefined || marks === undefined) return;
		let current = true;
		overlap((ctx) => held.plain.open({}, ctx)).then((result) => {
			if (!current) return;
			if (result.kind !== "done")
				return setAsked((now) => (now.marks === marks ? { ...now, unread: true } : unnamed(now)));
			const requests = result.value;
			const sessions = requests.map(({ session, workspace }) => session ?? workspace);
			setAsked({ sessions: new Set(sessions), requests, unread: false, marks });
		});
		return () => {
			current = false;
		};
	}, [held, overlap, revision, marks]);
	const isRefused = [inbox, hold].some(({ kind }) => kind === "failed" || kind === "unavailable");
	const own = useMemo(() => (isRefused ? unnamed(asked) : asked), [asked, isRefused]);
	return <Waiting value={outer ?? own}>{children}</Waiting>;
}
