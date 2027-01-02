// What waits for one person, by the page's own rule, read as that person: what they may no longer see isn't there.
import {
	BACKGROUND_CONTEXT,
	type Host,
	isChordError,
	type PersonId,
	type PiRoamPrincipal,
	RequestInbox,
	type RequestView,
	reportError,
	type SessionId,
	type ThingId,
	Workspace,
	type WorkspaceId,
	withAbortSignal,
} from "@earendil-works/pi-roam/v1";
import { CodingApp } from "@earendil-works/pi-roam/v1/coding";
import { SignIns } from "@earendil-works/pi-roam/v1/server/sign-in";
import { ReadAt } from "@earendil-works/pi-roam/v1/sessions";
import { markOf } from "../calendar/mark.ts";
import {
	BotsApp,
	type CoordinatorId,
	type Job,
	JobRequest,
	JobsForMe,
	LeaveRequest,
	ProfileRequest,
	QuestionRequest,
	QuietRequest,
} from "../contract.ts";
import { botsNow, type Call, type Row, sessionsOf } from "../dream/places.ts";
import { CallRequest } from "../gate/contract.ts";
import { holds, sessionsWith } from "../jobs/follow.ts";
import { allOf, JobStore } from "../jobs/store.ts";
import { PersonRequest } from "../looks/contract.ts";
import { titled } from "../src/words.ts";
import { isPersonAsk, UpdateRequest } from "../updates/contract.ts";
import { answerKey, jobKey, requestKey } from "./contract.ts";

export type Server = Pick<Host<PiRoamPrincipal>, "root">;

/** What is answered or seen this soon isn't worth a notice. */
export const HOLD_MS = 30_000;
/** A job that ended is its coordinator's to look at first. */
export const JOB_HOLD_MS = 10 * 60_000;

type From = {
	readonly sessions: readonly SessionId[];
	/** The job it is about. */
	readonly job?: string;
	/** What a coordinator asks about: a job's id, or anything else. */
	readonly matter?: string;
	/** The proposal a person is asked to apply, and the bot or coordinator it is for. */
	readonly proposal?: { readonly id: string; readonly thing: ThingId };
};

export type Matter = {
	/** A person who was told of one of them, or saw it, knows the matter. */
	readonly keys: string[];
	/** Of the job a question is about: known with the question, but knowing the job isn't knowing what is asked. */
	readonly about?: string;
	/** When it began to wait, and when it is worth a notice. */
	readonly at: number;
	due: number;
	/** Where it is, whose settings hold for it. */
	readonly place: WorkspaceId;
	/** The sessions whose chat shows it, and whether the Inbox does: having that on screen is having seen it. */
	readonly shownAt: SessionId[];
	readonly inInbox: boolean;
	/** Whose words or name `title` and `body` may hold: see `mayTell`. */
	readonly from: From;
	/** An ordinary session's, for who wants every question: counted apart, and never told by what it is. */
	readonly isOther?: boolean;
	path: string;
	title: string;
	body: string;
};

const LINE_MAX = 160;
const letters = new Intl.Segmenter(undefined, { granularity: "grapheme" });
/** On one line, cut between whole characters: an emoji may be many units long. */
export function short(text: string): string {
	const all = titled(text);
	if (all.length <= LINE_MAX) return all;
	let end = 0;
	for (const { index, segment } of letters.segment(all)) {
		if (index + segment.length > LINE_MAX) break;
		end = index + segment.length;
	}
	return `${all.slice(0, end)}…`;
}
const asWorkspace = (session: SessionId) => session as unknown as WorkspaceId;
const at = (workspace: WorkspaceId, app: string, piece: readonly string[] = []) =>
	`/at/w/${[workspace, ...(piece.length === 0 ? [] : ["-", ...piece])].map(encodeURIComponent).join("/")}?app=${app}`;
/** The Bots app, whose list has all that waits. */
export const LIST_PATH = `/?app=${BotsApp}`;

