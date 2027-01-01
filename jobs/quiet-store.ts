// For how long each job at work had nothing new. Apart from the jobs' own tables, which older versions read. Server code of
// this plugin only: it checks no caller.
import {
	bool,
	EpochMs,
	eq,
	type FacetHost,
	int,
	json,
	method,
	nul,
	obj,
	type PiRoamPrincipal,
	queries,
	query,
	SessionId,
	type Static,
	str,
	union,
} from "@earendil-works/pi-roam/v1";
import { Doing, JobId, RequestIdSchema } from "../contract.ts";
import { botsPlugin } from "../plugin.ts";

export const Quiet = obj({
	id: JobId,
	/** The job's: what people are asked there is taken back also once the job is gone with its bot. */
	session: SessionId,
	/** What its agents did at the last look: `Pulse`. */
	mark: str(),
	doing: Doing,
	/** How long that has been so, and from how long on people are told. Only time in which the server looked counts. */
	quietMs: int({ min: 0 }),
	tellMs: int({ min: 0 }),
	lookedAt: EpochMs,
	/** People are being told: the key of that request, stored before it is raised. */
	telling: union([str(), nul()]),
	request: union([RequestIdSchema, nul()]),
	/** Rises with each change. */
	rev: int({ min: 1 }),
});
export type Quiet = Static<typeof Quiet>;

export const QuietStore = botsPlugin.local("quiet-store", {
	version: 1,
	params: {},
	members: {
		quiet: queries(Quiet, { of: obj({ id: JobId }), all: obj({}) }),
		/** Stores `row` in place of the one it was made from, whose `rev` is one less; false: that is no longer there. */
		put: method(obj({ row: Quiet }), bool()),
		drop: method(obj({ id: JobId })),
	},
});

const Quiets = botsPlugin.table("jobs-quiet", {
	version: 1,
	columns: { id: str(), row: json(Quiet, { version: 1 }) },
	key: ["id"],
});

export function serveQuietStore(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(QuietStore, (_params, self) => {
		const quiets = self.table(Quiets);
		return {
			quiet: self.queries(
				quiets,
				{ map: ({ row }) => row, reads: ["row"] },
				{
					of: ({ id }: { id: string }) => query(Quiets).where((one) => eq(one.id, id)),
					all: (_args: Record<never, never>) => query(Quiets),
				},
			),
			put: ({ row }, ctx) =>
				self.tx(async (tx) => {
					const { id, rev } = row;
					if (((await tx.get(quiets, { id }))?.row.rev ?? 0) !== rev - 1) return false;
					tx.put(quiets, { id, row });
					return true;
				}, ctx),
			drop: ({ id }, ctx) =>
				self.tx(async (tx) => {
					tx.delete(quiets, { id });
					return null;
				}, ctx),
		};
	});
}
