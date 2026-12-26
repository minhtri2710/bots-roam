// What waits for one person, by the page's own rule, read as that person: what they may no longer see isn't there.
import {
	type Host,
	type PersonId,
	PI_WORKSPACE,
	type PiRoamPrincipal,
	RequestInbox,
	type RequestView,
	type SessionId,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { CodingApp } from "@earendil-works/pi-roam/v1/coding";
import { SignIns } from "@earendil-works/pi-roam/v1/server/sign-in";
import { ReadAt } from "@earendil-works/pi-roam/v1/sessions";
import { BotsApp, type CoordinatorId, type Job, JobRequest, JobsForMe, ProfileRequest } from "../contract.ts";
import { AllSessions, botsNow, type Call, type Row, rowsOf, sessionsOf } from "../dream/places.ts";
import { CallRequest } from "../gate/contract.ts";
import { holds } from "../jobs/follow.ts";
import { allOf } from "../jobs/store.ts";
import { PersonRequest } from "../looks/contract.ts";
import { titled } from "../src/words.ts";
import { answerKey, jobKey, requestKey } from "./contract.ts";

export type Server = Pick<Host<PiRoamPrincipal>, "root">;

/** What is answered or seen this soon isn't worth a notice. */
export const HOLD_MS = 30_000;
/** A job that ended is its coordinator's to look at first. */
export const JOB_HOLD_MS = 10 * 60_000;

export type Matter = {
	/** A person who was told of one of them, or saw it, knows the matter. */
	readonly keys: string[];
	/** When it began to wait, and when it is worth a notice. */
	readonly at: number;
	due: number;
	/** Where it is, whose settings hold for it. */
	readonly place: WorkspaceId;
	/** The sessions whose chat shows it, and whether the Inbox does: having that on screen is having seen it. */
	readonly shownAt: SessionId[];
	readonly inInbox: boolean;
	path: string;
	title: string;
	body: string;
};

const LINE_MAX = 160;
const short = (text: string) => {
	const all = titled(text);
	return all.length > LINE_MAX ? `${all.slice(0, LINE_MAX)}…` : all;
};
const asWorkspace = (session: SessionId) => session as unknown as WorkspaceId;
const at = (workspace: WorkspaceId, app: string, piece: readonly string[] = []) =>
	`/at/w/${[workspace, ...(piece.length === 0 ? [] : ["-", ...piece])].map(encodeURIComponent).join("/")}?app=${app}`;
/** The Bots app, whose list has all that waits. */
export const LIST_PATH = `/?app=${BotsApp}`;

const OURS: readonly string[] = [JobRequest, ProfileRequest, CallRequest, PersonRequest].map(({ name }) => name);
const ENDED = { failed: "A job failed", stopped: "A job stopped", reported: "A job is reported" } as const;
const isEnded = (job: Job): job is Job & { state: keyof typeof ENDED } => Object.hasOwn(ENDED, job.state);

/** The sessions that coordinators work in now. */
export async function coordinatorSessions(ctx: Call): Promise<Row[]> {
	const rows = new Map<SessionId, Row>();
	for (const bot of await botsNow(ctx)) {
		if (!bot.coordinator) continue;
		for (const row of await sessionsOf(bot, ctx))
			if (await holds({ coordinator: bot.thing as unknown as CoordinatorId, asker: row.session }, ctx))
				rows.set(row.session, row);
	}
	return [...rows.values()];
}

const asPerson = <A>(host: Server, person: PersonId, act: (ctx: Call) => Promise<A>, ctx: Call): Promise<A> =>
	host.root(act, ctx, { principal: { kind: "person", person, name: "" } });

function ofRequest({ request, conversation, workspace, raisedAt, description }: RequestView): Matter {
	const session = conversation?.session;
	return {
		keys: [requestKey(request)],
		...{ at: raisedAt, due: raisedAt + HOLD_MS, place: workspace },
		shownAt: session === undefined ? [] : [session],
		inInbox: true,
		path: session === undefined ? at(workspace, CodingApp, ["~inbox", request]) : at(asWorkspace(session), CodingApp),
		...{ title: "Needs you", body: short(description) },
	};
}

/** What waits for `person`: requests of Bots and of the sessions `talks`, and jobs that ended. */
export async function waitingFor(person: PersonId, talks: readonly Row[], host: Server, ctx: Call): Promise<Matter[]> {
	const { requests, jobs } = await asPerson(
		host,
		person,
		async (own) => {
			const inbox = await own.get(RequestInbox, {});
			const requests = await allOf(async ({ after }) => {
				const { rows, next } = await inbox.actionablePage(
					{ limit: 100, ...(after && { after: after as never }) },
					own,
				);
				return next === undefined ? { items: rows } : { items: rows, next };
			});
			const held = await (await own.get(JobsForMe, {})).jobs.watch(own);
			const jobs = [...held.value];
			await held.stop();
			return { requests, jobs };
		},
		ctx,
	);
	const ended = new Map<string, Matter>();
	for (const job of jobs) {
		if (!isEnded(job)) continue;
		const { id, project, session, changedAt, title, projectName } = job;
		ended.set(id, {
			keys: [jobKey(job)],
			...{ at: changedAt, due: changedAt + JOB_HOLD_MS, place: project },
			shownAt: session === null ? [] : [session],
			inInbox: false,
			path: at(project, BotsApp),
			...{ title: ENDED[job.state], body: short(`${title} (${projectName})`) },
		});
	}
	// A job that waits is told by what its session asks.
	const asking = new Set([
		...talks.map(({ session }) => session),
		...jobs.flatMap(({ state, session }) => (state === "waiting" && session !== null ? [session] : [])),
	]);
	const matters = [...ended.values()];
	for (const one of requests) {
		const { type, conversation, workspace, input } = one;
		if (!OURS.includes(type) && !asking.has(conversation?.session ?? (workspace as unknown as SessionId))) continue;
		const matter = ofRequest(one);
		// A coordinator that asks about a job which ended: one matter, answered where it asks.
		const about = type === PersonRequest.name ? ended.get((input as { matter: string }).matter) : undefined;
		if (about === undefined) {
			matters.push(matter);
			continue;
		}
		about.keys.push(...matter.keys);
		about.shownAt.push(...matter.shownAt);
		about.due = Math.min(about.due, matter.due);
		Object.assign(about, { path: matter.path, title: matter.title, body: matter.body });
	}
	return matters;
}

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
			path: at(asWorkspace(session), CodingApp),
			...{ title: short(name), body: "An answer is ready." },
		};
	});

/** For everyone with a sign-in, up to when they read each session they see. */
export async function readBy(host: Server, ctx: Call): Promise<Map<PersonId, Map<SessionId, number>>> {
	const signIns = await ctx.get(SignIns, {});
	const persons = new Set<PersonId>();
	for (const { principal } of await allOf((options) => signIns.rows.all.page({}, 100, ctx, options)))
		if (principal.kind === "person") persons.add(principal.person);
	const read = new Map<PersonId, Map<SessionId, number>>();
	for (const person of persons) {
		const rows = await asPerson(host, person, (own) => rowsOf(AllSessions.name, PI_WORKSPACE, own), ctx);
		read.set(
			person,
			new Map(
				rows.map(({ row, marks }) => {
					const mark = marks[ReadAt.name];
					return [row as unknown as SessionId, typeof mark === "number" ? mark : 0];
				}),
			),
		);
	}
	return read;
}