const OURS: readonly string[] = [
	JobRequest,
	LeaveRequest,
	QuestionRequest,
	QuietRequest,
	ProfileRequest,
	CallRequest,
	PersonRequest,
	UpdateRequest,
].map(({ name }) => name);
const ENDED = { failed: "A job failed", stopped: "A job stopped", reported: "A job is reported" } as const;
const isEnded = (job: Job): job is Job & { state: keyof typeof ENDED } => Object.hasOwn(ENDED, job.state);

/** What `act` answers, or `otherwise` once its error is reported: one that fails keeps no other back. */
export async function orElse<A, B>(act: () => Promise<A>, otherwise: B, ctx: Call): Promise<A | B> {
	try {
		return await act();
	} catch (error) {
		ctx.abortSignal?.throwIfAborted();
		reportError("bots: looking for what to tell", error, ctx);
		return otherwise;
	}
}

/** Does `act` for all at once; the error of one is reported and keeps no other back. */
export const eachApart = async <A>(all: Iterable<A>, act: (one: A) => Promise<void>, ctx: Call): Promise<void> => {
	await Promise.all([...all].map((one) => orElse(() => act(one), undefined, ctx)));
};

const READ_MS = 10_000;
const limited = ({ abortSignal }: Call) =>
	withAbortSignal(
		AbortSignal.any([AbortSignal.timeout(READ_MS), ...(abortSignal === undefined ? [] : [abortSignal])]),
		BACKGROUND_CONTEXT,
	);
/** A read by the server that ends in time: one that never did would hold every later notice. */
export const inTime = <A>(host: Server, act: (ctx: Call) => Promise<A>, ctx: Call): Promise<A> =>
	host.root(act, limited(ctx));

/** The sessions that coordinators work in now. */
export async function coordinatorSessions(host: Server, ctx: Call): Promise<Row[]> {
	const rows = new Map<SessionId, Row>();
	for (const bot of await orElse(() => inTime(host, botsNow, ctx), [], ctx)) {
		if (!bot.coordinator) continue;
		const coordinator = bot.thing as unknown as CoordinatorId;
		for (const row of await orElse(() => inTime(host, (own) => sessionsOf(bot, own), ctx), [], ctx))
			if (
				await orElse(() => inTime(host, (own) => holds({ coordinator, asker: row.session }, own), ctx), false, ctx)
			)
				rows.set(row.session, row);
	}
	return [...rows.values()];
}

const asPerson = <A>(host: Server, person: PersonId, act: (ctx: Call) => Promise<A>, ctx: Call): Promise<A> =>
	host.root(act, limited(ctx), { principal: { kind: "person", person, name: "" } });

function fromOf({ type, conversation, workspace, input }: RequestView): From {
	// Where a session itself is the place, it is the one that asks.
	const sessions = [workspace as unknown as SessionId, ...(conversation === undefined ? [] : [conversation.session])];
	if ([JobRequest, LeaveRequest, QuestionRequest, QuietRequest].some(({ name }) => name === type))
		return { sessions, job: (input as { job: string }).job };
	if (isPersonAsk(type)) return { sessions, matter: (input as { matter: string }).matter };
	if (type === ProfileRequest.name) {
		const { proposal, thing } = input as { proposal: string; thing: { id: ThingId } };
		return { sessions, proposal: { id: proposal, thing: thing.id } };
	}
	return { sessions };
}

/** The job a request is about. */
export const jobOf = (view: RequestView): string | undefined => fromOf(view).job;

function ofRequest(view: RequestView): Matter {
	const { request, conversation, workspace, raisedAt, description } = view;
	const session = conversation?.session;
	return {
		keys: [requestKey(request)],
		...{ at: raisedAt, due: raisedAt + HOLD_MS, place: workspace },
		shownAt: session === undefined ? [] : [session],
		inInbox: true,
		from: fromOf(view),
		path: session === undefined ? at(workspace, CodingApp, ["~inbox", request]) : at(asWorkspace(session), CodingApp),
		...{ title: "Needs you", body: short(description) },
	};
}

