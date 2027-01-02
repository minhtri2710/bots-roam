// What a coordinator asks its person in the Inbox: one open request for each matter, and none on a matter they dismissed
// until it changes. The answer comes back to the session that asked, as a message with an id of its own.
import {
	type EpochMs,
	epochNow,
	invalid,
	type RequestId,
	type SessionId,
	type Static,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { RequestOutcomeOf, raiseAsServer, Things } from "@earendil-works/pi-roam/v1/server";
import type { CoordinatorId } from "../contract.ts";
import type { Call } from "../dream/places.ts";
import { holds, sendAs } from "../jobs/follow.ts";
import { allOf, JobStore } from "../jobs/store.ts";
import { UpdateRequest, type Updates } from "../updates/contract.ts";
import { UpdateStore } from "../updates/store.ts";
import { type Asked, PersonRequest } from "./contract.ts";
import { LookStore, type Matter } from "./store.ts";
import { AUTHOR, answerText } from "./text.ts";

const DAY_MS = 24 * 3_600_000;
/** How many matters one coordinator asks about within 24 hours. */
export const ASKS_A_DAY = 20;

/** `updates`: of plugins, which one of the choices allows; looked up by the server, not as an agent said it. */
type Ask = { matter: string; what: string; why: string; choices?: string[]; updates?: Updates };

/** Where a matter stands now: the time of the change a look saw, or a job's last step. */
async function aboutNow(coordinator: CoordinatorId, matter: string, ctx: Call): Promise<number> {
	const job = (await (await ctx.get(JobStore, {})).jobs.one.page({ id: matter }, 1, ctx)).items[0];
	if (job?.coordinator === coordinator) return job.rev;
	return (await ctx.get(LookStore, {})).changedAt({ coordinator, matter }, ctx);
}

/** Takes an open matter on: the state it is in now. An answer is sent first, and stored as answered after. */
async function settled(row: Matter, ctx: Call): Promise<Matter["state"]> {
	const outcome = (await ctx.get(RequestOutcomeOf, { request: row.request })).outcome.value;
	if (outcome.kind === "open") return "open";
	if (outcome.kind === "resolved" && (await holds(row, ctx))) {
		const text = answerText(row, outcome.result as { choice?: string; text?: string });
		const message = { text, author: AUTHOR, requestId: `ask:${row.request}`, whenBusy: "followUp" } as const;
		await sendAs(row.asker, message, ctx);
	}
	const state = outcome.kind === "declined" ? "dismissed" : "answered";
	await (await ctx.get(LookStore, {})).asked({ ...row, state }, ctx);
	return state;
}

/** Sends the answers that came; the requests that still wait for one. */
export async function followMatters(ctx: Call): Promise<RequestId[]> {
	const store = await ctx.get(LookStore, {});
	const rows = await allOf((options) => store.matters.open.page({}, 100, ctx, options));
	const waiting: RequestId[] = [];
	for (const row of rows) if ((await settled(row, ctx)) === "open") waiting.push(row.request);
	return waiting;
}

const turns = new Map<CoordinatorId, Promise<void>>();
/** One after the other for each coordinator: of many at once, each would find room below the limit. */
function inTurn<A>(coordinator: CoordinatorId, act: () => Promise<A>, ctx: Call): Promise<A> {
	const mine = (turns.get(coordinator) ?? Promise.resolve()).then(() => {
		// Whoever asked may be gone by now.
		ctx.abortSignal?.throwIfAborted();
		return act();
	});
	const done = () => {
		if (turns.get(coordinator) === last) turns.delete(coordinator);
	};
	const last = mine.then(done, done);
	turns.set(coordinator, last);
	return mine;
}

export async function askPerson(
	{ coordinator, name, asker }: { coordinator: CoordinatorId; name: string; asker: SessionId },
	{ matter: said, what, why, choices, updates }: Ask,
	ctx: Call,
): Promise<Static<typeof Asked>> {
	const store = await ctx.get(LookStore, {});
	const matter = said.trim();
	if (matter === "") throw invalid("args", "bots: say which matter it is");
	return inTurn(
		coordinator,
		async () => {
			const about = await aboutNow(coordinator, matter, ctx);
			const before = (await store.matters.one.page({ coordinator, matter }, 1, ctx)).items[0];
			if (before !== undefined) {
				const state = before.state === "open" ? await settled(before, ctx) : before.state;
				if (state === "open") return { state };
				// Not by the words: those an agent finds anew each time.
				if (state === "dismissed" && about <= before.about) return { state };
			}
			const last = (await store.matters.of.page({ coordinator }, ASKS_A_DAY, ctx)).items;
			if (last.length === ASKS_A_DAY && last.at(-1)!.askedAt > epochNow() - DAY_MS)
				throw invalid("args", `bots: a coordinator asks about ${ASKS_A_DAY} matters at most in 24 hours`);
			const times = (before?.times ?? 0) + 1;
			const things = await ctx.get(Things, {});
			const input = { coordinator: name, matter, what, why, ...(choices && { choices }) };
			const asked = {
				// Whoever can answer in the session that asks.
				workspace: asker as unknown as WorkspaceId,
				why: why.slice(0, 500),
				by: { kind: "agent", session: asker },
				// Asked again after a crash, it is the same request.
				key: `${coordinator}:${times}:${matter}`,
			} as const;
			const { request } = await (updates === undefined
				? raiseAsServer(things, PersonRequest, { ...asked, input }, ctx)
				: raiseAsServer(things, UpdateRequest, { ...asked, input: { ...input, ...updates } }, ctx));
			const askedAt = epochNow() as EpochMs;
			if (updates !== undefined) {
				const sources = updates.updates.map(({ source }) => source);
				await (await ctx.get(UpdateStore, {})).put({ request, sources, session: asker, coordinator, askedAt }, ctx);
			}
			await store.asked({ coordinator, matter, times, about, state: "open", asker, askedAt, what, request }, ctx);
			return { state: "asked" };
		},
		ctx,
	);
}
