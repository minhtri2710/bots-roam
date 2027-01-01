// Dream Mode's rows, one per bot: the run under way, the last runs, and how far each session was read. A run is stored
// before it starts and its answer before it reaches the memory, so a restart takes it up where it was. Beside them, when
// a session was archived and restored. Server code of this plugin only: it checks no caller.
import {
	arr,
	bool,
	EpochMs,
	epochNow,
	eq,
	type FacetHost,
	int,
	invalid,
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
	ThingId,
	type Tx,
	union,
	uuidv7,
} from "@earendil-works/pi-roam/v1";
import { By, DREAMS_KEPT, DreamRun, MemoryEditV1, PERSONAL } from "../contract.ts";
import { botsPlugin } from "../plugin.ts";

/** Bookmarks kept per bot, the last read first. */
const READ_KEPT = 1_000;

/** Up to which entry a session was read, and its last activity then. */
export const Bookmark = obj({ session: SessionId, entry: int({ min: 0 }), at: EpochMs });
export type Bookmark = Static<typeof Bookmark>;
const Answered = obj({ edit: MemoryEditV1, tokens: int({ min: 0 }), read: arr(Bookmark) });
export const OpenRun = obj({
	id: str(),
	startedAt: EpochMs,
	by: By,
	sessions: arr(SessionId),
	/** How often it was begun: more than once after a restart or a failure. */
	tries: int({ min: 0 }),
	answer: union([Answered, nul()]),
});
export type OpenRun = Static<typeof OpenRun>;
export const DreamRow = obj({
	thing: ThingId,
	open: union([OpenRun, nul()]),
	runs: arr(DreamRun),
	read: arr(Bookmark),
});
export type DreamRow = Static<typeof DreamRow>;
const OwnSession = obj({ mark: str(), session: union([SessionId, nul()]) });

const RUN = { thing: ThingId, id: str() };
export const DreamStore = botsPlugin.local("dream-store", {
	version: 2,
	params: {},
	members: {
		rows: queries(DreamRow, { of: obj({ thing: ThingId }), open: obj({}) }),
		/** Refused while a run is open. */
		start: method(obj({ thing: ThingId, by: By })),
		/** The run once more; null when it is no longer open. */
		begin: method(obj(RUN), union([OpenRun, nul()])),
		reading: method(obj({ ...RUN, sessions: arr(SessionId) })),
		answered: method(obj({ ...RUN, answer: Answered })),
		/** Closes the run, once. One of the schedule's that found nothing new leaves no trace but its bookmarks. */
		finish: method(
			obj({ ...RUN, sessions: arr(SessionId), tokens: int({ min: 0 }), error: str(), read: arr(Bookmark) }),
		),
		gone: method(obj({ thing: ThingId })),
		/** The last activity a session had when this plugin archived it: 0 for never. */
		archivedAt: method(obj({ session: SessionId }), EpochMs),
		archiving: method(obj({ session: SessionId, touchedAt: EpochMs })),
		/** When a session was last restored: 0 for never. */
		restoredAt: method(obj({ session: SessionId }), EpochMs),
		restored: method(obj({ session: SessionId, at: EpochMs })),
		/** The Dream session (`session.ts`): null before the first. */
		dreamSession: method(obj({}), union([SessionId, nul()])),
		/** The same, with the mark a new one carries in its name until it is kept. */
		markSession: method(obj({}), OwnSession),
		keepSession: method(obj({ session: SessionId })),
	},
});

const Dreams = botsPlugin.table("dreams", {
	version: 1,
	columns: { thing: ThingId, busy: bool(), row: json(DreamRow, { version: 1 }) },
	key: ["thing"],
	indexes: { busy: ["busy"] },
});
const Archived = botsPlugin.table("archived", {
	version: 1,
	columns: { session: SessionId, touchedAt: EpochMs },
	key: ["session"],
});
const Restored = botsPlugin.table("restored", {
	version: 1,
	columns: { session: SessionId, at: EpochMs },
	key: ["session"],
});
/** One row at most. */
const Own = botsPlugin.table("dream-session", {
	version: 1,
	columns: { key: str(), row: json(OwnSession, { version: 1 }) },
	key: ["key"],
});
const OWN = { key: "dream" };

/** The last `DREAMS_KEPT` runs, and as many that read nothing for a person's sake: those push no others out. */
function lastRuns(runs: readonly DreamRun[]): DreamRun[] {
	const left = { real: DREAMS_KEPT, personal: DREAMS_KEPT };
	return runs.filter(({ error }) => left[error === PERSONAL ? "personal" : "real"]-- > 0);
}

