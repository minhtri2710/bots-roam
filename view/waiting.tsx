// The sessions with a request the reader may answer: Pi Roam keeps no such state on a session's row. From Bots' own server
// object, which gives no words of a session with a calendar's mark; Pi's Inbox says when to read it again.
import { RequestInbox, type SessionId, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { useAction, useHeld, useWorkspace } from "@earendil-works/pi-roam/v1/web";
import { createContext, type ReactNode, useContext, useEffect, useEffectEvent, useMemo, useState } from "react";
import { ASIDE, type Ask, AsksForMe, type Job } from "../contract.ts";

type Asked = {
	readonly sessions: ReadonlySet<string>;
	readonly requests: readonly Ask[];
	/** The last try to read them failed: there may be others. */
	readonly unread: boolean;
	/** The marks they were read after. */
	readonly marks?: string;
};
/** A session that asks its reader something, and the project it is in. */
export type Asking = { readonly session: SessionId; readonly name: string; readonly project: WorkspaceId };
type Located = {
	readonly asking: readonly Asking[];
	/** The place of one isn't known yet. One that can't be read counts as known: nothing waits for it. */
	readonly isFinding: boolean;
	/** All were known once. */
	readonly wasFound: boolean;
};
const Waiting = createContext<(Asked & Located) | undefined>(undefined);
const NONE: Asked & Located = {
	...{ sessions: new Set<string>(), requests: [], unread: false },
	...{ asking: [], isFinding: false, wasFound: false },
};
const INFO = ["info"] as const;
const REVISION = ["revision"] as const;
const MARKS = ["marks"] as const;

export const useWaiting = (): ReadonlySet<string> => (useContext(Waiting) ?? NONE).sessions;
/** The open requests themselves, the newest first. */
export const useRequests = (): readonly Ask[] => (useContext(Waiting) ?? NONE).requests;
/** The sessions that ask, each with its project, wherever it stands in that one's list. */
export const useAsking = (): Located => useContext(Waiting) ?? NONE;
/** The question a job waits for: the first that its session asked, or that Bots asked for the job. No job waits for its proposals. */
export const questionOf = ({ id, state, session: its }: Job, all: readonly Ask[]): Ask | undefined =>
	state === "waiting" && its !== null
		? all.findLast(({ type, session, job }) => job === id || (session === its && !ASIDE.includes(type)))
		: undefined;
/** Whether the Inbox couldn't be read. */
export const useInboxUnread = (): boolean => (useContext(Waiting) ?? NONE).unread;
/** Whether it wasn't read yet, with where its sessions are, nor refused. */
export const useInboxPending = (): boolean => {
	const { wasFound, unread } = useContext(Waiting) ?? NONE;
	return !wasFound && !unread;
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
	const [asked, setAsked] = useState<Asked>(NONE);
	const [places, setPlaces] = useState<ReadonlyMap<SessionId, Asking | null>>(new Map());
	const [wasFound, setWasFound] = useState(false);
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
	const sessions = [...new Set(asked.requests.flatMap(({ session }) => session ?? []))];
	const isFinding = sessions.some((session) => !places.has(session));
	if (!wasFound && asked.marks !== undefined && !isFinding) setWasFound(true);
	const asking = sessions.flatMap((session) => places.get(session) ?? []);
	return (
		<Waiting value={outer ?? { ...own, asking, isFinding, wasFound }}>
			{sessions.map((session) => (
				<PlaceOf
					key={session}
					onTold={(place) => setPlaces((now) => new Map(now).set(session, place ?? now.get(session) ?? null))}
					session={session}
				/>
			))}
			{children}
		</Waiting>
	);
}

/** Tells where a session is that asks something: its request names the session alone. Null where that can't be read. */
function PlaceOf({
	session,
	onTold,
}: {
	readonly session: SessionId;
	readonly onTold: (place: Asking | null) => void;
}) {
	const hold = useWorkspace(session, INFO);
	const { parent, name } = hold.kind === "ready" ? hold.held.data.info : { parent: null, name: "" };
	const isRead = hold.kind !== "loading";
	const tell = useEffectEvent(onTold);
	useEffect(() => {
		if (isRead) tell(parent === null ? null : { session, name, project: parent });
	}, [isRead, session, name, parent]);
	return null;
}
