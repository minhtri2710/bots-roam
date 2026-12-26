// Each coordinator's brief: whether, when and for whom, and how far it is. Server code of this plugin only: it checks no
// caller.
import {
	arr,
	bool,
	type Ctx,
	callerKeyOf,
	EpochMs,
	eq,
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
	union,
	WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { OwnerAccess } from "@earendil-works/pi-roam/v1/server";
import { CoordinatorId } from "../contract.ts";
import { botsPlugin } from "../plugin.ts";
import { Language, Minute } from "./contract.ts";

/** Changes of the looks that a brief told. */
export const Told = arr(obj({ project: WorkspaceId, item: str(), text: str() }));

const FIELDS = {
	/** The owner who turned it on, whom it is for. */
	person: PersonId,
	on: bool(),
	minute: Minute,
	zone: str(),
	language: Language,
	/** The last day that is done, in `zone`, given or with nothing to say. */
	day: str(),
	/** What finished after this is still to be told. */
	since: EpochMs,
	/** When the last one was given. */
	last: union([EpochMs, nul()]),
	broken: str(),
	/** One that is being given: stored before it is sent, so that a server that stops then finds out whether it was. */
	pending: union([obj({ day: str(), until: EpochMs, session: SessionId, told: Told }), nul()]),
};
const Kept = obj(FIELDS);
export const Stored = obj({ coordinator: CoordinatorId, ...FIELDS });
export type Stored = Static<typeof Stored>;
const Step = obj({
	on: opt(FIELDS.on),
	minute: opt(FIELDS.minute),
	zone: opt(FIELDS.zone),
	language: opt(FIELDS.language),
	person: opt(FIELDS.person),
	day: opt(FIELDS.day),
	since: opt(FIELDS.since),
	last: opt(FIELDS.last),
	broken: opt(FIELDS.broken),
	pending: opt(FIELDS.pending),
});

const Table = botsPlugin.table("briefs", {
	version: 1,
	columns: { coordinator: CoordinatorId, row: json(Kept, { version: 1 }) },
	key: ["coordinator"],
});

export const BriefStore = botsPlugin.local("brief-store", {
	version: 1,
	params: {},
	members: {
		rows: queries(Stored, { all: obj({}), of: obj({ coordinator: CoordinatorId }) }),
		put: method(Stored),
		/** Changes these fields of one that is there. */
		step: method(obj({ coordinator: CoordinatorId, to: Step })),
		gone: method(obj({ coordinator: CoordinatorId })),
		personsGone: method(obj({ persons: arr(PersonId) })),
	},
});

export function serveBriefStore(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(BriefStore, (_params, self) => {
		const table = self.table(Table);
		return {
			rows: self.queries(
				table,
				{ map: ({ coordinator, row }) => ({ coordinator, ...row }), reads: ["coordinator", "row"] },
				{
					all: (_args: Record<never, never>) => query(Table),
					of: ({ coordinator }: { coordinator: CoordinatorId }) =>
						query(Table).where((row) => eq(row.coordinator, coordinator)),
				},
			),
			put: ({ coordinator, ...row }, ctx) =>
				self.tx(async (tx) => {
					tx.put(table, { coordinator, row });
					return null;
				}, ctx),
			step: ({ coordinator, to }, ctx) =>
				self.tx(async (tx) => {
					const row = (await tx.get(table, { coordinator }))?.row;
					if (row !== undefined) tx.put(table, { coordinator, row: { ...row, ...to } });
					return null;
				}, ctx),
			gone: ({ coordinator }, ctx) =>
				self.tx(async (tx) => {
					if ((await tx.get(table, { coordinator })) !== undefined) tx.delete(table, { coordinator });
					return null;
				}, ctx),
			personsGone: ({ persons }, ctx) =>
				self.tx(async (tx) => {
					const theirs: CoordinatorId[] = [];
					for await (const { coordinator, row } of tx.rows(table, query(Table)))
						if (persons.includes(row.person)) theirs.push(coordinator);
					for (const coordinator of theirs) tx.delete(table, { coordinator });
					return null;
				}, ctx),
		};
	});
}

type Call = Ctx<PiRoamPrincipal>;

export const isOwner = async (person: PersonId, ctx: Call): Promise<boolean> =>
	(await ctx.get(OwnerAccess, { callerKey: callerKeyOf({ kind: "person", person }) })).owner.value;

export const storedOf = async (coordinator: CoordinatorId, ctx: Call): Promise<Stored | undefined> =>
	(await (await ctx.get(BriefStore, {})).rows.of.page({ coordinator }, 1, ctx)).items[0];

/**
 * When the looks' daily summary, whose place a brief takes, counts from: never while the brief is on, also while
 * something keeps it from coming; turned off, from the last one given.
 */
export async function summaryFrom(coordinator: CoordinatorId, ctx: Call): Promise<number> {
	const row = await storedOf(coordinator, ctx);
	if (row?.on === true && (await isOwner(row.person, ctx))) return Number.POSITIVE_INFINITY;
	return row?.last ?? 0;
}
