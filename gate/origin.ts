// Whether a person's message in a run is his own start, or his answer to something an agent made: a decision card of Inbox,
// a plan of Orchestrator, a project of Teamwork. Those send it in his name. It counts as his start only where what he
// answered came from a run that people alone started; where that can't be known surely, it doesn't. Of a project it never can:
// another session's agent may have rewritten it, and nothing here sees that.
import { type Context, type KindName, ThingsList, until } from "@earendil-works/pi-roam/v1";
import {
	type ConversationId,
	chord,
	defineDoc,
	type EntryId,
	GenerationTask,
	hook,
	LiveDoc,
	type SubmissionId,
} from "@earendil-works/pi-roam/v1/worker";
import type { OpenHarness } from "@earendil-works/pi-roam/v1/worker/harness";
import { botsPlugin } from "../plugin.ts";

const ASK = "beowulf__inbox__tools__ask";
const WRITE = "beowulf__orchestrator__plan__write";
const PLAN = "beowulf.orchestrator.plan" as KindName;
const PROJECT = "beowulf.teamwork.project" as KindName;
const CARDS_MAX = 200;

/** What runs that people alone started made: cards by their request, and when the plan was written. */
const TheirsDoc = defineDoc<{ cards: string[]; plan: number | null }>({
	kind: botsPlugin.id("theirs"),
	version: 1,
	scope: "session",
	initial: () => ({ cards: [], plan: null }),
	checkpointWhen: () => true,
});

/** The inputs of the run that began at "first", those of a failed one it continues too: Pi's own list drops them. */
const RunDoc = defineDoc<{ first: number; inputs: number[] }>({
	kind: botsPlugin.id("run-inputs"),
	version: 1,
	scope: "conversation",
	history: "latest",
	fork: "initial",
	initial: () => ({ first: 0, inputs: [] }),
	checkpointWhen: () => true,
});

type Open = () => OpenHarness | undefined;
type Made = { readonly name: string; readonly arguments: unknown };

export const isMade = ({ name }: Made): boolean => name === ASK || name === WRITE;

/** Before a plan is written over: it is theirs again only once `keep` says so, after the write. */
export async function forget(open: Open, call: Made, context: Context): Promise<void> {
	if (call.name !== WRITE) return;
	await open()?.durable.commit(async (tx) => {
		const theirs = await tx.doc(TheirsDoc);
		if (theirs.plan !== null) theirs.plan = null;
	}, context);
}

/** After a run that people alone started made it. */
export async function keep(open: Open, call: Made, made: unknown, context: Context): Promise<void> {
	const { request } = (made ?? {}) as { request?: unknown };
	await open()?.durable.commit(async (tx) => {
		const theirs = await tx.doc(TheirsDoc);
		if (call.name === ASK && typeof request === "string" && !theirs.cards.includes(request)) {
			theirs.cards.push(request);
			if (theirs.cards.length > CARDS_MAX) theirs.cards.splice(0, theirs.cards.length - CARDS_MAX);
		}
		if (call.name === WRITE) theirs.plan = Date.now();
	}, context);
}

export const runInputs = (open: Open) =>
	hook(GenerationTask, {
		beforeRequest: async (_request, api, context) => {
			const run = (await api.snapshot(LiveDoc, api.conversationId, context))?.run;
			const { first, inputs } = run ?? {};
			if (first === undefined || inputs === undefined) return undefined;
			await open()?.durable.commit(async (tx) => {
				const kept = await tx.doc(RunDoc, api.conversationId);
				if (kept.first !== first) Object.assign(kept, { first, inputs: [...inputs] });
				else for (const id of inputs) if (!kept.inputs.includes(id)) kept.inputs.push(id);
			}, context);
			return undefined;
		},
	});

/** When a UUID of version 7 was made. */
const madeAt = (id: string): number | undefined =>
	/^[\da-f]{8}-[\da-f]{4}-7[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/i.test(id)
		? Number.parseInt(id.slice(0, 8) + id.slice(9, 13), 16)
		: undefined;

/** Whether each of "entries", people's messages in the run of "conversation", is their own start. */
export async function areTheirs(
	open: Open,
	conversation: ConversationId,
	entries: readonly EntryId[],
	context: Context,
): Promise<boolean> {
	const harness = open();
	if (harness === undefined) return false;
	const { requests, theirs } = await harness.durable.commit(async (tx) => {
		const { run } = await tx.doc(LiveDoc, conversation);
		const kept = await tx.doc(RunDoc, conversation);
		const inputs = new Set<number>([...(run?.inputs ?? []), ...(kept.first === run?.first ? kept.inputs : [])]);
		const byEntry = new Map<EntryId, string | undefined>();
		for (const id of inputs) {
			const input = await tx.submission(id as SubmissionId);
			if (input?.entry !== undefined) byEntry.set(input.entry, input.requestId);
		}
		const { cards, plan } = await tx.doc(TheirsDoc);
		return {
			requests: entries.map((entry) => byEntry.get(entry)),
			theirs: { cards: [...cards], plan },
		};
	}, context);
	const approvals: number[] = [];
	for (const request of requests) {
		// Typed or said in the chat.
		if (request?.startsWith("sessions:")) continue;
		if (request?.startsWith("beowulf.inbox:") && theirs.cards.includes(request.slice("beowulf.inbox:".length)))
			continue;
		// The server's code sent it for a person.
		const id = /^inputs:person:[^:]+:(.+)$/.exec(request ?? "")?.[1];
		if (id === undefined) return false;
		// This plugin's: the note a person sent a job back with.
		if (/:back:\d+$/.test(id)) continue;
		const at = madeAt(id);
		if (at === undefined) return false;
		approvals.push(at);
	}
	if (approvals.length === 0) return true;
	// The id doesn't say whether it was the plan or a project, so with a project there it doesn't count.
	const workspace = harness.objects?.here.info.value.workspace;
	if (workspace === undefined) return false;
	const [plans, projects] = await chord(async (ctx) => {
		const count = async (kind: KindName) => {
			const { list } = await ctx.get(ThingsList, { workspace, kind, from: "here" });
			return (await until(list, () => true, ctx)).rows.length;
		};
		return [await count(PLAN), await count(PROJECT)];
	}, context);
	return plans === 1 && projects === 0 && theirs.plan !== null && theirs.plan < Math.min(...approvals);
}
