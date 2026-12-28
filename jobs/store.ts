// The jobs, and the last text proposed for each bot. Every step of a job is one commit that names the states it may start
// from, so two that meet can't both take it. Server code of this plugin only: it checks no caller.
import {
	and,
	arr,
	bool,
	type Ctx,
	EpochMs,
	epochNow,
	eq,
	evolveTable,
	type FacetHost,
	gt,
	int,
	invalid,
	json,
	method,
	nul,
	obj,
	oneOf,
	opt,
	PersonId,
	type PiRoamPrincipal,
	queries,
	query,
	SessionId,
	type Static,
	str,
	ThingId,
	type Tx,
	union,
	uuidv7,
	WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import {
	BotId,
	COORDINATOR_JOBS,
	COORDINATOR_JOBS_A_DAY,
	CoordinatorId,
	JOB,
	JOB_STATES,
	JOB_WHYS,
	JobClosed,
	JobId,
	JobReport,
	PROPOSALS_A_DAY,
	Proposal,
	RequestIdSchema,
} from "../contract.ts";
import { botsPlugin } from "../plugin.ts";

const DAY_MS = 24 * 3_600_000;
const NO_SESSION = "" as SessionId;

const ASKED = {
	bot: BotId,
	coordinator: CoordinatorId,
	coordinatorName: str(),
	project: WorkspaceId,
	projectName: str(),
	asker: SessionId,
	...JOB,
};
const StateV1 = oneOf(...JOB_STATES);
/** `stopping`: it was stopped, or dropped (then `closed` is there already), but its session isn't known to be at rest. */
const State = oneOf(...JOB_STATES, "stopping");
const SessionOrNull = union([SessionId, nul()]);
const RequestOrNull = union([RequestIdSchema, nul()]);
const ReportOrNull = union([JobReport, nul()]);
const ClosedOrNull = union([JobClosed, nul()]);
const TimeOrNull = union([EpochMs, nul()]);
const Why = oneOf(...JOB_WHYS);
const Todo = oneOf("none", "archive", "stop");
const ROW_V1 = {
	id: JobId,
	...ASKED,
	state: StateV1,
	session: SessionOrNull,
	request: RequestOrNull,
	report: ReportOrNull,
	why: Why,
	detail: str(),
	openedAt: TimeOrNull,
	closed: ClosedOrNull,
	/** How often making its session was begun. */
	tries: int({ min: 0 }),
	/** What is left to do with the session of a closed one. */
	todo: Todo,
	/** In the name of its session until that is stored here: by it a session made before a crash is found. */
	mark: str(),
	/** Rises with each step. */
	rev: int({ min: 0 }),
	/** The step the coordinator is still to be told of; 0: none. */
	tell: int({ min: 0 }),
	askedAt: EpochMs,
	changedAt: EpochMs,
};
const JobRowV1 = obj(ROW_V1);
const ROW_V2 = {
	...ROW_V1,
	/** How often it was tried again after it failed or stopped by itself. */
	retries: int({ min: 0 }),
	/** The message that starts the last retry is still to be sent. */
	retrying: bool(),
	/** The person who stopped it on the Bots page. */
	stoppedBy: union([PersonId, nul()]),
};
const JobRowV2 = obj(ROW_V2);
export const JobRow = obj({
	...ROW_V2,
	state: State,
	/** When it was stopped or dropped: what others start in its session later isn't the job's. */
	stopAt: TimeOrNull,
	/** The person who approved this very job by its request; null where it started without one, or before this was kept. */
	approvedBy: union([PersonId, nul()]),
	/** What still worked there after the last try to stop it; empty before the first. */
	left: str(),
});
export type JobRow = Static<typeof JobRow>;
/** What a step may change. */
const Step = obj({
	state: opt(State),
	session: opt(SessionOrNull),
	request: opt(RequestOrNull),
	report: opt(ReportOrNull),
	why: opt(Why),
	detail: opt(str()),
	openedAt: opt(TimeOrNull),
	closed: opt(ClosedOrNull),
	tries: opt(int({ min: 0 })),
	retries: opt(int({ min: 0 })),
	retrying: opt(bool()),
	stoppedBy: opt(union([PersonId, nul()])),
	todo: opt(Todo),
	stopAt: opt(TimeOrNull),
	left: opt(str()),
});
export type Step = Static<typeof Step>;

const Proposed = {
	thing: ThingId,
	coordinator: bool(),
	name: str(),
	/** The profile's revision the text is for. */
	rev: int({ min: 0 }),
	proposal: Proposal,
};
/** `times`: when the last ones for this bot were made, those of 24 hours. */
export const ProposalRow = obj({ ...Proposed, times: arr(EpochMs) });
export type ProposalRow = Static<typeof ProposalRow>;

const Gone = union([obj({ workspace: WorkspaceId }), obj({ bot: BotId }), obj({ coordinator: CoordinatorId })]);

export const JobStore = botsPlugin.local("job-store", {
	version: 5,
	params: {},
	members: {
		jobs: queries(JobRow, {
			one: obj({ id: JobId }),
			/** The last changed first, as in `ofCoordinator`. */
			ofBot: obj({ bot: BotId, closed: bool() }),
			ofCoordinator: obj({ coordinator: CoordinatorId, closed: bool() }),
			/** The one its session was made for, also once it is closed. */
			ofSession: obj({ session: SessionId }),
			open: obj({}),
			/** The last changed first. */
			closedSince: obj({ since: EpochMs }),
			/** Those with something left to do. */
			active: obj({}),
		}),
		proposals: queries(ProposalRow, { of: obj({ thing: ThingId }), open: obj({}) }),
		/** Refused beyond the caps, and for a session that works on a job itself. `max`: the project's. */
		ask: method(obj({ job: obj(ASKED), state: oneOf("asked", "opening"), max: int() }), JobRow),
		/** From `asked` to `opening`: null when it isn't asked any more, `full` when the project has `max` opened ones. */
		begin: method(obj({ id: JobId, max: int(), approvedBy: opt(PersonId) }), union([JobRow, nul(), oneOf("full")])),
		/** Changes a job in one of the states `from`; null when it is in none of them. `tell`: the coordinator is told. */
		step: method(obj({ id: JobId, from: arr(State), to: Step, tell: opt(bool()) }), union([JobRow, nul()])),
		/** From `stopping` to stopped, or closed when it was dropped; null where it was stopped anew since `at`. */
		rested: method(obj({ id: JobId, at: TimeOrNull }), union([JobRow, nul()])),
		told: method(obj({ id: JobId, tell: int() })),
		/** A retry's message is sent, or not wanted any more. */
		sent: method(obj({ id: JobId })),
		/** Its session is about to be archived. `at`: now, when nothing hides it from the coordinator; else null. */
		archiving: method(obj({ id: JobId, at: TimeOrNull })),
		/** Nothing is left to do with its session. `archivedAt`: what the method of that name gives from now on. */
		done: method(obj({ id: JobId, archivedAt: TimeOrNull })),
		/**
		 * When this plugin archived its session, while nothing hid that from the coordinator; null: never, or by a version
		 * that didn't keep it. While the job still waits for it: the time given to `archiving`. Nobody can ask of an archived
		 * session whether it is Private, nor make one so.
		 */
		archivedAt: method(obj({ id: JobId }), TimeOrNull),
		/** Refused past the day's most. */
		propose: method(obj(Proposed)),
		/** Changes the thing's proposal while it is the one of `to.id` and open. */
		settle: method(obj({ thing: ThingId, to: Proposal })),
		/** Safe to repeat, as the hooks that call it are. */
		gone: method(obj({ what: Gone })),
	},
});

const JobsV1 = botsPlugin.table("jobs", {
	version: 1,
	columns: {
		id: str(),
		bot: BotId,
		coordinator: CoordinatorId,
		project: WorkspaceId,
		session: SessionId,
		closed: bool(),
		active: bool(),
		askedAt: EpochMs,
		changedAt: EpochMs,
		row: json(JobRowV1, { version: 1 }),
	},
	key: ["id"],
	indexes: {
		bot: ["bot", "closed", "changedAt"],
		coordinator: ["coordinator", "closed", "changedAt"],
		asked: ["coordinator", "askedAt"],
		project: ["project"],
		session: ["session"],
		closed: ["closed"],
		active: ["active"],
	},
});
const JobsV2 = evolveTable(JobsV1, (t) =>
	t
		.json(
			"row",
			json(JobRowV2, {
				version: 2,
				migrate: (old) => ({ ...(old as Static<typeof JobRowV1>), retries: 0, retrying: false, stoppedBy: null }),
			}),
		)
		.dropIndex("closed")
		.index("ended", ["closed", "changedAt"]),
);
const Jobs = evolveTable(JobsV2, (t) =>
	t.json(
		"row",
		json(JobRow, {
			version: 3,
			// Called alone, whichever version `old` has.
			migrate: (old) => ({
				...{ retries: 0, retrying: false, stoppedBy: null },
				...(old as Static<typeof JobRowV1> | Static<typeof JobRowV2>),
				...{ stopAt: null, left: "", approvedBy: null },
			}),
		}),
	),
);
/** Apart from the row: 0.6.0 refuses a newer version of the table above, and doesn't know this one. */
const Archived = botsPlugin.table("jobs-archived", {
	version: 1,
	columns: { id: str(), archivedAt: EpochMs },
	key: ["id"],
});
const Proposals = botsPlugin.table("proposals", {
	version: 1,
	columns: { thing: ThingId, open: bool(), row: json(ProposalRow, { version: 1 }) },
	key: ["thing"],
	indexes: { open: ["open"] },
});

const ofBot = ({ bot, closed }: { bot: BotId; closed: boolean }) =>
	query(Jobs)
		.where((row) => and(eq(row.bot, bot), eq(row.closed, closed)))
		.orderBy((row) => row.changedAt, "desc");
const ofCoordinator = ({ coordinator, closed }: { coordinator: CoordinatorId; closed: boolean }) =>
	query(Jobs)
		.where((row) => and(eq(row.coordinator, coordinator), eq(row.closed, closed)))
		.orderBy((row) => row.changedAt, "desc");
const ofSession = ({ session }: { session: SessionId }) => query(Jobs).where((row) => eq(row.session, session));

/** One that failed before it was opened takes no place: only a person or its coordinator still has to see it. */
const takesPlace = ({ state, session, closed }: JobRow) =>
	closed === null && state !== "closed" && !(state === "failed" && session === null);

export function serveJobStore(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(JobStore, (_params, self) => {
		const jobs = self.table(Jobs);
		const proposals = self.table(Proposals);
		const archived = self.table(Archived);
		const put = (tx: Tx, row: JobRow) => {
			const { id, bot, coordinator, project, askedAt, changedAt } = row;
			tx.put(jobs, {
				...{ id, bot, coordinator, project, askedAt, changedAt, row },
				session: row.session ?? NO_SESSION,
				closed: row.state === "closed",
				active: row.state !== "closed" || row.tell > 0 || row.todo !== "none",
			});
			return row;
		};
		const change = async (tx: Tx, id: string, from: readonly JobRow["state"][], to: Step, tell = false) => {
			const now = (await tx.get(jobs, { id }))?.row;
			if (now === undefined || !from.includes(now.state)) return null;
			const rev = now.rev + 1;
			// A step nobody is told of leaves nothing to tell of the state before it.
			const news = tell ? rev : to.state === undefined ? now.tell : 0;
			return put(tx, { ...now, ...to, rev, tell: news, changedAt: epochNow() });
		};
		const patch = async (tx: Tx, id: string, act: (row: JobRow) => JobRow) => {
			const now = (await tx.get(jobs, { id }))?.row;
			if (now !== undefined) put(tx, act(now));
			return null;
		};
		const keep = (tx: Tx, id: string, archivedAt: EpochMs | null) =>
			archivedAt === null ? tx.delete(archived, { id }) : tx.put(archived, { id, archivedAt });
		const putProposal = (tx: Tx, row: ProposalRow) =>
			tx.put(proposals, { thing: row.thing, open: row.proposal.state === "open", row });
		return {
			jobs: self.queries(
				jobs,
				{ map: ({ row }) => row, reads: ["row"] },
				{
					one: ({ id }: { id: string }) => query(Jobs).where((row) => eq(row.id, id)),
					ofBot,
					ofCoordinator,
					ofSession,
					open: (_args: Record<never, never>) => query(Jobs).where((row) => eq(row.closed, false)),
					closedSince: ({ since }: { since: EpochMs }) =>
						query(Jobs)
							.where((row) => and(eq(row.closed, true), gt(row.changedAt, since)))
							.orderBy((row) => row.changedAt, "desc"),
					active: (_args: Record<never, never>) => query(Jobs).where((row) => eq(row.active, true)),
				},
			),
			proposals: self.queries(
				proposals,
				{ map: ({ row }) => row, reads: ["row"] },
				{
					of: ({ thing }: { thing: ThingId }) => query(Proposals).where((row) => eq(row.thing, thing)),
					open: (_args: Record<never, never>) => query(Proposals).where((row) => eq(row.open, true)),
				},
			),
			ask: ({ job, state, max }, ctx) =>
				self.tx(async (tx) => {
					const { coordinator, bot, asker } = job;
					for await (const _own of tx.rows(jobs, ofSession({ session: asker })))
						throw invalid("args", "bots: a job's session can't open jobs");
					let inProject = 0;
					for await (const { row } of tx.rows(jobs, ofBot({ bot, closed: false })))
						if (takesPlace(row)) inProject++;
					if (inProject >= max)
						throw invalid(
							"args",
							`bots: this project may have ${max} open at a time and has ${inProject}: close one first (one that is reported stays open until it is accepted or dropped)`,
						);
					let own = 0;
					for await (const { row } of tx.rows(jobs, ofCoordinator({ coordinator, closed: false })))
						if (takesPlace(row)) own++;
					if (own >= COORDINATOR_JOBS)
						throw invalid(
							"args",
							`bots: a coordinator may have ${COORDINATOR_JOBS} open at a time: close one first`,
						);
					const at = epochNow();
					let today = 0;
					const last = query(Jobs)
						.where((row) => and(eq(row.coordinator, coordinator), gt(row.askedAt, (at - DAY_MS) as EpochMs)))
						.orderBy((row) => row.askedAt, "desc");
					for await (const _one of tx.rows(jobs, last)) today++;
					if (today >= COORDINATOR_JOBS_A_DAY)
						throw invalid("args", `bots: a coordinator may open ${COORDINATOR_JOBS_A_DAY} jobs in 24 hours`);
					return put(tx, {
						...job,
						...{ id: uuidv7(), mark: uuidv7(), state, session: null, request: null, report: null },
						...{ why: "none", detail: "", openedAt: null, closed: null, tries: 0, retries: 0, todo: "none" },
						...{ retrying: false, stoppedBy: null, stopAt: null, left: "", approvedBy: null },
						...{ rev: 0, tell: 0, askedAt: at, changedAt: at },
					});
				}, ctx),
			begin: ({ id, max, approvedBy = null }, ctx) =>
				self.tx(async (tx) => {
					const now = (await tx.get(jobs, { id }))?.row;
					if (now?.state !== "asked") return null;
					let opened = 0;
					for await (const { row } of tx.rows(jobs, ofBot({ bot: now.bot, closed: false })))
						if (row.state !== "asked" && takesPlace(row)) opened++;
					if (opened >= max) return "full";
					const row = await change(tx, id, ["asked"], { state: "opening" });
					return row && put(tx, { ...row, approvedBy });
				}, ctx),
			step: ({ id, from, to, tell }, ctx) => self.tx((tx) => change(tx, id, from, to, tell), ctx),
			rested: ({ id, at }, ctx) =>
				self.tx(async (tx) => {
					const now = (await tx.get(jobs, { id }))?.row;
					if (now?.stopAt !== at) return null;
					const isDropped = now.closed !== null;
					const to = { state: isDropped ? "closed" : "stopped", left: "" } as const;
					// Of a drop the coordinator hears only when it was told before that something went on.
					return change(tx, id, ["stopping"], to, !isDropped || now.left !== "");
				}, ctx),
			told: ({ id, tell }, ctx) =>
				self.tx((tx) => patch(tx, id, (row) => (row.tell === tell ? { ...row, tell: 0 } : row)), ctx),
			sent: ({ id }, ctx) => self.tx((tx) => patch(tx, id, (row) => ({ ...row, retrying: false })), ctx),
			archiving: ({ id, at }, ctx) =>
				self.tx(async (tx) => {
					keep(tx, id, at);
					return null;
				}, ctx),
			done: ({ id, archivedAt }, ctx) =>
				self.tx((tx) => {
					keep(tx, id, archivedAt);
					return patch(tx, id, (row) => ({ ...row, todo: "none" }));
				}, ctx),
			archivedAt: ({ id }, ctx) => self.tx(async (tx) => (await tx.get(archived, { id }))?.archivedAt ?? null, ctx),
			propose: (row, ctx) =>
				self.tx(async (tx) => {
					const { thing, proposal } = row;
					const before = (await tx.get(proposals, { thing }))?.row.times ?? [];
					const times = before.filter((at) => at > proposal.at - DAY_MS);
					if (times.length >= PROPOSALS_A_DAY)
						throw invalid(
							"args",
							`bots: a bot gets at most ${PROPOSALS_A_DAY} proposals in 24 hours: tell a person what you would change`,
						);
					putProposal(tx, { ...row, times: [...times, proposal.at] });
					return null;
				}, ctx),
			settle: ({ thing, to }, ctx) =>
				self.tx(async (tx) => {
					const now = (await tx.get(proposals, { thing }))?.row;
					if (now?.proposal.id === to.id && now.proposal.state === "open")
						putProposal(tx, { ...now, proposal: to });
					return null;
				}, ctx),
			gone: ({ what }, ctx) =>
				self.tx(async (tx) => {
					const ids: string[] = [];
					const found =
						"bot" in what
							? query(Jobs).where((row) => eq(row.bot, what.bot))
							: "coordinator" in what
								? query(Jobs).where((row) => eq(row.coordinator, what.coordinator))
								: query(Jobs).where((row) => eq(row.project, what.workspace));
					for await (const { id } of tx.rows(jobs, found)) ids.push(id);
					for (const id of ids) {
						tx.delete(jobs, { id });
						tx.delete(archived, { id });
					}
					if ("workspace" in what) return null;
					const thing = ("bot" in what ? what.bot : what.coordinator) as unknown as ThingId;
					if ((await tx.get(proposals, { thing })) !== undefined) tx.delete(proposals, { thing });
					return null;
				}, ctx),
		};
	});
}

/** Every row of a named query. */
export async function allOf<T>(
	page: (options: { after?: string }) => Promise<{ readonly items: readonly T[]; readonly next?: string }>,
): Promise<T[]> {
	const rows: T[] = [];
	for (let after: string | undefined; ; ) {
		const { items, next } = await page(after === undefined ? {} : { after });
		rows.push(...items);
		if (next === undefined) return rows;
		after = next;
	}
}

/** The sessions with a job that isn't closed. */
export async function sessionsAtWork(ctx: Ctx<PiRoamPrincipal>): Promise<Set<SessionId>> {
	const store = await ctx.get(JobStore, {});
	const rows = await allOf((options) => store.jobs.open.page({}, 100, ctx, options));
	return new Set(rows.flatMap(({ session }) => session ?? []));
}
