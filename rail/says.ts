// What is true of a bot or a coordinator now and how each of it is said: `stateOf` takes the first for its words and its face.
import type { EpochMs, RequestId, SessionId, WorkspaceId } from "@earendil-works/pi-roam/v1";
import type { Ask, Job } from "../contract.ts";
import { isStopping } from "../view/data.ts";
import { isDone, type Lines } from "../view/state.ts";
import { type Asking, isUnnamed } from "../view/waiting.tsx";
import type { Words } from "./messages.ts";

export type Known = {
	/** The jobs that wait for the reader, without the broken ones. */
	readonly needs: readonly Job[];
	/** Those that failed and that the reader hasn't looked at. */
	readonly broken: readonly Job[];
	/** Undefined while they are read. */
	readonly running: readonly Job[] | undefined;
	/** Those closed in the last 24 hours. */
	readonly done: readonly Job[];
	/** Those of them that were done just now, while the page was open. */
	readonly finished: readonly Job[];
	/** What each waiting job waits for, by its id. */
	readonly questions: ReadonlyMap<string, Ask | undefined>;
	readonly asking: readonly Asking[];
	readonly requests: readonly Ask[];
};
/** What a row says; `at`: since when. */
export type Line = {
	readonly text: string;
	/** In a word. */
	readonly short: string;
	/** The reader has to do something. */
	readonly needs?: boolean;
	readonly at?: EpochMs;
	/** What it is about, to lead there. */
	readonly from?: { readonly job: Job } | { readonly session: SessionId } | { readonly request: RequestId };
};

/** What of a project's bot needs its reader. */
export function needOf(
	project: WorkspaceId,
	{ needs: waiting, questions, asking, requests }: Known,
	t: Words,
): Line | undefined {
	const needs = { short: t("needs"), needs: true } as const;
	const job = waiting.find((one) => one.project === project);
	if (job !== undefined) {
		const question = questions.get(job.id);
		const isInInbox = question !== undefined && question.session === null;
		return {
			...needs,
			text: t("needsFor", job.title),
			from: isInInbox ? { request: question.request } : { job },
		};
	}
	const asks = asking.find((one) => one.project === project);
	if (asks !== undefined) {
		const text = isUnnamed(asks.session, requests) ? t("needs") : t("needsFor", asks.name);
		return { ...needs, text, from: { session: asks.session } };
	}
	// Of the project itself: it is answered in the Inbox, for it has no session that shows it.
	const own = requests.find((one) => one.workspace === project && one.session === null);
	return own && { ...needs, text: t("needs"), from: { request: own.request } };
}

export function failureOf(project: WorkspaceId, { broken }: Known, t: Words): Line | undefined {
	const job = broken.find((one) => one.project === project);
	return job && { text: t("failedFor", job.title), short: t("failed"), needs: true, from: { job } };
}

const sinceOf = ({ state, openedAt, changedAt }: Job): EpochMs =>
	state === "running" && openedAt !== null ? openedAt : changedAt;

const SHORT = { stopping: "stoppingNow", opening: "openingNow", workingOn: "working" } as const;

/** `waits`: of a job that waits for a person, who may be another than the reader; else of one at work. */
export function jobOf(project: WorkspaceId, { running }: Known, t: Words, waits = false): Line | undefined {
	const job = running?.find((one) => one.project === project && (one.state === "waiting") === waits);
	if (job === undefined) return undefined;
	const about = { at: sinceOf(job), from: { job } };
	if (waits) return { text: t("waits", job.title), short: t("waitsNow"), ...about };
	const says = isStopping(job) ? "stopping" : job.state === "opening" ? "opening" : "workingOn";
	return { text: t(says, job.title), short: t(SHORT[says]), ...about };
}

/** What a bot at rest did last, else what it is for. */
const restOf = (done: Job | undefined, role: string, t: Words): Line | undefined =>
	done !== undefined
		? { text: t("lastDone", done.title), short: "", at: done.changedAt }
		: role === ""
			? undefined
			: { text: role, short: "" };
/** A bot that is paused may still have work that goes on. */
const pausedOf = (working: Line | undefined, t: Words): Line => ({
	text: [t("paused"), working?.text].filter(Boolean).join(" · "),
	short: t("paused"),
});
const finishedOf = (job: Job | undefined, t: Words): Line | undefined =>
	job && { text: t("justDone", job.title), short: t("doneNow") };

/** Of a project's bot. `session`: the name of one at work. */
export function botLines(
	project: WorkspaceId,
	known: Known,
	{ paused, session, role }: { readonly paused: boolean; readonly session: string | undefined; readonly role: string },
	t: Words,
): Lines<Line> {
	const isIts = (job: Job) => job.project === project;
	const working =
		jobOf(project, known, t) ??
		(session === undefined ? undefined : { text: t("workingOn", session), short: t("working") });
	const first = {
		needs: needOf(project, known, t) ?? jobOf(project, known, t, true),
		failed: failureOf(project, known, t),
	};
	// Until the jobs at work are read, it can't be told from one at rest.
	if (known.running === undefined) return first;
	return {
		...first,
		paused: paused ? pausedOf(working, t) : undefined,
		working,
		done: finishedOf(known.finished.find(isIts), t),
		idle: restOf(
			known.done.find((job) => isIts(job) && isDone(job)),
			role,
			t,
		),
	};
}

/** Of a coordinator, which counts its jobs. `asks`: its session that asks something; `works`: whether its chat is at work. */
export function coordinatorLines(
	coordinator: Job["coordinator"],
	{ needs: waiting, broken, running, finished, done, requests }: Omit<Known, "questions" | "asking">,
	it: {
		readonly asks: { readonly session: SessionId; readonly name: string } | undefined;
		readonly paused: boolean;
		readonly works: boolean;
		readonly role: string;
	},
	t: Words,
): Lines<Line> {
	const isIts = (job: Job) => job.coordinator === coordinator;
	const jobs = running?.filter(isIts) ?? [];
	const stops = jobs.filter(isStopping).length;
	const works = jobs.length - stops;
	const parts = [works > 0 && t("atWork", works), stops > 0 && t("jobsStopping", stops)];
	const text = jobs.length > 0 ? parts.filter((part) => part !== false).join(", ") : it.works ? t("working") : "";
	const working = text === "" ? undefined : { text, short: t("working") };
	const failed = broken.filter(isIts).length;
	const need = waiting.filter(isIts).length;
	// Another person than the reader may have to answer.
	const waits = jobs.filter(({ state }) => state === "waiting").length;
	const needs = { short: t("needs"), needs: true } as const;
	const first = {
		needs:
			it.asks !== undefined
				? { ...needs, text: isUnnamed(it.asks.session, requests) ? t("needs") : t("needsFor", it.asks.name) }
				: need > 0
					? { ...needs, text: t("jobsNeed", need) }
					: waits > 0
						? { text: t("jobsWait", waits), short: t("waitsNow") }
						: undefined,
		failed: failed === 0 ? undefined : { text: t("jobsFailed", failed), short: t("failed"), needs: true },
	};
	if (running === undefined) return first;
	return {
		...first,
		paused: it.paused ? pausedOf(working, t) : undefined,
		working,
		done: finishedOf(finished.find(isIts), t),
		idle: restOf(
			done.find((job) => isIts(job) && isDone(job)),
			it.role,
			t,
		),
	};
}
