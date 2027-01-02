// How each bot and coordinator is now, from the lists the page holds already: for its words and its face.
import type { SelectionRow, SessionId, WorkspaceId } from "@earendil-works/pi-roam/v1";
import { sessionOf } from "@earendil-works/pi-roam/v1";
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
import { useRequests, useWaiting } from "./waiting.tsx";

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
	return today.kind === "ready" ? today.held.data : today.kind === "loading" ? undefined : NO_JOBS;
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
export function useKnown(today: TodayRead) {
	const needs = useNeeds();
	const requests = useRequests();
	const { seen } = useSeen();
	const done = useDoneToday(today?.done ?? NO_JOBS.done);
	const running = today?.running;
	const finished = useFinished([...needs.jobs, ...(running ?? [])], done);
	return {
		needs,
		isPending: needs.isPending || seen === undefined,
		known: {
			// Until it is known whether its reader looked at one that failed, nothing is said of it.
			needs: needs.jobs.filter((job) => job.state !== "failed" || (seen !== undefined && !isBroken(job, seen))),
			broken: seen === undefined ? [] : needs.jobs.filter((job) => isBroken(job, seen)),
			...{ running, done, finished, requests, questions: needs.questions },
		} satisfies Omit<Known, "asking">,
	};
}

type About = { readonly paused: boolean; readonly role: string };

/** Of a project's bot, by the sessions listed of the project. */
export function useBotState(project: WorkspaceId, about: About) {
	const { t } = useMessages(messages);
	const waiting = useWaiting();
	const { known } = useKnown(useToday());
	const list = useSelection(BotSessions, { workspace: project });
	const rows: readonly SelectionRow<WorkspaceId>[] = list.kind === "ready" ? list.rows : [];
	const asking = rows.flatMap(({ row, name }) => (waiting.has(row) ? { session: sessionOf(row), name, project } : []));
	const session = rows.find(({ attention }) => attention === "working")?.name;
	return stateOf(botLines(project, { ...known, asking }, { ...about, session }, t));
}

/** Its sessions the reader may open. */
export function useTalks(coordinator: CoordinatorId): readonly Talk[] {
	const told = useHeld(Talks, {}, TALKS);
	return told.kind === "ready" ? told.held.data.talks.filter((one) => one.coordinator === coordinator) : [];
}

export function useCoordinatorState(
	{ coordinator, talks, known }: { coordinator: CoordinatorId; talks: readonly Talk[]; known: Omit<Known, "asking"> },
	about: About,
) {
	const { t } = useMessages(messages);
	const waiting = useWaiting();
	const [picked] = usePreference(Picked);
	// The one the door shows.
	const talk = talks.find((one) => talkKey(one) === picked) ?? talks[0];
	const activity = useWorkspace(talk?.session ?? undefined, ACTIVITY);
	const works = activity.kind === "ready" && activity.held.data.activity.attention === "working";
	const asking = talks.find((one) => one.session !== null && waiting.has(one.session));
	const asks = asking && { session: asking.session as SessionId, name: asking.sessionName };
	return { talk, asks, state: stateOf<Line>(coordinatorLines(coordinator, known, { ...about, asks, works }, t)) };
}
