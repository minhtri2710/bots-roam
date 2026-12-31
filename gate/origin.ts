// Whether a person's message in a run is his own start, or his answer to something an agent made: a decision card of Inbox,
// a plan of Orchestrator, a project of Teamwork, or what a coordinator asked with ask_person. The first three send it in his name, this
// plugin the last in its own. An answer to a card or to ask_person counts as his start where Pi's own record says that he gave it; his dismissal of one changes nothing. The approval of a plan does only
// where the plan came from a run that people alone started; where that can't be known surely, it doesn't. Of a project it
// never can: another session's agent may have rewritten it, and nothing here sees that.
import {
	type Context,
	type KindName,
	type PersonId,
	ThingsList,
	until,
	withAbortSignal,
} from "@earendil-works/pi-roam/v1";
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
import { Approver } from "./contract.ts";

const WRITE = "beowulf__orchestrator__plan__write";
const PLAN = "beowulf.orchestrator.plan" as KindName;
const PROJECT = "beowulf.teamwork.project" as KindName;
/** How the Inbox begins the id of the message with a card's answer; the card's request follows. */
const ANSWER = "beowulf.inbox:";
/** How Pi keeps the id of the message with an answer to ask_person, which `looks/matters.ts` sends; its request follows. */
const ASKED = `inputs:plugin:${botsPlugin.name}:ask:`;
const ANSWERED_MS = 5_000;

/** When a run that people alone started wrote the plan. `cards` is read by older versions alone, which fail without it. */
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
type Made = { readonly name: string };

export const isMade = ({ name }: Made): boolean => name === WRITE;

/** Before a plan is written over: it is theirs again only once `keep` says so, after the write. */
export async function forget(open: Open, call: Made, context: Context): Promise<void> {
	if (call.name !== WRITE) return;
	await open()?.durable.commit(async (tx) => {
		const theirs = await tx.doc(TheirsDoc);
		if (theirs.plan !== null) theirs.plan = null;
	}, context);
}

/** After a run that people alone started made it. */
export async function keep(open: Open, context: Context): Promise<void> {
	await open()?.durable.commit(async (tx) => {
		(await tx.doc(TheirsDoc)).plan = Date.now();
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

/** How `person` ended `request`, as Pi knows it: a card of this session. Undefined if he didn't, or the server can't tell. */
async function endedBy(person: PersonId, request: string, context: Context) {
	try {
		const limited = withAbortSignal(AbortSignal.timeout(ANSWERED_MS), context);
		const ended = await chord(async (ctx) => (await ctx.get(Approver, {})).ended({ request }, ctx), limited);
		return ended?.person === person ? ended.how : undefined;
	} catch {
		context.abortSignal?.throwIfAborted();
		return undefined;
	}
}

/** Who answered what the session asked with ask_person; undefined if nobody did, or the server can't tell. */
async function answeredBy(request: string, context: Context): Promise<PersonId | undefined> {
	try {
		const limited = withAbortSignal(AbortSignal.timeout(ANSWERED_MS), context);
		return (await chord(async (ctx) => (await ctx.get(Approver, {})).asked({ request }, ctx), limited)) ?? undefined;
	} catch {
		context.abortSignal?.throwIfAborted();
		return undefined;
	}
}

/**
 * The people whose own start the run of "conversation" is; none where one of "entries", its messages by who wrote them, is
 * not. Null stands for a message of this plugin: a person's word only where it brings his answer to ask_person.
 */
export async function theirsAlone(
	open: Open,
	conversation: ConversationId,
	entries: ReadonlyMap<EntryId, PersonId | null>,
	context: Context,
): Promise<PersonId[]> {
	const harness = open();
	if (harness === undefined) return [];
	const { requests, written, isSubagents } = await harness.durable.commit(async (tx) => {
		const { run } = await tx.doc(LiveDoc, conversation);
		const kept = await tx.doc(RunDoc, conversation);
		const inputs = new Set<number>([...(run?.inputs ?? []), ...(kept.first === run?.first ? kept.inputs : [])]);
		const byEntry = new Map<EntryId, string | undefined>();
		for (const id of inputs) {
			const input = await tx.submission(id as SubmissionId);
			if (input?.entry !== undefined) byEntry.set(input.entry, input.requestId);
		}
		return {
			requests: [...entries].map(([entry, person]) => ({ request: byEntry.get(entry), person })),
			written: (await tx.doc(TheirsDoc)).plan,
			isSubagents: (await tx.conversation(conversation))?.owner !== undefined,
		};
	}, context);
	const approvals: number[] = [];
	const dismissed = new Set<PersonId>();
	const said = new Set<PersonId>();
	for (const { request, person } of requests) {
		if (person === null) {
			const isAnswer = !isSubagents && request?.startsWith(ASKED);
			const by = isAnswer ? await answeredBy(request!.slice(ASKED.length), context) : undefined;
			if (by === undefined) return [];
			said.add(by);
			continue;
		}
		if (request?.startsWith(ANSWER)) {
			const how = isSubagents ? undefined : await endedBy(person, request.slice(ANSWER.length), context);
			if (how === undefined) return [];
			(how === "dismissed" ? dismissed : said).add(person);
			continue;
		}
		said.add(person);
		// Typed or said in the chat.
		if (request?.startsWith("sessions:")) continue;
		// The server's code sent it for a person.
		const id = /^inputs:person:[^:]+:(.+)$/.exec(request ?? "")?.[1];
		if (id === undefined) return [];
		// This plugin's: the note a person sent a job back with.
		if (/:back:\d+$/.test(id)) continue;
		const at = madeAt(id);
		if (at === undefined) return [];
		approvals.push(at);
	}
	// A dismissal is no word of its own, and changes nothing only beside another of the same person.
	if (![...dismissed].every((person) => said.has(person))) return [];
	if (approvals.length === 0) return [...said];
	// The id doesn't say whether it was the plan or a project, so with a project there it doesn't count.
	const workspace = harness.objects?.here.info.value.workspace;
	if (workspace === undefined) return [];
	const [plans, projects] = await chord(async (ctx) => {
		const count = async (kind: KindName) => {
			const { list } = await ctx.get(ThingsList, { workspace, kind, from: "here" });
			return (await until(list, () => true, ctx)).rows.length;
		};
		return [await count(PLAN), await count(PROJECT)];
	}, context);
	const isTheirs = plans === 1 && projects === 0 && written !== null && written < Math.min(...approvals);
	return isTheirs ? [...said] : [];
}
