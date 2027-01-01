// What people are asked for jobs at work, from before it is raised until it is closed or its answer is taken, so that none
// stays in an Inbox once the job no longer asks. Apart from the jobs' own tables, which older versions read, and kept
// also once the job is gone with its bot. Server code of this plugin only: it checks no caller.
import {
	eq,
	type FacetHost,
	int,
	json,
	lit,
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
	WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { JobId, LeaveRequest, QuestionRequest, RequestIdSchema } from "../contract.ts";
import { botsPlugin } from "../plugin.ts";

const ASKED = {
	/** What it asks: `leaveKey`, `questionKey`. */
	key: str(),
	job: JobId,
	project: WorkspaceId,
	session: SessionId,
	/** With `call` what makes it the same request to Pi when it is raised again after a crash. */
	conversation: str(),
	call: str(),
	why: str(),
	request: union([RequestIdSchema, nul()]),
};
export const Asked = union([
	obj({ ...ASKED, kind: lit("leave"), round: int({ min: 1 }), input: LeaveRequest.input }),
	obj({ ...ASKED, kind: lit("question"), number: int({ min: 1 }), input: QuestionRequest.input }),
]);
export type Asked = Static<typeof Asked>;
export const leaveKey = (job: string, round: number) => `${job}:leave:${round}`;
export const questionKey = (job: string, number: number) => `${job}:question:${number}`;

export const AskedStore = botsPlugin.local("asked-store", {
	version: 1,
	params: {},
	members: {
		asked: queries(Asked, { all: obj({}), ofJob: obj({ job: JobId }) }),
		/** Keeps `row` unless that is asked already; what is kept. */
		begin: method(obj({ row: Asked }), Asked),
		raised: method(obj({ key: str(), call: str(), request: RequestIdSchema })),
		drop: method(obj({ key: str(), call: str() })),
	},
});

const Askeds = botsPlugin.table("jobs-asked", {
	version: 1,
	columns: { key: str(), job: str(), row: json(Asked, { version: 1 }) },
	key: ["key"],
	indexes: { job: ["job"] },
});

export function serveAskedStore(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(AskedStore, (_params, self) => {
		const askeds = self.table(Askeds);
		return {
			asked: self.queries(
				askeds,
				{ map: ({ row }) => row, reads: ["row"] },
				{
					all: (_args: Record<never, never>) => query(Askeds),
					ofJob: ({ job }: { job: string }) => query(Askeds).where((one) => eq(one.job, job)),
				},
			),
			begin: ({ row }, ctx) =>
				self.tx(async (tx) => {
					const { key, job } = row;
					const before = (await tx.get(askeds, { key }))?.row;
					if (before !== undefined) return before;
					tx.put(askeds, { key, job, row });
					return row;
				}, ctx),
			raised: ({ key, call, request }, ctx) =>
				self.tx(async (tx) => {
					const now = await tx.get(askeds, { key });
					if (now?.row.call === call) tx.put(askeds, { ...now, row: { ...now.row, request } });
					return null;
				}, ctx),
			drop: ({ key, call }, ctx) =>
				self.tx(async (tx) => {
					if ((await tx.get(askeds, { key }))?.row.call === call) tx.delete(askeds, { key });
					return null;
				}, ctx),
		};
	});
}