/** Whether `person` pressed Stop on the job. One stopped in its session doesn't say by whom, and is told. */
const isStoppedBy = (person: PersonId, { id, state, why }: Job, host: Server, ctx: Call): Promise<boolean> =>
	orElse(
		async () => {
			// Failed as paused: it was being opened when all work was stopped.
			if (state !== "stopped" && !(state === "failed" && why === "paused")) return false;
			const page = await inTime(
				host,
				async (own) => (await own.get(JobStore, {})).jobs.one.page({ id }, 1, own),
				ctx,
			);
			return page.items[0]?.stoppedBy === person;
		},
		false,
		ctx,
	);

/**
 * What waits for `person`: requests of Bots and of the sessions `talks`, and jobs that ended. `everySince`: also every other
 * request that came after it.
 */
export async function waitingFor(
	person: PersonId,
	talks: readonly Row[],
	host: Server,
	ctx: Call,
	everySince = Number.POSITIVE_INFINITY,
): Promise<Matter[]> {
	const inboxOf = async (own: Call) => {
		const inbox = await own.get(RequestInbox, {});
		return allOf(async ({ after }) => {
			const { rows, next } = await inbox.actionablePage(
				{ limit: 100, ...(after && { after: after as never }) },
				own,
			);
			return next === undefined ? { items: rows } : { items: rows, next };
		});
	};
	const jobsOf = async (own: Call) => {
		const held = await (await own.get(JobsForMe, {})).jobs.watch(own);
		const jobs = [...held.value];
		await held.stop();
		return jobs;
	};
	const [requests, jobs] = await Promise.all([
		orElse(() => asPerson(host, person, inboxOf, ctx), [], ctx),
		orElse(() => asPerson(host, person, jobsOf, ctx), [], ctx),
	]);
	const ended = new Map<string, Matter>();
	for (const job of jobs) {
		if (!isEnded(job) || (await isStoppedBy(person, job, host, ctx))) continue;
		const { id, project, session, changedAt, title, projectName } = job;
		ended.set(id, {
			keys: [jobKey(job)],
			...{ at: changedAt, due: changedAt + JOB_HOLD_MS, place: project },
			shownAt: session === null ? [] : [session],
			inInbox: false,
			from: { sessions: [], job: id },
			// Without a session its person can open, the project's bot page has the job.
			path: session === null || job.hidden ? at(project, BotsApp) : at(asWorkspace(session), CodingApp),
			...{ title: ENDED[job.state], body: short(`${title} (${projectName})`) },
		});
	}
	// A job that waits is told by what its session asks.
	const asking = new Set([
		...talks.map(({ session }) => session),
		...jobs.flatMap(({ state, session }) => (state === "waiting" && session !== null ? [session] : [])),
	]);
	const matters: Matter[] = [];
	const asked = new Set<string>();
	for (const one of requests) {
		const { type, conversation, workspace, input } = one;
		if (!OURS.includes(type) && !asking.has(conversation?.session ?? (workspace as unknown as SessionId))) {
			if (one.raisedAt > everySince) matters.push({ ...ofRequest(one), isOther: true });
			continue;
		}
		const matter = ofRequest(one);
		// A coordinator that asks about a job which ended: a matter of its own, whose notice does for the job too, but not
		// for one that ended again since.
		const job = isPersonAsk(type) ? (input as { matter: string }).matter : "";
		const its = ended.get(job);
		const about = its !== undefined && its.at <= matter.at ? its.keys[0] : undefined;
		if (about !== undefined) asked.add(job);
		matters.push(about === undefined ? matter : { ...matter, about });
	}
	return [...[...ended].flatMap(([id, matter]) => (asked.has(id) ? [] : [matter])), ...matters];
}

/**
 * Whether a notice may say what `matter` is. Not where a session with a calendar's mark has to do with it, or with a job it
 * is about: words of an event would leave Pi and stand on a lock screen. In doubt it may not. Nor of an ordinary session, which
 * may be Private, or name one that is.
 */
