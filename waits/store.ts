// What coordinators wait for. One that was told or cancelled stays for two days, for the number a day counts it. Version 1
// ships with the version after 0.7.0. Server code of this plugin only: it checks no caller.
import {
	arr,
	bool,
	EpochMs,
	eq,
	type FacetHost,
	int,
	invalid,
	json,
	method,
	nul,
	obj,
	oneOf,
	type PiRoamPrincipal,
	queries,
	query,
	SessionId,
	type Static,
	str,
	type Tx,
	union,
	uuidv7,
	WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { CoordinatorId } from "../contract.ts";
import { botsPlugin } from "../plugin.ts";
import { OPEN_MAX, WAIT_FOR, WAITS_A_DAY } from "./contract.ts";

const DAY_MS = 24 * 3_600_000;

const ASKED = {
	coordinator: CoordinatorId,
	asker: SessionId,
	project: WorkspaceId,
	projectName: str(),
	what: oneOf(...WAIT_FOR),
	ref: str(),
	title: str(),
	/** Empty for a job. */
	url: str(),
	madeAt: EpochMs,
	until: EpochMs,
	/** Not checked before then. */
	due: EpochMs,
};
export const WaitRow = obj({
	id: str(),
	...ASKED,
	state: oneOf("open", "met", "passed", "gone", "cancelled"),
	/** How it ended, in GitHub's word or the job's. */
	how: str(),
	fails: int({ min: 0 }),
	/** Why the last check failed. */
	broken: str(),
	/** The message that tells of it, and to whom: stored before it is sent, and `told` after it. */
	wake: str(),
	session: union([SessionId, nul()]),
	wokenAt: union([EpochMs, nul()]),
	/** Nothing is left to tell: it was, or a person cancelled it. */
	told: bool(),
});
export type WaitRow = Static<typeof WaitRow>;

export const WaitStore = botsPlugin.local("wait-store", {
	version: 1,
	params: {},
	members: {
		waits: queries(WaitRow, {
			/** The last made first. */
			of: obj({ coordinator: CoordinatorId }),
			untold: obj({}),
		}),
		/** Refused beyond the caps. One that waits for the same already is answered instead. */
		add: method(obj(ASKED), WaitRow),
		/** What a check found of an open one that goes on waiting. */
		checked: method(obj({ id: str(), due: EpochMs, fails: int({ min: 0 }), broken: str() })),
		/** Ends an open one; one a person cancelled meanwhile stays cancelled. */
		end: method(obj({ id: str(), state: oneOf("met", "passed", "gone"), how: str() })),
		/** Takes those of `ids` that ended and are in no message yet into one: its id, or empty when there is none. */
		wake: method(obj({ ids: arr(str()), session: SessionId, at: EpochMs }), str()),
		told: method(obj({ wake: str() })),
		/** Whether it was still there to cancel: until its coordinator was told. */
		cancel: method(obj({ coordinator: CoordinatorId, id: str() }), bool()),
		/** Safe to repeat. */
		gone: method(obj({ coordinator: CoordinatorId })),
	},
});

const WaitTable = botsPlugin.table("waits", {
	version: 1,
	columns: {
		id: str(),
		coordinator: CoordinatorId,
		told: bool(),
		madeAt: EpochMs,
		row: json(WaitRow, { version: 1 }),
	},
	key: ["id"],
	indexes: { coordinator: ["coordinator", "madeAt"], told: ["told"] },
});
const of = ({ coordinator }: { coordinator: CoordinatorId }) =>
	query(WaitTable)
		.where((row) => eq(row.coordinator, coordinator))
		.orderBy((row) => row.madeAt, "desc");
const untold = (_args: Record<never, never>) => query(WaitTable).where((row) => eq(row.told, false));

export function serveWaitStore(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(WaitStore, (_params, self) => {
		const waits = self.table(WaitTable);
		const put = (tx: Tx, row: WaitRow) => {
			const { id, coordinator, told, madeAt } = row;
			tx.put(waits, { id, coordinator, told, madeAt, row });
			return row;
		};
		const rowsOf = async (tx: Tx, which: ReturnType<typeof untold>) => {
			const rows: WaitRow[] = [];
			for await (const { row } of tx.rows(waits, which)) rows.push(row);
			return rows;
		};
		const change = async (tx: Tx, id: string, act: (row: WaitRow) => WaitRow | undefined) => {
			const now = (await tx.get(waits, { id }))?.row;
			const next = now && act(now);
			if (next !== undefined) put(tx, next);
			return next !== undefined;
		};
		return {
			waits: self.queries(waits, { map: ({ row }) => row, reads: ["row"] }, { of, untold }),
			add: (asked, ctx) =>
				self.tx(async (tx) => {
					const { coordinator, project, what, ref, madeAt: now } = asked;
					const rows = await rowsOf(tx, of({ coordinator }));
					const open = rows.filter(({ state }) => state === "open");
					const same = open.find((one) => one.project === project && one.what === what && one.ref === ref);
					if (same !== undefined) return same;
					if (open.length >= OPEN_MAX)
						throw invalid("args", `bots: a coordinator may have ${OPEN_MAX} waits open at a time`);
					if (rows.filter(({ madeAt }) => madeAt > now - DAY_MS).length >= WAITS_A_DAY)
						throw invalid("args", `bots: a coordinator may make ${WAITS_A_DAY} waits in 24 hours`);
					const isOld = ({ told, madeAt, wokenAt }: WaitRow) =>
						told && Math.max(madeAt, wokenAt ?? 0) < now - 2 * DAY_MS;
					for (const { id } of rows.filter(isOld)) tx.delete(waits, { id });
					return put(tx, {
						...{ id: uuidv7(), ...asked, state: "open", how: "", fails: 0, broken: "" },
						...{ wake: "", session: null, wokenAt: null, told: false },
					});
				}, ctx),
			checked: ({ id, ...found }, ctx) =>
				self.tx(async (tx) => {
					await change(tx, id, (row) => (row.state === "open" ? { ...row, ...found } : undefined));
					return null;
				}, ctx),
			end: ({ id, ...to }, ctx) =>
				self.tx(async (tx) => {
					await change(tx, id, (row) => (row.state === "open" ? { ...row, ...to } : undefined));
					return null;
				}, ctx),
			wake: ({ ids, session, at }, ctx) =>
				self.tx(async (tx) => {
					const wake = uuidv7();
					let some = false;
					for (const id of ids)
						if (
							await change(tx, id, (row) =>
								row.state === "open" || row.told || row.wake !== ""
									? undefined
									: { ...row, wake, session, wokenAt: at },
							)
						)
							some = true;
					return some ? wake : "";
				}, ctx),
			told: ({ wake }, ctx) =>
				self.tx(async (tx) => {
					for (const row of await rowsOf(tx, untold({}))) if (row.wake === wake) put(tx, { ...row, told: true });
					return null;
				}, ctx),
			cancel: ({ coordinator, id }, ctx) =>
				self.tx(
					(tx) =>
						change(tx, id, (row) =>
							row.coordinator !== coordinator || row.told
								? undefined
								: { ...row, state: "cancelled", told: true },
						),
					ctx,
				),
			gone: ({ coordinator }, ctx) =>
				self.tx(async (tx) => {
					tx.deleteWhere(waits, (row) => eq(row.coordinator, coordinator));
					return null;
				}, ctx),
		};
	});
}