export function serveDreamStore(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(DreamStore, (_params, self) => {
		const dreams = self.table(Dreams);
		const archived = self.table(Archived);
		const restored = self.table(Restored);
		const own = self.table(Own);
		const put = (tx: Tx, row: DreamRow) => tx.put(dreams, { thing: row.thing, busy: row.open !== null, row });
		/** Changes run `id` while it is open. */
		const change = async (
			tx: Tx,
			{ thing, id }: { thing: ThingId; id: string },
			next: (open: OpenRun, row: DreamRow) => DreamRow,
		) => {
			const row = (await tx.get(dreams, { thing }))?.row;
			if (row?.open?.id !== id) return null;
			const changed = next(row.open, row);
			put(tx, changed);
			return changed.open;
		};
		return {
			rows: self.queries(
				dreams,
				{ map: ({ row }) => row, reads: ["row"] },
				{
					of: ({ thing }: { thing: ThingId }) => query(Dreams).where((row) => eq(row.thing, thing)),
					open: (_args: Record<never, never>) => query(Dreams).where((row) => eq(row.busy, true)),
				},
			),
			start: ({ thing, by }, ctx) =>
				self.tx(async (tx) => {
					const row = (await tx.get(dreams, { thing }))?.row ?? { thing, open: null, runs: [], read: [] };
					if (row.open !== null) throw invalid("args", "bots: a dream is under way already");
					const open = { id: uuidv7(), startedAt: epochNow(), by, sessions: [], tries: 0, answer: null };
					put(tx, { ...row, open });
					return null;
				}, ctx),
			begin: (run, ctx) =>
				self.tx(
					(tx) => change(tx, run, (open, row) => ({ ...row, open: { ...open, tries: open.tries + 1 } })),
					ctx,
				),
			reading: ({ sessions, ...run }, ctx) =>
				self.tx(async (tx) => {
					await change(tx, run, (open, row) => ({ ...row, open: { ...open, sessions } }));
					return null;
				}, ctx),
			answered: ({ answer, ...run }, ctx) =>
				self.tx(async (tx) => {
					await change(tx, run, (open, row) => ({ ...row, open: { ...open, answer } }));
					return null;
				}, ctx),
			finish: ({ sessions, tokens, error, read, ...run }, ctx) =>
				self.tx(async (tx) => {
					await change(tx, run, ({ id, by }, row) => {
						const made = { id, at: epochNow(), by, sessions, tokens, error };
						const quiet = by.kind === "plugin" && sessions.length === 0 && error === "";
						const again = new Set(read.map(({ session }) => session));
						return {
							...row,
							open: null,
							runs: quiet ? row.runs : lastRuns([made, ...row.runs]),
							read: [...read, ...row.read.filter(({ session }) => !again.has(session))].slice(0, READ_KEPT),
						};
					});
					return null;
				}, ctx),
			gone: ({ thing }, ctx) =>
				self.tx(async (tx) => {
					if ((await tx.get(dreams, { thing })) !== undefined) tx.delete(dreams, { thing });
					return null;
				}, ctx),
			archivedAt: ({ session }, ctx) =>
				self.tx(async (tx) => (await tx.get(archived, { session }))?.touchedAt ?? (0 as EpochMs), ctx),
			archiving: (row, ctx) =>
				self.tx(async (tx) => {
					tx.put(archived, row);
					return null;
				}, ctx),
			restoredAt: ({ session }, ctx) =>
				self.tx(async (tx) => (await tx.get(restored, { session }))?.at ?? (0 as EpochMs), ctx),
			restored: (row, ctx) =>
				self.tx(async (tx) => {
					tx.put(restored, row);
					return null;
				}, ctx),
			dreamSession: (_args, ctx) => self.tx(async (tx) => (await tx.get(own, OWN))?.row.session ?? null, ctx),
			markSession: (_args, ctx) =>
				self.tx(async (tx) => {
					const kept = await tx.get(own, OWN);
					if (kept !== undefined) return kept.row;
					const row = { mark: uuidv7(), session: null };
					tx.put(own, { ...OWN, row });
					return row;
				}, ctx),
			keepSession: ({ session }, ctx) =>
				self.tx(async (tx) => {
					tx.put(own, { ...OWN, row: { ...(await tx.get(own, OWN))!.row, session } });
					return null;
				}, ctx),
		};
	});
}