export const mayTell = async (
	{ from, isOther }: Pick<Matter, "from" | "isOther">,
	host: Server,
	ctx: Call,
	inside?: SessionId | null,
): Promise<boolean> =>
	isOther !== true &&
	orElse(
		() =>
			inTime(
				host,
				async (own) => {
					const { jobs, proposals } = await own.get(JobStore, {});
					const { job, matter, proposal } = from;
					const about = job ?? matter;
					const rows = about === undefined ? [] : (await jobs.one.page({ id: about }, 1, own)).items;
					if (job !== undefined && rows.length === 0) return false;
					const sessions = new Set(from.sessions);
					if (proposal !== undefined) {
						// Only a bot's newest is kept: whose a replaced one was, nobody can tell.
						const [kept] = (await proposals.of.page({ thing: proposal.thing }, 1, own)).items;
						if (kept?.proposal.id !== proposal.id) return false;
						sessions.add(kept.proposal.session);
					}
					for (const session of from.sessions)
						rows.push(...(await jobs.ofSession.page({ session }, 1, own)).items);
					for (const row of rows) for (const session of sessionsWith(row)) sessions.add(session);
					for (const session of sessions)
						if (session !== inside && (await markOf(session, own)) !== null) return false;
					return true;
				},
				ctx,
			),
		false,
		ctx,
	);

/** The same for one request. `inside`: the session in whose own chat it is said, whose mark doesn't count there. */
export const mayName = (view: RequestView, host: Server, ctx: Call, inside?: SessionId | null): Promise<boolean> =>
	mayTell({ from: fromOf(view) }, host, ctx, inside);

/** The answers that ended the runs of the sessions `talks`. */
export const answersOf = (talks: readonly Row[]): (Matter & { session: SessionId; answeredAt: number })[] =>
	talks.flatMap(({ session, parent, name, attention, summary }) => {
		if (summary === null || summary.answeredAt === 0) return [];
		const { run, busy, answeredAt } = summary;
		if (attention !== "none" || run !== "idle" || busy > 0) return [];
		return {
			...{ session, answeredAt, keys: [answerKey(session, answeredAt)] },
			...{ at: answeredAt, due: answeredAt + HOLD_MS, place: parent },
			shownAt: [session],
			inInbox: false,
			from: { sessions: [session] },
			path: at(asWorkspace(session), CodingApp),
			...{ title: short(name), body: "An answer is ready." },
		};
	});

/** Everyone with a sign-in. */
export async function signedInPeople(ctx: Call): Promise<PersonId[]> {
	const signIns = await ctx.get(SignIns, {});
	const rows = await allOf((options) => signIns.rows.all.page({}, 100, ctx, options));
	return [...new Set(rows.flatMap(({ principal }) => (principal.kind === "person" ? principal.person : [])))];
}

/**
 * Up to when `person` read `session`; `undefined`: they may not open it. Read in the workspace around it, which shows
 * them the way to what they were given and nothing else, also when that is this session alone.
 */
export async function readUpTo(
	person: PersonId,
	{ session, place }: { readonly session: SessionId; readonly place: WorkspaceId },
	host: Server,
	ctx: Call,
): Promise<number | undefined> {
	try {
		return await asPerson(
			host,
			person,
			async (own) => {
				const held = await (await own.get(Workspace, { workspace: place })).children.watch(own);
				const row = held.value.rows.find(({ workspace }) => workspace === asWorkspace(session));
				await held.stop();
				if (row?.presence.kind !== "present") return undefined;
				const mark = row.presence.marks[ReadAt.name];
				return typeof mark === "number" ? mark : 0;
			},
			ctx,
		);
	} catch (error) {
		if (isChordError(error, "forbidden")) return undefined;
		throw error;
	}
}

/** Whether any of `people` read `answer`. Whose mark can't be read counts as not: a notice too many beats none. */
export async function isReadByAny(
	people: readonly PersonId[],
	answer: { readonly session: SessionId; readonly place: WorkspaceId; readonly answeredAt: number },
	host: Server,
	ctx: Call,
): Promise<boolean> {
	const marks = await Promise.all(people.map((one) => orElse(() => readUpTo(one, answer, host, ctx), undefined, ctx)));
	return marks.some((mark) => (mark ?? 0) >= answer.answeredAt);
}
