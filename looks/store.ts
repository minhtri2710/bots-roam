// What each coordinator last saw of each project, what it still has to tell of it, its wakes, and the matters it asked
// about. Version 1 ships with 0.3.0: until then these tables may still change in place. Server code of this plugin only:
// it checks no caller.
import {
	and,
	arr,
	bool,
	EpochMs,
	eq,
	type FacetHost,
	int,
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
	WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { CoordinatorId, RequestIdSchema } from "../contract.ts";
import { botsPlugin } from "../plugin.ts";
import { Change, Part, PartSeen, partAfter } from "./seen.ts";

const DAY_MS = 24 * 3_600_000;

const LOOK = {
	/** When it was last looked at, well or not; null before the first look. */
	last: union([EpochMs, nul()]),
	/** Why that look failed. */
	broken: str(),
	fails: int({ min: 0 }),
	/** Not looked at again before then: it failed. */
	due: EpochMs,
};
const LookRow = obj({ ...LOOK, name: str(), parts: arr(Part) });
const NOTHING: Static<typeof LookRow> = { last: null, broken: "", fails: 0, due: 0 as EpochMs, name: "", parts: [] };

const WHOSE = { coordinator: CoordinatorId };
const WHERE = { ...WHOSE, project: WorkspaceId };
/** What a page and a wake read of a project: not every single thing seen. */
export const LookNow = obj({ ...WHERE, ...LOOK, name: str(), muted: bool(), held: arr(Change) });
export type LookNow = Static<typeof LookNow>;

export const Round = obj({
	/** When its projects were last looked at; 0: never. */
	at: EpochMs,
	/** When they are next; null while it doesn't look. */
	next: union([EpochMs, nul()]),
	/** When its person was last told of everything that changed, not only of what is worth a wake. */
	summary: EpochMs,
});
export type Round = Static<typeof Round>;
export const NO_ROUND: Round = { at: 0 as EpochMs, next: null, summary: 0 as EpochMs };

/** One message that wakes a coordinator. Stored before it is sent, and `told`, without the changes, after it. */
export const Wake = obj({
	...WHOSE,
	rev: int(),
	at: EpochMs,
	session: SessionId,
	told: bool(),
	news: arr(obj({ project: WorkspaceId, name: str(), changes: arr(Change) })),
});
export type Wake = Static<typeof Wake>;

export const Matter = obj({
	...WHOSE,
	matter: str(),
	/** How often it was asked. */
	times: int({ min: 0 }),
	/** What it was about then: the time of the change seen, or the step of the job; 0: nothing this server follows. */
	about: int({ min: 0 }),
	state: oneOf("open", "answered", "dismissed"),
	asker: SessionId,
	askedAt: EpochMs,
	what: str(),
	request: RequestIdSchema,
});
export type Matter = Static<typeof Matter>;

export const LookStore = botsPlugin.local("look-store", {
	version: 2,
	params: {},
	members: {
		looks: queries(LookNow, { of: obj(WHOSE) }),
		rounds: queries(Round, { of: obj(WHOSE) }),
		/** The last first. */
		wakes: queries(Wake, { of: obj(WHOSE) }),
		/** The last asked first. */
		matters: queries(Matter, { of: obj(WHOSE), one: obj({ ...WHOSE, matter: str() }), open: obj({}) }),
		round: method(obj({ ...WHOSE, round: Round })),
		/** Forgets what was seen of any other project. A mute stays, for the project may come back. */
		keep: method(obj({ ...WHOSE, projects: arr(WorkspaceId) })),
		/** What a look saw, and why it failed, or empty: then the sources that didn't answer stay as they were. */
		saw: method(
			obj({ ...WHERE, name: str(), at: EpochMs, seen: arr(PartSeen), broken: str(), everyMs: int({ min: 1 }) }),
		),
		mute: method(obj({ ...WHERE, muted: bool(), name: str() })),
		/** Takes what is held of these projects into a wake: all of it, or what is worth one. Null when there is nothing. */
		wake: method(
			obj({ ...WHOSE, at: EpochMs, session: SessionId, projects: arr(WorkspaceId), all: bool() }),
			union([Wake, nul()]),
		),
		told: method(obj({ ...WHOSE, rev: int() })),
		/** A brief told these changes: they aren't held for a summary any more. */
		briefed: method(obj({ ...WHOSE, changes: arr(obj({ project: WorkspaceId, item: str(), text: str() })) })),
		/** When what a matter is about last changed: 0 when no look saw it. */
		changedAt: method(obj({ ...WHOSE, matter: str() }), int()),
		asked: method(Matter),
		gone: method(obj(WHOSE)),
	},
});

const Looks = botsPlugin.table("looks", {
	version: 1,
	columns: { ...WHERE, muted: bool(), row: json(LookRow, { version: 1 }) },
	key: ["coordinator", "project"],
});
const Rounds = botsPlugin.table("look-rounds", {
	version: 1,
	columns: { ...WHOSE, round: json(Round, { version: 1 }) },
	key: ["coordinator"],
});
const Wakes = botsPlugin.table("wakes", {
	version: 1,
	columns: { ...WHOSE, rev: int(), row: json(Wake, { version: 1 }) },
	key: ["coordinator", "rev"],
});
const Matters = botsPlugin.table("matters", {
	version: 1,
	columns: { ...WHOSE, matter: str(), open: bool(), askedAt: EpochMs, row: json(Matter, { version: 1 }) },
	key: ["coordinator", "matter"],
	indexes: { open: ["open"], asked: ["coordinator", "askedAt"] },
});

type Whose = { coordinator: CoordinatorId };
const looksOf = ({ coordinator }: Whose) => query(Looks).where((row) => eq(row.coordinator, coordinator));
const wakesOf = ({ coordinator }: Whose) =>
	query(Wakes)
		.where((row) => eq(row.coordinator, coordinator))
		.orderBy((row) => row.rev, "desc");
const mattersOf = ({ coordinator }: Whose) =>
	query(Matters)
		.where((row) => eq(row.coordinator, coordinator))
		.orderBy((row) => row.askedAt, "desc");

export function serveLookStore(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(LookStore, (_params, self) => {
		const looks = self.table(Looks);
		const rounds = self.table(Rounds);
		const wakes = self.table(Wakes);
		const matters = self.table(Matters);
		const rowsOf = async (tx: Tx, whose: Whose) => {
			const rows: { project: WorkspaceId; muted: boolean; row: Static<typeof LookRow> }[] = [];
			for await (const { project, muted, row } of tx.rows(looks, looksOf(whose))) rows.push({ project, muted, row });
			return rows;
		};
		return {
			looks: self.queries(
				looks,
				{
					map: ({ coordinator, project, muted, row: { parts, ...row } }) => ({
						...{ coordinator, project, muted },
						...row,
						held: parts.flatMap(({ held }) => held),
					}),
					reads: ["coordinator", "project", "muted", "row"],
				},
				{ of: looksOf },
			),
			rounds: self.queries(
				rounds,
				{ map: ({ round }) => round, reads: ["round"] },
				{ of: ({ coordinator }: Whose) => query(Rounds).where((row) => eq(row.coordinator, coordinator)) },
			),
			wakes: self.queries(wakes, { map: ({ row }) => row, reads: ["row"] }, { of: wakesOf }),
			matters: self.queries(
				matters,
				{ map: ({ row }) => row, reads: ["row"] },
				{
					of: mattersOf,
					one: ({ coordinator, matter }: Whose & { matter: string }) =>
						query(Matters).where((row) => and(eq(row.coordinator, coordinator), eq(row.matter, matter))),
					open: (_args: Record<never, never>) => query(Matters).where((row) => eq(row.open, true)),
				},
			),
			round: (row, ctx) =>
				self.tx(async (tx) => {
					tx.put(rounds, row);
					return null;
				}, ctx),
			keep: ({ coordinator, projects }, ctx) =>
				self.tx(async (tx) => {
					for (const { project, muted, row } of await rowsOf(tx, { coordinator })) {
						if (projects.includes(project)) continue;
						if (!muted) tx.delete(looks, { coordinator, project });
						else if (row.last !== null) tx.put(looks, { coordinator, project, muted, row: NOTHING });
					}
					return null;
				}, ctx),
			saw: ({ coordinator, project, name, at, seen, broken, everyMs }, ctx) =>
				self.tx(async (tx) => {
					const { muted = false, row = NOTHING } = (await tx.get(looks, { coordinator, project })) ?? {};
					const fails = broken === "" ? 0 : row.fails + 1;
					const wait = Math.min(everyMs * 2 ** Math.min(fails, 10), Math.max(everyMs, DAY_MS));
					const now = seen.map((one) =>
						partAfter(
							row.parts.find(({ part }) => part === one.part),
							one,
							at,
							muted,
						),
					);
					// What didn't answer stays as it was, to be compared once it does.
					const rest = broken === "" ? [] : row.parts.filter(({ part }) => !now.some((one) => one.part === part));
					const due = (fails === 0 ? 0 : at + wait) as EpochMs;
					const next = { last: at, broken, fails, due, name, parts: [...now, ...rest] };
					tx.put(looks, { coordinator, project, muted, row: next });
					return null;
				}, ctx),
			mute: ({ coordinator, project, muted, name }, ctx) =>
				self.tx(async (tx) => {
					const row = (await tx.get(looks, { coordinator, project }))?.row ?? { ...NOTHING, name };
					tx.put(looks, { coordinator, project, muted, row });
					return null;
				}, ctx),
			wake: ({ coordinator, at, session, projects, all }, ctx) =>
				self.tx(async (tx) => {
					const news: Wake["news"] = [];
					for (const { project, muted, row } of await rowsOf(tx, { coordinator })) {
						if (muted || !projects.includes(project)) continue;
						const isTaken = ({ worth }: Change) => all || worth;
						const changes = row.parts.flatMap(({ held }) => held.filter(isTaken));
						if (changes.length === 0) continue;
						news.push({ project, name: row.name, changes });
						const parts = row.parts.map((part) => ({ ...part, held: part.held.filter((one) => !isTaken(one)) }));
						tx.put(looks, { coordinator, project, muted, row: { ...row, parts } });
					}
					if (news.length === 0) return null;
					const old: number[] = [];
					let rev = 1;
					for await (const { rev: last, row } of tx.rows(wakes, wakesOf({ coordinator }))) {
						rev = Math.max(rev, last + 1);
						if (row.told && row.at <= at - 2 * DAY_MS) old.push(last);
					}
					for (const one of old) tx.delete(wakes, { coordinator, rev: one });
					const row = { coordinator, rev, at, session, told: false, news };
					tx.put(wakes, { coordinator, rev, row });
					return row;
				}, ctx),
			briefed: ({ coordinator, changes }, ctx) =>
				self.tx(async (tx) => {
					for (const { project, muted, row } of await rowsOf(tx, { coordinator })) {
						const its = changes.filter((one) => one.project === project);
						if (its.length === 0) continue;
						const isTold = ({ item, text }: Change) => its.some((one) => one.item === item && one.text === text);
						const parts = row.parts.map((part) => ({ ...part, held: part.held.filter((one) => !isTold(one)) }));
						tx.put(looks, { coordinator, project, muted, row: { ...row, parts } });
					}
					return null;
				}, ctx),
			told: ({ coordinator, rev }, ctx) =>
				self.tx(async (tx) => {
					const row = (await tx.get(wakes, { coordinator, rev }))?.row;
					if (row !== undefined) tx.put(wakes, { coordinator, rev, row: { ...row, told: true, news: [] } });
					return null;
				}, ctx),
			changedAt: ({ coordinator, matter }, ctx) =>
				self.tx(async (tx) => {
					let last = 0;
					for (const { row } of await rowsOf(tx, { coordinator }))
						for (const { items } of row.parts)
							for (const { url, at } of items) if (url === matter) last = Math.max(last, at);
					return last;
				}, ctx),
			asked: (row, ctx) =>
				self.tx(async (tx) => {
					const { coordinator, matter, askedAt } = row;
					tx.put(matters, { coordinator, matter, askedAt, open: row.state === "open", row });
					return null;
				}, ctx),
			gone: ({ coordinator }, ctx) =>
				self.tx(async (tx) => {
					for (const { project } of await rowsOf(tx, { coordinator })) tx.delete(looks, { coordinator, project });
					if ((await tx.get(rounds, { coordinator })) !== undefined) tx.delete(rounds, { coordinator });
					const revs: number[] = [];
					for await (const { rev } of tx.rows(wakes, wakesOf({ coordinator }))) revs.push(rev);
					for (const rev of revs) tx.delete(wakes, { coordinator, rev });
					const names: string[] = [];
					for await (const { matter } of tx.rows(matters, mattersOf({ coordinator }))) names.push(matter);
					for (const matter of names) tx.delete(matters, { coordinator, matter });
					return null;
				}, ctx),
		};
	});
}
