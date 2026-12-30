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
import { BACK_UNSENT, isBackUnsent } from "./contract.ts";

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

/** A report a person sent back. `sent`: their note has reached the session. */
const Back = obj({
	id: JobId,
	reportedAt: EpochMs,
	report: JobReport,
	note: str(),
	person: PersonId,
	name: str(),
	at: EpochMs,
	sent: bool(),
});
export type Back = Static<typeof Back>;

const Gone = union([obj({ workspace: WorkspaceId }), obj({ bot: BotId }), obj({ coordinator: CoordinatorId })]);

export const JobStore = botsPlugin.local("job-store", {
	version: 7,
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
		proposals: queries(ProposalRow, { of: obj({ thing: ThingId }), open: obj({}), all: obj({}) }),
		/** The last one first. */
		backs: queries(Back, { of: obj({ id: JobId }) }),
		/**
		 * From `reported`, as it was at `reportedAt`, to `running`; `sent` too when the same was sent before. `changed`: it is no
		 * longer that report. `stopped`: all work was stopped since `stops` was read. `full`: the project has `max` others open. `day`: the coordinator has had its jobs of the day.
		 */
		sendBack: method(
			obj({
				...{ id: JobId, reportedAt: EpochMs, note: str(), person: PersonId, name: str(), max: int() },
				stops: opt(int()),
			}),
			oneOf("sent", "changed", "stopped", "full", "day"),
		),
		/** How often all work was stopped. */
		stops: method(obj({}), int()),
		/** All work is being stopped: said before its jobs are looked up. */
		stopped: method(obj({})),
		/** The note of the one of `reportedAt` is sent. */
		backSent: method(obj({ id: JobId, reportedAt: EpochMs })),
		/** That note never reached the session, and won't: the job ended first. Its row says so from now on. */
		backUnsent: method(obj({ id: JobId, reportedAt: EpochMs })),
		/** Refused beyond the caps, and for a session that works on a job itself. `max`: the project's. */
		ask: method(obj({ job: obj(ASKED), state: oneOf("asked", "opening"), max: int() }), JobRow),
		/** From `asked` to `opening`: null when it isn't asked any more, `full` when the project has `max` opened ones. */
		begin: method(obj({ id: JobId, max: int(), approvedBy: opt(PersonId) }), union([JobRow, nul(), oneOf("full")])),
		/**
		 * Changes a job in one of the states `from`; null when it is in none of them. `tell`: the coordinator is told. `back`:
		 * the `reportedAt` of the last report sent back that the caller knew of (null: none); null too when there is another.
		 */
		step: method(
			obj({ id: JobId, from: arr(State), to: Step, tell: opt(bool()), back: opt(TimeOrNull) }),
			union([JobRow, nul()]),
		),
		/**
		 * From `stopping` to stopped, or closed when it was dropped, with its session still to be archived; null where it was
		 * stopped anew since `at`.
		 */
		rested: method(obj({ id: JobId, at: TimeOrNull }), union([JobRow, nul()])),
		/** When a dropped job whose session is still to be archived had stopped before that, or was dropped; null: it isn't one. */
		endedAt: method(obj({ id: JobId }), TimeOrNull),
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
/** Apart from the row as well: the jobs dropped here whose session is still to be archived. */
const Dropped = botsPlugin.table("jobs-dropped", {
	version: 1,
	columns: { id: str(), endedAt: EpochMs },
	key: ["id"],
});
/** Apart from the row too: the older versions keep it unread. */
const Backs = botsPlugin.table("jobs-back", {
	version: 1,
	columns: {
		id: str(),
		reportedAt: EpochMs,
		coordinator: CoordinatorId,
		at: EpochMs,
		row: json(Back, { version: 1 }),
	},
	key: ["id", "reportedAt"],
	indexes: { coordinator: ["coordinator", "at"] },
});
/** How often all work was stopped: a table of the stop's own store can't be read where a note is stored. */
const Stops = botsPlugin.table("jobs-stops", { version: 1, columns: { id: str(), times: int() }, key: ["id"] });
const ALL = { id: "all" } as const;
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
const backsOf = ({ id }: { id: string }) =>
	query(Backs)
		.where((row) => eq(row.id, id))
		.orderBy((row) => row.reportedAt, "desc");
const ofSession = ({ session }: { session: SessionId }) => query(Jobs).where((row) => eq(row.session, session));

/** Whether a note it was sent back with is still sent. */
export const isGoing = ({ state }: Pick<JobRow, "state">): boolean => state === "running" || state === "waiting";

/** One that failed before it was opened takes no place: only a person or its coordinator still has to see it. */
const takesPlace = ({ state, session, closed }: JobRow) =>
	closed === null && state !== "closed" && !(state === "failed" && session === null);

export function serveJobStore(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(JobStore, (_params, self) => {
		const jobs = self.table(Jobs);
		const proposals = self.table(Proposals);
		const archived = self.table(Archived);
		const droppedJobs = self.table(Dropped);
		const backs = self.table(Backs);
		const stops = self.table(Stops);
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
			// A report sent back is known by its time: the next one's is later, also within a millisecond or on a clock set back.
			const last = (to.state ?? now.state) === "reported" ? await lastOf(tx, id) : null;
			const changedAt = Math.max(epochNow(), (last ?? 0) + 1) as EpochMs;
			if (to.state === "stopping" && to.closed && now.closed === null) {
				const hadEnded = !isGoing(now) && now.state !== "asked";
				const endedAt = (hadEnded ? (now.stopAt ?? now.changedAt) : to.stopAt) ?? changedAt;
				tx.put(droppedJobs, { id, endedAt });
			}
			return put(tx, { ...now, ...to, rev, tell: news, changedAt });
		};
		const patch = async (tx: Tx, id: string, act: (row: JobRow) => JobRow) => {
			const now = (await tx.get(jobs, { id }))?.row;
			if (now !== undefined) put(tx, act(now));
			return null;
		};
		const keep = (tx: Tx, id: string, archivedAt: EpochMs | null) =>
			archivedAt === null ? tx.delete(archived, { id }) : tx.put(archived, { id, archivedAt });
		const lastOf = async (tx: Tx, id: string): Promise<EpochMs | null> => {
			for await (const { reportedAt } of tx.rows(backs, backsOf({ id }))) return reportedAt;
			return null;
		};
		/** How many jobs the coordinator had in the last 24 hours, one sent back counted anew. */
		const ofDay = async (tx: Tx, coordinator: CoordinatorId) => {
			const since = (epochNow() - DAY_MS) as EpochMs;
			let today = 0;
			const asked = query(Jobs)
				.where((row) => and(eq(row.coordinator, coordinator), gt(row.askedAt, since)))
				.orderBy((row) => row.askedAt, "desc");
			for await (const _one of tx.rows(jobs, asked)) today++;
			const again = query(Backs)
				.where((row) => and(eq(row.coordinator, coordinator), gt(row.at, since)))
				.orderBy((row) => row.at, "desc");
			for await (const _one of tx.rows(backs, again)) today++;
			return today;
		};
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
					all: (_args: Record<never, never>) => query(Proposals),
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
					if ((await ofDay(tx, coordinator)) >= COORDINATOR_JOBS_A_DAY)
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
			backs: self.queries(backs, { map: ({ row }) => row, reads: ["row"] }, { of: backsOf }),
			stops: (_args, ctx) => self.tx(async (tx) => (await tx.get(stops, ALL))?.times ?? 0, ctx),
			stopped: (_args, ctx) =>
				self.tx(async (tx) => {
					tx.put(stops, { ...ALL, times: ((await tx.get(stops, ALL))?.times ?? 0) + 1 });
					return null;
				}, ctx),
			sendBack: ({ max, stops: known, ...back }, ctx) =>
				self.tx(async (tx) => {
					const { id, reportedAt, note, person } = back;
					const before = (await tx.get(backs, { id, reportedAt }))?.row;
					if (before !== undefined) return before.note === note && before.person === person ? "sent" : "changed";
					const now = (await tx.get(jobs, { id }))?.row;
					if (now?.state !== "reported" || now.changedAt !== reportedAt || now.report === null) return "changed";
					if (known !== undefined && known !== ((await tx.get(stops, ALL))?.times ?? 0)) return "stopped";
					const { bot, coordinator, report } = now;
					let others = 0;
					for await (const { row } of tx.rows(jobs, ofBot({ bot, closed: false })))
						if (row.id !== id && row.state !== "asked" && takesPlace(row)) others++;
					if (others >= max) return "full";
					if ((await ofDay(tx, coordinator)) >= COORDINATOR_JOBS_A_DAY) return "day";
					const at = epochNow();
					tx.put(backs, { id, reportedAt, coordinator, at, row: { ...back, report, at, sent: false } });
					await change(tx, id, ["reported"], {
						...{ state: "running", report: null, why: "none", detail: "", retries: 0, retrying: false },
						...{ stoppedBy: null, stopAt: null, left: "" },
					});
					return "sent";
				}, ctx),
			backSent: ({ id, reportedAt }, ctx) =>
				self.tx(async (tx) => {
					const now = await tx.get(backs, { id, reportedAt });
					if (now !== undefined) tx.put(backs, { ...now, row: { ...now.row, sent: true } });
					return null;
				}, ctx),
			backUnsent: ({ id, reportedAt }, ctx) =>
				self.tx(async (tx) => {
					// Sent back anew, it is about that note.
					if ((await lastOf(tx, id)) !== reportedAt || (await tx.get(backs, { id, reportedAt }))?.row.sent)
						return null;
					return patch(tx, id, (row) =>
						isGoing(row) || isBackUnsent(row)
							? row
							: { ...row, detail: [row.detail, BACK_UNSENT].filter(Boolean).join("\n") },
					);
				}, ctx),
			step: ({ id, from, to, tell, back }, ctx) =>
				self.tx(async (tx) => {
					if (back !== undefined && (await lastOf(tx, id)) !== back) return null;
					return change(tx, id, from, to, tell);
				}, ctx),
			rested: ({ id, at }, ctx) =>
				self.tx(async (tx) => {
					const now = (await tx.get(jobs, { id }))?.row;
					if (now?.stopAt !== at) return null;
					const isDropped = now.closed !== null;
					// One that an older version dropped stays as that one left it.
					const todo = isDropped && (await tx.get(droppedJobs, { id })) !== undefined ? "archive" : "none";
					const to = { state: isDropped ? "closed" : "stopped", left: "", todo } as const;
					// Of a drop the coordinator hears only when it was told before that something went on.
					return change(tx, id, ["stopping"], to, !isDropped || now.left !== "");
				}, ctx),
			endedAt: ({ id }, ctx) => self.tx(async (tx) => (await tx.get(droppedJobs, { id }))?.endedAt ?? null, ctx),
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
					tx.delete(droppedJobs, { id });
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
						tx.delete(droppedJobs, { id });
						for await (const { reportedAt } of tx.rows(backs, backsOf({ id })))
							tx.delete(backs, { id, reportedAt });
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
