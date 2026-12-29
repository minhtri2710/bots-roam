// Whether a person's message in a run is his own start, or his answer to something an agent made: a decision card of Inbox,
// a plan of Orchestrator, a project of Teamwork. Those send it in his name. It counts as his start only where what he
// answered came from a run that people alone started; where that can't be known surely, it doesn't.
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
const TEAMWORK = "beowulf__teamwork__project__";
const PROPOSE = `${TEAMWORK}propose`;
const PLAN = "beowulf.orchestrator.plan" as KindName;
const PROJECT = "beowulf.teamwork.project" as KindName;
const CARDS_MAX = 200;

/** What runs that people alone started made: cards by their request, the plan and the projects with when they were written. */
const TheirsDoc = defineDoc<{ cards: string[]; plan: number | null; projects: Record<string, number> }>({
	kind: botsPlugin.id("theirs"),
	version: 1,
	scope: "session",
	initial: () => ({ cards: [], plan: null, projects: {} }),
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

export const isMade = ({ name }: Made): boolean => name === ASK || name === WRITE || name === PROPOSE;
/** What changes a project that is there: a person's next decision then answers that too. */
export const changesProject = ({ name }: Made): boolean =>
	name !== PROPOSE && name !== `${TEAMWORK}read` && name.startsWith(TEAMWORK);

/** Before a plan or a project is written over: it is theirs again only once `keep` says so, after the write. */
export async function forget(open: Open, call: Made, context: Context): Promise<void> {
	const { project } = call.arguments as { project?: unknown };
	await open()?.durable.commit(async (tx) => {
		const theirs = await tx.doc(TheirsDoc);
		if (call.name === WRITE && theirs.plan !== null) theirs.plan = null;
		if (call.name !== WRITE && typeof project === "string") delete theirs.projects[project];
	}, context);
}

/** After a run that people alone started made it. */
export async function keep(open: Open, call: Made, made: unknown, context: Context): Promise<void> {
	const { request, project } = (made ?? {}) as { request?: unknown; project?: unknown };
	await open()?.durable.commit(async (tx) => {
		const theirs = await tx.doc(TheirsDoc);
		if (call.name === ASK && typeof request === "string" && !theirs.cards.includes(request)) {
			theirs.cards.push(request);
			if (theirs.cards.length > CARDS_MAX) theirs.cards.splice(0, theirs.cards.length - CARDS_MAX);
		}
		if (call.name === WRITE) theirs.plan = Date.now();
		if (call.name === PROPOSE && typeof project === "string") theirs.projects[project] = Date.now();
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
		const { cards, plan, projects } = await tx.doc(TheirsDoc);
		return {
			requests: entries.map((entry) => byEntry.get(entry)),
			theirs: { cards: [...cards], plan, projects: { ...projects } },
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
	// The id names neither the plan nor the project, so all there are have to be theirs, written before the press.
	const workspace = harness.objects?.here.info.value.workspace;
	if (workspace === undefined) return false;
	const written = await chord(async (ctx) => {
		const times: (number | null | undefined)[] = [];
		for (const kind of [PLAN, PROJECT]) {
			const { list } = await ctx.get(ThingsList, { workspace, kind, from: "here" });
			for (const { thing } of (await until(list, () => true, ctx)).rows)
				times.push(kind === PLAN ? theirs.plan : theirs.projects[thing]);
		}
		return times;
	}, context);
	const pressed = Math.min(...approvals);
	return written.length > 0 && written.every((at) => typeof at === "number" && at < pressed);
}
