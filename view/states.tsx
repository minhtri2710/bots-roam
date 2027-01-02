// How each bot and coordinator is now, from the lists the page holds already: for its words and its face.
import type { SelectionRow, SessionId, WorkspaceId } from "@earendil-works/pi-roam/v1";
import { useHeld, useMessages, useSelection, useWorkspace } from "@earendil-works/pi-roam/v1/web";
import { usePreference } from "@earendil-works/pi-roam/v1/web/preferences";
import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from "react";
import { BotSessions, type CoordinatorId, type Job } from "../contract.ts";
import { Picked, type Talk, Talks, Today, talkKey } from "../door/contract.ts";
import { useDoneToday } from "../door/done.ts";
import { jobKey } from "../notices/contract.ts";
import { messages } from "../rail/messages.ts";
import { botLines, coordinatorLines, type Known, type Line } from "../rail/says.ts";
import { useNeeds } from "./needs.tsx";
import { useSeen } from "./seen.tsx";
import { isBroken, newlyDone, stateOf } from "./state.ts";
import { useAsking, useRequests, useWaiting } from "./waiting.tsx";

const TODAY = ["running", "done"] as const;
const TALKS = ["talks"] as const;
const ACTIVITY = ["activity"] as const;
/** So long a job that was done just now is said, and shown. */
const DONE_MS = 4_000;

export type TodayRead = { readonly running: readonly Job[]; readonly done: readonly Job[] } | undefined;
const NO_JOBS = { running: [], done: [] };

/** The jobs at work and those closed in the last 24 hours; undefined while they are read. */
export function useToday(): TodayRead {
	const today = useHeld(Today, {}, TODAY);
	if (today.kind !== "ready") return today.kind === "loading" ? undefined : NO_JOBS;
	// Read out now: `data` itself changes with the next news.
	const { running, done } = today.held.data;
	return { running, done };
}

type Lists = { readonly today: TodayRead; readonly jobs: readonly Job[]; readonly isRead: boolean };
/** A job goes from one list into another in two steps: so long both are given time, lest it is in none of them for a moment. */
const SETTLE_MS = 150;
/** So long at most while ever more changes come: what its reader may no longer see has to go. */
const SETTLE_MOST_MS = 600;

/** The lists as they were until a change in them has settled. */
function useSettled(now: Lists): Lists {
	const keyOf = ({ today, jobs, isRead }: Lists) =>
		[isRead, ...[today?.running, today?.done, jobs].map((list) => list?.map(jobKey).join())].join("|");
	const [held, setHeld] = useState(now);
	const settle = useEffectEvent(() => setHeld(now));
	// The first lists have nothing to wait for.
	if (now.isRead && !held.isRead) setHeld(now);
	const key = keyOf(now);
	const isChanging = keyOf(held) !== key;
	const since = useRef<number | undefined>(undefined);
	// biome-ignore lint/correctness/useExhaustiveDependencies: each further change starts the time anew
	useEffect(() => {
		if (!isChanging) {
			since.current = undefined;
			return;
		}
		since.current ??= performance.now();
		const timer = setTimeout(settle, Math.min(SETTLE_MS, since.current + SETTLE_MOST_MS - performance.now()));
		return () => clearTimeout(timer);
	}, [isChanging, key]);
	return held.isRead && isChanging ? held : now;
}

/** Those done while this is drawn, each for `DONE_MS`: one that was done before is no news. */
function useFinished(open: readonly Job[], closed: readonly Job[]): readonly Job[] {
	const known = useRef(new Set<string>());
	const [fresh, setFresh] = useState<readonly { readonly job: Job; readonly until: number }[]>([]);
	const look = useEffectEvent(() => {
		const until = performance.now() + DONE_MS;
		const jobs = newlyDone(known.current, open, closed, Date.now());
		if (jobs.length > 0) setFresh((now) => [...now, ...jobs.map((job) => ({ job, until }))]);
	});
	const key = [...open, ...closed].map(jobKey).join();
	// biome-ignore lint/correctness/useExhaustiveDependencies: only where a job changed
	useLayoutEffect(() => look(), [key]);
	useEffect(() => {
		const [next] = fresh;
		if (next === undefined) return;
		const over = () => setFresh((now) => now.filter(({ until }) => until > performance.now()));
		const timer = setTimeout(over, next.until - performance.now());
		return () => clearTimeout(timer);
	}, [fresh]);
	return fresh.map(({ job }) => job);
}

/** What is known of all jobs and requests, but for the sessions that ask. Inside `WaitingSessions`. */
export function useKnown(latest: TodayRead) {
	const needs = useNeeds();
	const isListed = latest !== undefined && !needs.isPending;
	const { today, jobs } = useSettled({ today: latest, jobs: needs.jobs, isRead: isListed });
	const requests = useRequests();
	const { seen } = useSeen();
	const done = useDoneToday(today?.done ?? NO_JOBS.done);
	const running = today?.running;
	const finished = useFinished([...jobs, ...(running ?? [])], done);
	return {
		needs,
		isPending: needs.isPending || seen === undefined,
		known: {
			// Until it is known whether its reader looked at one that failed, nothing is said of it.
			needs: jobs.filter((job) => job.state !== "failed" || (seen !== undefined && !isBroken(job, seen))),
			broken: seen === undefined ? [] : jobs.filter((job) => isBroken(job, seen)),
			...{ running, done, finished, requests, questions: needs.questions },
		} satisfies Omit<Known, "asking">,
	};
}

type About = { readonly paused: boolean; readonly role: string };

/** Of a project's bot, by the sessions listed of the project. */
export function useBotState(project: WorkspaceId, about: About) {
	const { t } = useMessages(messages);
	const { asking } = useAsking();
	const { known, isPending } = useKnown(useToday());
	const list = useSelection(BotSessions, { workspace: project });
	const rows: readonly SelectionRow<WorkspaceId>[] = list.kind === "ready" ? list.rows : [];
	const session = rows.find(({ attention }) => attention === "working")?.name;
	const lines = botLines(project, { ...known, asking }, { ...about, session }, t);
	// Before all is read, what comes first may still be missing.
	return stateOf(isPending ? { needs: lines.needs } : lines);
}

/** Its sessions the reader may open. */
export function useTalks(coordinator: CoordinatorId): readonly Talk[] {
	const told = useHeld(Talks, {}, TALKS);
	return told.kind === "ready" ? told.held.data.talks.filter((one) => one.coordinator === coordinator) : [];
}

type Its = {
	readonly coordinator: CoordinatorId;
	readonly talks: readonly Talk[];
	readonly known: Omit<Known, "asking">;
	/** As `useKnown` says. */
	readonly isPending: boolean;
};

export function useCoordinatorState({ coordinator, talks, known, isPending }: Its, about: About) {
	const { t } = useMessages(messages);
	const waiting = useWaiting();
	const [picked] = usePreference(Picked);
	// The one the door shows.
	const talk = talks.find((one) => talkKey(one) === picked) ?? talks[0];
	const activity = useWorkspace(talk?.session ?? undefined, ACTIVITY);
	const works = activity.kind === "ready" && activity.held.data.activity.attention === "working";
	const asking = talks.find((one) => one.session !== null && waiting.has(one.session));
	const asks = asking && { session: asking.session as SessionId, name: asking.sessionName };
	const lines = coordinatorLines(coordinator, known, { ...about, asks, works }, t);
	return { talk, asks, state: stateOf<Line>(isPending ? { needs: lines.needs } : lines) };
}
