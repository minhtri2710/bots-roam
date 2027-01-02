// Keeps an answer for 3 seconds and then gives it to Pi in the name of who gave it, with what they may do by then. It is
// written down before the page hears that it is kept, so neither a page that closes nor a server that stops loses it.
// Sent again after a crash it changes nothing: Pi takes one answer to a question.
import {
	bool,
	type Context,
	type Ctx,
	contribute,
	EpochMs,
	epochNow,
	type FacetHost,
	type Host,
	isChordError,
	json,
	method,
	nul,
	obj,
	PersonId,
	type PiRoamPrincipal,
	queries,
	query,
	Request,
	reportError,
	type Static,
	sleep,
	str,
	union,
	withCancel,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { callerOfPrincipal, ServerRuntime } from "@earendil-works/pi-roam/v1/server";
import { QuestionRequest, RequestIdSchema } from "../contract.ts";
import { botsPlugin } from "../plugin.ts";
import { peopleOnly } from "../src/people.ts";
import { EVERY } from "../src/store.ts";
import { refused } from "../src/stored.ts";
import { UpdateRequest } from "../updates/contract.ts";
import { PersonRequest } from "./contract.ts";
import { Answer, HeldAnswers } from "./held-contract.ts";

type Call = Ctx<PiRoamPrincipal>;
type Server = Pick<Host<PiRoamPrincipal>, "root">;

const HOLD_MS = 3_000;
const AGAIN_MS = 1_000;
const IDLE_MS = 60_000;
/** Those whose form offers to take an answer back. */
const QUESTIONS: readonly string[] = [PersonRequest.name, UpdateRequest.name, QuestionRequest.name];

const WHOSE = { request: RequestIdSchema, person: PersonId };
const Row = obj({ ...WHOSE, answer: Answer, due: EpochMs, sending: bool() });
type Row = Static<typeof Row>;

export const HeldStore = botsPlugin.local("held-answers-store", {
	version: 1,
	params: {},
	members: {
		rows: queries(Row, { all: obj({}) }),
		/** Keeps it unless that person's answer to that request is kept already. */
		put: method(obj({ row: Row })),
		/** Whether it was there and not being sent. */
		takeBack: method(obj(WHOSE), bool()),
		hurry: method(obj(WHOSE)),
		/** The one to send now, which can't be taken back from here on. Null: none is due, as it was taken back. */
		claim: method(obj(WHOSE), union([Answer, nul()])),
		drop: method(obj(WHOSE)),
	},
});

const Rows = botsPlugin.table("held-answers", {
	version: 1,
	columns: { request: str(), person: str(), row: json(Row, { version: 1 }) },
	key: ["request", "person"],
});

function serveHeldStore(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(HeldStore, (_params, self) => {
		const rows = self.table(Rows);
		return {
			rows: self.queries(
				rows,
				{ map: ({ row }) => row, reads: ["row"] },
				{ all: (_args: Record<never, never>) => query(Rows) },
			),
			put: ({ row }, ctx) =>
				self.tx(async (tx) => {
					const { request, person } = row;
					if ((await tx.get(rows, { request, person })) === undefined) tx.put(rows, { request, person, row });
					return null;
				}, ctx),
			takeBack: (key, ctx) =>
				self.tx(async (tx) => {
					const now = await tx.get(rows, key);
					if (now === undefined || now.row.sending) return false;
					tx.delete(rows, key);
					return true;
				}, ctx),
			hurry: (key, ctx) =>
				self.tx(async (tx) => {
					const now = await tx.get(rows, key);
					if (now !== undefined) tx.put(rows, { ...now, row: { ...now.row, due: epochNow() } });
					return null;
				}, ctx),
			claim: (key, ctx) =>
				self.tx(async (tx) => {
					const now = await tx.get(rows, key);
					if (now === undefined || now.row.due > epochNow()) return null;
					tx.put(rows, { ...now, row: { ...now.row, sending: true } });
					return now.row.answer;
				}, ctx),
			drop: (key, ctx) =>
				self.tx(async (tx) => {
					tx.delete(rows, key);
					return null;
				}, ctx),
		};
	});
}

let bell = Promise.withResolvers<void>();
const ring = () => {
	bell.resolve();
	bell = Promise.withResolvers();
};

const as = (person: PersonId) => ({ principal: { kind: "person", person, name: "" } }) as const;

/** Settled or closed meanwhile, or not theirs to answer. */
const isNotTheirs = (error: unknown) =>
	(["invalid", "forbidden", "gone"] as const).some((code) => isChordError(error, code));

/** Whether `person` may answer it now, and it is a question of Bots. */
const mayHold = (request: Row["request"], person: PersonId, server: Server, ctx: Call): Promise<boolean> =>
	server.root(
		async (own) => {
			try {
				const held = withTicks(await own.get(Request, { request }), "view");
				if (held === undefined) return false;
				const { type, canAnswer } = await held.read({}, own);
				return canAnswer && QUESTIONS.includes(type);
			} catch (error) {
				if (isNotTheirs(error)) return false;
				throw error;
			}
		},
		ctx,
		as(person),
	);

async function send({ request, person }: Row, server: Server, ctx: Call): Promise<void> {
	const store = await ctx.get(HeldStore, {});
	const answer = await store.claim({ request, person }, ctx);
	if (answer === null) return;
	try {
		await server.root(
			async (own) => {
				const held = withTicks(await own.get(Request, { request }), "respond");
				await held?.answer({ answer }, own);
			},
			ctx,
			as(person),
		);
	} catch (error) {
		// The form says so by itself.
		if (!isNotTheirs(error)) throw error;
	}
	await store.drop({ request, person }, ctx);
}

/** Sends what is due; how long until the next one is. */
async function sendDue(server: Server, ctx: Call): Promise<number> {
	const { rows } = await ctx.get(HeldStore, {});
	const { items } = await rows.all.page({}, EVERY, ctx);
	const waits = await Promise.all(
		items.map(async (row) => {
			const left = row.due - epochNow();
			if (left > 0) return left;
			try {
				await send(row, server, ctx);
				return IDLE_MS;
			} catch (error) {
				ctx.abortSignal?.throwIfAborted();
				reportError(`bots: sending the answer to request ${row.request}`, error, ctx);
				return AGAIN_MS;
			}
		}),
	);
	return Math.min(IDLE_MS, ...waits);
}

export function serveHeldAnswers(host: FacetHost<PiRoamPrincipal>): void {
	serveHeldStore(host);
	host.serve(
		HeldAnswers,
		(_params, principal, _admitted, self) => {
			const caller = callerOfPrincipal(principal);
			if (caller.kind !== "person") throw refused(new Error("people only"));
			const { person } = caller;
			const runtime = self.registry(ServerRuntime);
			const store = self.get(HeldStore, {});
			const all = self.liveQuery(store.rows.all, {}, { first: EVERY });
			const inServer = <A>(act: (root: Call) => Promise<A>, ctx: Call) => runtime.value.host.root(act, ctx);
			return {
				held: self.derive([all], ([{ rows }]) =>
					rows
						.filter((row) => row.person === person)
						.map(({ request, answer: { choice }, sending }) => ({
							...{ request, sending },
							...(choice !== undefined && { choice }),
						})),
				),
				hold: async ({ request, answer }, ctx) => {
					if (!(await mayHold(request, person, runtime.value.host, ctx))) return false;
					const row = { request, person, answer, due: (epochNow() + HOLD_MS) as EpochMs, sending: false };
					await inServer((root) => store.put({ row }, root), ctx);
					ring();
					return true;
				},
				takeBack: ({ request }, ctx) => inServer((root) => store.takeBack({ request, person }, root), ctx),
				sendNow: async ({ request }, ctx) => {
					await inServer((root) => store.hurry({ request, person }, root), ctx);
					ring();
					return null;
				},
			};
		},
		peopleOnly,
	);
	contribute(host, botsPlugin.id("held-answers-loop"), (part) => {
		const runtime = part.registry(ServerRuntime);
		part.onLive(async (live: Context) => {
			try {
				while (live.abortSignal?.aborted !== true) {
					const rung = bell.promise;
					const server = runtime.value.host;
					const next = await server
						.root((ctx) => sendDue(server, ctx), live)
						.catch((error: unknown) => {
							live.abortSignal?.throwIfAborted();
							reportError("bots: sending answers", error, live);
							return AGAIN_MS;
						});
					const { context, cancel } = withCancel(live);
					await Promise.race([rung, sleep(next, context)]);
					cancel();
				}
			} catch (error) {
				if (live.abortSignal?.aborted !== true) throw error;
			}
		});
	});
}
