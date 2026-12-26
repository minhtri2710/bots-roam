// The one "Stop all work" there is, if any. The pauses it sets are kept here and not with the bots, so lifting them can't
// touch one that a person set. Version 1 ships with the version after 0.6.0. Server code of this plugin only: it checks no
// caller.
import {
	arr,
	bool,
	type Ctx,
	EpochMs,
	epochNow,
	type FacetHost,
	json,
	method,
	nul,
	obj,
	opt,
	PersonId,
	type PiRoamPrincipal,
	queries,
	query,
	SessionId,
	type Static,
	str,
	ThingId,
	union,
} from "@earendil-works/pi-roam/v1";
import { JobId } from "../contract.ts";
import { botsPlugin } from "../plugin.ts";

const JOBS = {
	/** The jobs still to end; null: not looked up yet. */
	jobs: union([arr(JobId), nul()]),
	/** Who still worked at the last look, for jobs whose own row doesn't say it. */
	left: arr(obj({ job: JobId, left: str() })),
	/** What else still runs, by name (`endUses`); null: not looked up yet. */
	uses: union([arr(str()), nul()]),
	/** Jobs its person may not stop. */
	others: arr(JobId),
	/** Whose terminals and agents are looked at: those of its jobs, of the coordinators, and of closed jobs. */
	sessions: arr(SessionId),
	/** Those of `sessions` with a program in a terminal; null: a machine can't tell. */
	programs: union([arr(SessionId), nul()]),
	/** When `programs` was looked up; 0: not yet. */
	programsAt: EpochMs,
};
export const Stop = obj({
	at: EpochMs,
	by: PersonId,
	/** The bots and coordinators it pauses. */
	held: arr(ThingId),
	/** Go on was pressed: it pauses nothing any more, and goes once all it stops has ended. */
	lifted: bool(),
	...JOBS,
});
export type Stop = Static<typeof Stop>;

export const StopStore = botsPlugin.local("stop-store", {
	version: 1,
	params: {},
	members: {
		stops: queries(Stop, { now: obj({}) }),
		/** Pressed again, it holds what it held and stops anew. */
		begin: method(obj({ by: PersonId, held: arr(ThingId) })),
		/** Changes the one of `at`; gone or pressed anew, nothing. */
		look: method(
			obj({
				at: EpochMs,
				to: obj({
					jobs: opt(JOBS.jobs),
					left: opt(JOBS.left),
					uses: opt(JOBS.uses),
					others: opt(JOBS.others),
					sessions: opt(JOBS.sessions),
					programs: opt(JOBS.programs),
					programsAt: opt(JOBS.programsAt),
				}),
			}),
		),
		/** Its pauses go; what it stopped is still ended. */
		lift: method(obj({})),
	},
});

/** Whether nothing it stops is at work any more. */
export const hasEnded = ({ jobs, uses }: Stop): boolean => jobs?.length === 0 && uses?.length === 0;

const ONE = { id: "now" } as const;
const Stops = botsPlugin.table("stop-all", {
	version: 1,
	columns: { id: str(), row: json(Stop, { version: 1 }) },
	key: ["id"],
});

export function serveStopStore(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(StopStore, (_params, self) => {
		const stops = self.table(Stops);
		const change = (act: (now: Stop) => Stop, ctx: Parameters<typeof self.tx>[1]) =>
			self.tx(async (tx) => {
				const now = (await tx.get(stops, ONE))?.row;
				if (now === undefined) return null;
				const next = act(now);
				// Lifted, and nothing is left to end.
				if (next.lifted && hasEnded(next)) tx.delete(stops, ONE);
				else tx.put(stops, { ...ONE, row: next });
				return null;
			}, ctx);
		return {
			stops: self.queries(
				stops,
				{ map: ({ row }) => row, reads: ["row"] },
				{ now: (_args: Record<never, never>) => query(Stops) },
			),
			begin: ({ by, held }, ctx) =>
				self.tx(async (tx) => {
					const before = (await tx.get(stops, ONE))?.row.held ?? [];
					const row: Stop = {
						...{ at: epochNow(), by, held: [...new Set([...before, ...held])], lifted: false },
						...{
							jobs: null,
							left: [],
							uses: null,
							others: [],
							sessions: [],
							programs: [],
							programsAt: 0 as EpochMs,
						},
					};
					tx.put(stops, { ...ONE, row });
					return null;
				}, ctx),
			look: ({ at, to }, ctx) => change((now) => (now.at === at ? { ...now, ...to } : now), ctx),
			lift: (_args, ctx) => change((now) => ({ ...now, held: [], lifted: true }), ctx),
		};
	});
}

export const stopNow = async (ctx: Ctx<PiRoamPrincipal>): Promise<Stop | undefined> =>
	(await (await ctx.get(StopStore, {})).stops.now.page({}, 1, ctx)).items[0];
