// Which updates each request could allow, and which of them were used. What a person saw and answered isn't here: Pi has
// that. Apart from the other tables, so that an older version opens its own as they are. It checks no caller.
import {
	and,
	arr,
	bool,
	EpochMs,
	eq,
	type FacetHost,
	json,
	lt,
	method,
	nul,
	obj,
	oneOf,
	type PiRoamPrincipal,
	PluginSourceKey,
	queries,
	query,
	type RequestId,
	SessionId,
	type Static,
	str,
	type Tx,
	union,
} from "@earendil-works/pi-roam/v1";
import { CoordinatorId, RequestIdSchema } from "../contract.ts";
import { botsPlugin } from "../plugin.ts";
import { Ran } from "./contract.ts";

/** Long past any answer that still counts. */
const KEPT_MS = 30 * 24 * 3_600_000;

const WHICH = { request: RequestIdSchema, source: PluginSourceKey };
const CALL = { ...WHICH, call: str() };
/**
 * `state`: `open`: no call has it; `kept`: for `call` alone; `used`: for good, from before the update starts.
 * `ended`: how that went; null until then.
 */
export const Leave = obj({
	...CALL,
	session: SessionId,
	coordinator: CoordinatorId,
	askedAt: EpochMs,
	state: oneOf("open", "kept", "used"),
	ended: union([Ran, nul()]),
});
export type Leave = Static<typeof Leave>;

export const UpdateStore = botsPlugin.local("update-store", {
	version: 1,
	params: {},
	members: {
		/** The last asked first. */
		leaves: queries(Leave, { of: obj({ session: SessionId, source: PluginSourceKey }), one: obj(WHICH) }),
		/** One that is there stays as it is. */
		put: method(
			obj({
				...{ request: RequestIdSchema, sources: arr(PluginSourceKey) },
				...{ session: SessionId, coordinator: CoordinatorId, askedAt: EpochMs },
			}),
		),
		/** Keeps it for `call`. False: another call has it, or it is used. */
		keep: method(obj(CALL), bool()),
		/** False: it wasn't kept for `call`, or is used. */
		use: method(obj({ ...CALL, session: SessionId }), bool()),
		end: method(obj({ ...WHICH, ended: Ran })),
	},
});

const Leaves = botsPlugin.table("update-leaves", {
	version: 1,
	columns: {
		request: str<RequestId>(),
		source: str<PluginSourceKey>(),
		session: SessionId,
		askedAt: EpochMs,
		row: json(Leave, { version: 1 }),
	},
	key: ["request", "source"],
	indexes: { session: ["session", "source"] },
});

export function serveUpdateStore(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(UpdateStore, (_params, self) => {
		const leaves = self.table(Leaves);
		const write = (tx: Tx, row: Leave) => {
			const { request, source, session, askedAt } = row;
			tx.put(leaves, { request, source, session, askedAt, row });
		};
		return {
			leaves: self.queries(
				leaves,
				{ map: ({ row }) => row, reads: ["row"] },
				{
					of: ({ session, source }: Pick<Leave, "session" | "source">) =>
						query(Leaves)
							.where((row) => and(eq(row.session, session), eq(row.source, source)))
							.orderBy((row) => row.askedAt, "desc"),
					one: ({ request, source }: Pick<Leave, "request" | "source">) =>
						query(Leaves).where((row) => and(eq(row.request, request), eq(row.source, source))),
				},
			),
			put: ({ sources, ...asked }, ctx) =>
				self.tx(async (tx) => {
					const old: Pick<Leave, "request" | "source">[] = [];
					const before = (asked.askedAt - KEPT_MS) as EpochMs;
					for await (const { request, source } of tx.rows(
						leaves,
						query(Leaves).where((row) => lt(row.askedAt, before)),
					))
						old.push({ request, source });
					for (const one of old) tx.delete(leaves, one);
					for (const source of sources)
						if ((await tx.get(leaves, { request: asked.request, source })) === undefined)
							write(tx, { ...asked, source, call: "", state: "open", ended: null });
					return null;
				}, ctx),
			keep: ({ request, source, call }, ctx) =>
				self.tx(async (tx) => {
					const row = (await tx.get(leaves, { request, source }))?.row;
					if (row === undefined || row.state === "used") return false;
					if (row.state === "kept") return row.call === call;
					write(tx, { ...row, call, state: "kept" });
					return true;
				}, ctx),
			use: ({ request, source, call, session }, ctx) =>
				self.tx(async (tx) => {
					const row = (await tx.get(leaves, { request, source }))?.row;
					if (row?.state !== "kept" || row.call !== call || row.session !== session) return false;
					write(tx, { ...row, state: "used" });
					return true;
				}, ctx),
			end: ({ request, source, ended }, ctx) =>
				self.tx(async (tx) => {
					const row = (await tx.get(leaves, { request, source }))?.row;
					if (row !== undefined) write(tx, { ...row, ended });
					return null;
				}, ctx),
		};
	});
}
