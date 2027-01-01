// Asks people for a job on the way of its session's worker: Pi lets nobody withdraw what a server itself raised. There the
// project's Editors are too, and those of the session alone: whose answer counts is for the caller to look up.
import {
	type Ctx,
	type Host,
	type PiRoamPrincipal,
	type RequestId,
	type SessionId,
	SessionRequestWrites,
	uuidv7,
} from "@earendil-works/pi-roam/v1";
import { RequestOutcomeOf } from "@earendil-works/pi-roam/v1/server";
import { LeaveRequest, QuestionRequest } from "../contract.ts";
import { rowNow } from "../dream/places.ts";
import { type Asked, AskedStore } from "./asked-store.ts";

type Call = Ctx<PiRoamPrincipal>;
type Server = Pick<Host<PiRoamPrincipal>, "root">;
type Writes = Awaited<ReturnType<typeof writesOf>>;
const writesOf = (session: SessionId, own: Call) => own.get(SessionRequestWrites, { session });
/** As the session's worker, which alone may. */
const asWorker = <A>(session: SessionId, host: Server, act: (writes: Writes, own: Call) => Promise<A>, ctx: Call) =>
	host.root(async (own) => act(await writesOf(session, own), own), ctx, { principal: { kind: "worker", session } });
/**
 * The raise needs a task to wake with the answer. This is none: Pi takes no number this large for a task's. To go once
 * `Things` can withdraw.
 */
const NO_TASK = "9007199254740993";

/** The conversation at which a session's people are asked. */
export async function mainOf(session: SessionId, ctx: Call): Promise<string> {
	const main = (await rowNow(session, ctx))?.summary?.main;
	if (main === undefined) throw new Error(`session ${session} of a job has no main agent`);
	return main;
}

type Raise = {
	/** One with `workerRaise`. */
	readonly type: string;
	readonly input: Parameters<Writes["raise"]>[0]["input"];
	readonly why: string;
	readonly conversation: string;
	readonly call: string;
};
/** The same `conversation` and `call` give the same request. */
export async function raiseAt(
	session: SessionId,
	{ type, input, why, conversation, call }: Raise,
	host: Server,
	ctx: Call,
): Promise<RequestId> {
	const ask = { type, input, why, origin: { conversation, toolCall: call }, invocation: NO_TASK };
	return (await asWorker(session, host, (writes, own) => writes.raise(ask, own), ctx)).request;
}

/** An answer that came first stays. */
export async function withdrawAt(session: SessionId, request: RequestId, host: Server, ctx: Call): Promise<void> {
	await asWorker(session, host, (writes, own) => writes.withdraw({ request }, own), ctx);
}

export const outcomeOf = async (request: RequestId, ctx: Call) =>
	(await ctx.get(RequestOutcomeOf, { request })).outcome.value;

type Ask = Pick<Asked, "key" | "job" | "session" | "why"> &
	(Pick<Of<"leave">, "kind" | "round" | "input"> | Pick<Of<"question">, "kind" | "number" | "input">);
type Of<K extends Asked["kind"]> = Extract<Asked, { kind: K }>;
/** Asks people, once for each `key`, wherever the server stopped. */
export async function askPeople(ask: Ask, host: Server, ctx: Call): Promise<RequestId> {
	const store = await ctx.get(AskedStore, {});
	const at = { conversation: await mainOf(ask.session, ctx), call: uuidv7(), request: null };
	return raised(await store.begin({ row: { ...ask, ...at } }, ctx), host, ctx);
}

/** The request of what is kept as asked; raised now where the server stopped before it knew of one. */
async function raised(row: Asked, host: Server, ctx: Call): Promise<RequestId> {
	if (row.request !== null) return row.request;
	const { key, call } = row;
	const of = row.kind === "leave" ? LeaveRequest : QuestionRequest;
	const request = await raiseAt(row.session, { ...row, type: of.name }, host, ctx);
	await (await ctx.get(AskedStore, {})).raised({ key, call, request }, ctx);
	return request;
}

/** Closes what is still asked; its request, or null where its session went before it was known. */
export async function takeBackAsked(row: Asked, host: Server, ctx: Call): Promise<RequestId | null> {
	// A session that is gone asks nothing: Pi closed it.
	if ((await rowNow(row.session, ctx)) === undefined) return row.request;
	const request = await raised(row, host, ctx);
	await withdrawAt(row.session, request, host, ctx);
	return request;
}

/** Its answer is taken, or nobody can give one any more. */
export async function dropAsked({ key, call }: Asked, ctx: Call): Promise<void> {
	await (await ctx.get(AskedStore, {})).drop({ key, call }, ctx);
}
