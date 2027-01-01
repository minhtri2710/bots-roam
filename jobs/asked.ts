// Asks people for a job on the way of its session's worker: Pi lets nobody withdraw what a server itself raised. There the
// project's Editors are too, and those of the session alone: whose answer counts is for the caller to look up.
import {
	type Ctx,
	type Host,
	isChordError,
	type PersonId,
	type PiRoamPrincipal,
	type RequestId,
	type SessionId,
	SessionRequestWrites,
	uuidv7,
} from "@earendil-works/pi-roam/v1";
import { RequestOutcomeOf, raiseAsServer, Things } from "@earendil-works/pi-roam/v1/server";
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
	/** Left out: who may answer at the session. */
	readonly to?: readonly PersonId[];
};
/** The same `conversation` and `call` give the same request. */
export async function raiseAt(
	session: SessionId,
	{ type, input, why, conversation, call, to }: Raise,
	host: Server,
	ctx: Call,
): Promise<RequestId> {
	const ask = {
		type,
		input,
		why,
		origin: { conversation, toolCall: call },
		invocation: NO_TASK,
		...(to && { to: [...to] }),
	};
	return (await asWorker(session, host, (writes, own) => writes.raise(ask, own), ctx)).request;
}

/** An answer that came first stays. */
export async function withdrawAt(session: SessionId, request: RequestId, host: Server, ctx: Call): Promise<void> {
	await asWorker(session, host, (writes, own) => writes.withdraw({ request }, own), ctx);
}

export const outcomeOf = async (request: RequestId, ctx: Call) =>
	(await ctx.get(RequestOutcomeOf, { request })).outcome.value;

type Ask = Pick<Asked, "key" | "job" | "project" | "session" | "why"> &
	(Pick<Of<"leave">, "kind" | "round" | "input"> | Pick<Of<"question">, "kind" | "number" | "input">);
type Of<K extends Asked["kind"]> = Extract<Asked, { kind: K }>;
/** Whom to ask, each tried where Pi refuses the one before it. */
export type Audiences = readonly (readonly PersonId[])[];
/** Asks people, once for each `key`, wherever the server stopped. */
export async function askPeople(ask: Ask, audiences: Audiences, host: Server, ctx: Call): Promise<RequestId> {
	const store = await ctx.get(AskedStore, {});
	const at = { conversation: await mainOf(ask.session, ctx), call: uuidv7(), request: null };
	const row = await store.begin({ row: { ...ask, ...at } }, ctx);
	if (row.request !== null) return row.request;
	const request = await raiseTo(row, audiences, host, ctx);
	await store.raised({ key: row.key, call: row.call, request }, ctx);
	return request;
}

const typeOf = ({ kind }: Asked) => (kind === "leave" ? LeaveRequest : QuestionRequest);
const again = (row: Asked, host: Server, ctx: Call, to?: readonly PersonId[]) =>
	raiseAt(row.session, { ...row, type: typeOf(row).name, ...(to && { to }) }, host, ctx);

async function raiseTo(row: Asked, audiences: Audiences, host: Server, ctx: Call): Promise<RequestId> {
	for (const to of audiences) {
		try {
			return await again(row, host, ctx, to);
		} catch (error) {
			if (isChordError(error, "forbidden")) break;
			if (!isChordError(error, "invalid")) throw error;
		}
	}
	// People gave the session's agents less than Participant, or the project's Editors nothing in the session. They are
	// asked at the project, though nobody can take that back.
	const { project, session, why, key } = row;
	const ask = { workspace: project, input: row.input, why, by: { kind: "agent", session }, key } as const;
	const things = await ctx.get(Things, {});
	return (await raiseAsServer(things, typeOf(row) as typeof LeaveRequest, ask as never, ctx)).request;
}

/**
 * Closes what is still asked. `request`: null where nobody can tell it any more. `stays`: it can't be taken back.
 */
export async function takeBackAsked(
	row: Asked,
	host: Server,
	ctx: Call,
): Promise<{ readonly request: RequestId | null; readonly stays: boolean }> {
	let { request } = row;
	// A session that is gone asks nothing: Pi closed it.
	if ((await rowNow(row.session, ctx)) === undefined) return { request, stays: false };
	try {
		// Raised just before the server stopped: asked again it says which one that is.
		request ??= await again(row, host, ctx);
		await withdrawAt(row.session, request, host, ctx);
		return { request, stays: false };
	} catch (error) {
		if (!isChordError(error, "forbidden")) throw error;
		return { request, stays: true };
	}
}

/** Its answer is taken, or nobody can give one any more. */
export async function dropAsked({ key, call }: Asked, ctx: Call): Promise<void> {
	await (await ctx.get(AskedStore, {})).drop({ key, call }, ctx);
}
