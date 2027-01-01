// Ends the work a job started in its session: its main agent's, every subagent's, and what their messages would start. Pi's
// own Stop reaches one conversation, and a subagent's report starts its sender again: so the tasks that would report go
// first. What somebody else started in the session after the stop is theirs and goes on.
import {
	allow,
	awaitWithContext,
	BACKGROUND_CONTEXT,
	type Context,
	constant,
	deny,
	type FacetHost,
	type PiRoamPrincipal,
	reportError,
	sleep,
	until,
	withAbortSignal,
} from "@earendil-works/pi-roam/v1";
import { conversationId, conversationKey, inputAuthor } from "@earendil-works/pi-roam/v1/harness";
import {
	type ConversationId,
	type ConversationRecord,
	defineDoc,
	type EntryRecord,
	InboxDoc,
	LiveDoc,
	type SubmissionId,
	type TaskId,
	type Tx,
	UserEntry,
} from "@earendil-works/pi-roam/v1/worker";
import {
	type KnownSettings,
	type OpenHarness,
	SessionHarness,
	SessionSettings,
} from "@earendil-works/pi-roam/v1/worker/harness";
import { StopsDoc, stopConversation } from "@earendil-works/pi-roam/v1/worker/sessions";
import { botsPlugin } from "../plugin.ts";
import { JobSession } from "./contract.ts";

/** How long one try may take; the server tries again. */
const STOP_MS = 5_000;
/** How long the main agent waits for its subagents' stops. */
const SUBAGENTS_MS = 1_000;
const LOOK_MS = 150;
/** So many looks in a row that find nothing: a message may be on its way between two conversations. */
const STILL_LOOKS = 3;
const ROUNDS_MAX = 30;
const PAGE = 100;

/**
 * The session's last stop. `resumed`: somebody has written there since, so what starts now is theirs. `returned`: the last
 * stop that found a person's message or answer in line: Pi's Stop gives the message back to them.
 */
export const JobStopDoc = defineDoc<{ at: number; resumed: boolean; returned?: number }>({
	kind: botsPlugin.id("job-stop"),
	version: 1,
	scope: "session",
	initial: () => ({ at: 0, resumed: false }),
	checkpointWhen: () => true,
});

type Work = {
	readonly id: ConversationId;
	readonly working: boolean;
	/** Its queued messages of the session's own agents, which Pi's Stop leaves in line; at a Drop all that it leaves there. */
	readonly queued: readonly SubmissionId[];
	/** The tasks that report on it or are about to set it to work. */
	readonly carriers: readonly TaskId[];
};

const timeOf = (entry: EntryRecord | undefined): number => entry?.model?.[0]?.timestamp ?? 0;

/** Whether the session's own agents, or this plugin, wrote it. */
function isOwn(entry: Parameters<typeof inputAuthor>[0]): boolean {
	const author = inputAuthor(entry);
	if (author?.kind === "plugin") return author.plugin === botsPlugin.name;
	return author?.kind === "subagent" || author?.kind === "conversation";
}

export async function conversationsOf(tx: Tx): Promise<ConversationRecord[]> {
	const all: ConversationRecord[] = [];
	let cursor: Parameters<Tx["scanConversations"]>[2];
	do {
		const page = await tx.scanConversations({}, PAGE, cursor);
		all.push(...page.items);
		cursor = page.next;
	} while (cursor !== undefined);
	return all;
}

/** How a request ended, as Pi stores it without an author. Unless it says that nobody answered, a person did. */
function isAnswer(entry: Pick<EntryRecord, "kind" | "data"> | undefined): boolean {
	if (entry?.kind !== "pi.things.reply" && entry?.kind !== "pi.things.request-status") return false;
	const status = (entry.data as { status?: unknown } | undefined)?.status;
	return status !== "expired" && status !== "closed";
}
const isPersons = (entry: EntryRecord | Parameters<typeof inputAuthor>[0]) =>
	inputAuthor(entry)?.kind === "person" || isAnswer(entry as Pick<EntryRecord, "kind" | "data"> | undefined);
const isOthers = (entry: EntryRecord) => inputAuthor(entry) !== undefined && !isOwn(entry);

/** Whether one of the conversations has an entry from after `at` that `fits`. */
async function wroteSince(
	tx: Tx,
	conversations: readonly ConversationRecord[],
	at: number,
	fits: (entry: EntryRecord) => boolean,
): Promise<boolean> {
	for (const { id } of conversations) {
		let cursor: Parameters<Tx["scanEntries"]>[2];
		scan: do {
			const page = await tx.scanEntries({ conversationId: id, order: "descending" }, PAGE, cursor);
			for (const entry of page.items) {
				const time = timeOf(entry);
				if (time !== 0 && time <= at) break scan;
				if (time !== 0 && (UserEntry.is(entry) || fits(entry))) return true;
			}
			cursor = page.next;
		} while (cursor !== undefined);
	}
	return false;
}

/** What the job still has at work in its session, stopped at `at`; a stop later than the stored one is stored. */
async function workOf(open: OpenHarness, at: number, isDrop: boolean, context: Context): Promise<Work[]> {
	const { tasks } = await open.durable.inspect(context);
	return open.durable.commit(async (tx) => {
		const conversations = await conversationsOf(tx);
		const found = [];
		let hasPersons = false;
		for (const { id, owner } of conversations) {
			const { run } = await tx.doc(LiveDoc, id);
			const { items } = await tx.doc(InboxDoc, id);
			const queued = items
				.filter((item) => item.mode !== "write" && (isOwn(item.entry) || (isDrop && item.onAbort === "keep")))
				.map((item) => item.id);
			hasPersons ||= items.some((item) => item.mode !== "write" && isPersons(item.entry));
			const carriers: TaskId[] = tasks
				.filter(({ record }) => owner !== undefined && record.owner === owner.taskId && !record.abortRequested)
				.map(({ record }) => record.id as TaskId);
			for (const input of [...(run?.inputs ?? []), ...queued]) {
				const notify = (await tx.submission(input))?.notify;
				if (notify !== undefined) carriers.push(notify.taskId as TaskId);
			}
			const first = run?.first === undefined ? undefined : await tx.entry(run.first);
			found.push({ id, working: run !== undefined, since: timeOf(first), queued, carriers });
		}
		const wrote = await wroteSince(tx, conversations, at, isOthers);
		const stop = await tx.doc(JobStopDoc);
		if (at > stop.at) Object.assign(stop, { at, resumed: false });
		if (wrote && !stop.resumed) stop.resumed = true;
		if (hasPersons) stop.returned = at;
		const { resumed } = stop;
		return found.filter(({ working, since, queued, carriers }) =>
			working ? since <= at || !resumed : !resumed && queued.length + carriers.length > 0,
		);
	}, context);
}

/** The stops that haven't ended yet: Pi's own go on when nobody waits for them any more. */
const stopping = new Map<ConversationId, Promise<void>>();
function stop(open: OpenHarness, id: ConversationId, context: Context): Promise<void> {
	let under = stopping.get(id);
	if (under === undefined) {
		under = stopConversation(open, conversationKey(id), context).finally(() => stopping.delete(id));
		under.catch(() => undefined);
		stopping.set(id, under);
	}
	return under;
}

/** Ends what the job has at work, and says which conversations still work after the time it has. */
async function endWork(
	open: OpenHarness,
	{ main }: Pick<KnownSettings, "main">,
	at: number,
	isDrop: boolean,
	context: Context,
): Promise<ConversationId[]> {
	const limit = AbortSignal.timeout(STOP_MS);
	const limited = withAbortSignal(
		context.abortSignal === undefined ? limit : AbortSignal.any([limit, context.abortSignal]),
		context,
	);
	try {
		await open.ready(limited);
		for (let round = 0, still = 0; round < ROUNDS_MAX; round++) {
			const work = await workOf(open, at, isDrop, limited);
			still = work.length === 0 ? still + 1 : 0;
			if (still === STILL_LOOKS) return [];
			for (const { id, carriers, queued } of work) {
				for (const carrier of carriers) await open.durable.abortTask(carrier, limited);
				for (const item of queued) await open.durable.abortSubmission(item, limited, id);
			}
			const atWork = work.filter(({ working }) => working).map(({ id }) => id);
			const isMain = (id: ConversationId) => id === conversationId(main);
			const subagents = atWork.filter((id) => !isMain(id)).map((id) => stop(open, id, context));
			if (subagents.length > 0) await Promise.race([Promise.all(subagents), sleep(SUBAGENTS_MS, limited)]);
			for (const id of atWork.filter(isMain)) await awaitWithContext(stop(open, id, context), limited);
			await sleep(LOOK_MS, limited);
		}
	} catch (error) {
		if (!limit.aborted) throw error;
	}
	return (await workOf(open, at, isDrop, context)).map(({ id }) => id);
}

/**
 * Ends the run that the message `request` alone started, or takes it out of the line. Not by Pi's Stop, which ends whatever
 * runs by then and withdraws what others have in line: that is answered in a run of its own.
 */
async function endMessage(open: OpenHarness, request: string, ctx: Context): Promise<void> {
	let ended: { readonly id: ConversationId; readonly stops: number; readonly isStopped: boolean } | undefined;
	// The run may go on under another task, and the message may leave the line, between a look and what follows it.
	for (let round = 0; round < ROUNDS_MAX; round++) {
		const found = await open.durable.commit(async (tx) => {
			for (const { id } of await conversationsOf(tx)) {
				const message = (await tx.submissionByRequest(id, request))?.id;
				if (message === undefined) continue;
				const { items } = await tx.doc(InboxDoc, id);
				if (items.some((item) => item.id === message)) return { id, queued: message };
				const { run } = await tx.doc(LiveDoc, id);
				if (run === undefined || !run.inputs.includes(message)) continue;
				// With anybody else's message in it, the run is theirs too; `goOn` puts in none.
				const inputs = await Promise.all(run.inputs.map((input) => tx.submission(input)));
				if (inputs.some((input) => input?.id !== message && input?.type !== "continue")) continue;
				const { count: stops, run: last } = await tx.doc(StopsDoc, id);
				// Pi counts a Stop before it ends the run: this one's may be under way.
				const isStopped = last !== undefined && last.id === (last.kind === "task" ? run.taskId : run.inputs[0]);
				return { id, task: run.taskId, stops, isStopped };
			}
			return undefined;
		}, ctx);
		if (found === undefined) break;
		if (found.queued !== undefined) await open.durable.abortSubmission(found.queued, ctx, found.id);
		else {
			ended ??= found;
			await open.durable.abortTask(found.task, ctx);
		}
		await sleep(LOOK_MS, ctx);
	}
	if (ended?.isStopped === false) await goOn(open, ended.id, ended.stops, ctx);
}

/**
 * Has what others left in line answered, which no run does by itself. Not after another Stop, counted past `stops`: what that
 * one left there waits for the next run. To Pi the new run continues the ended one: `workOf` counts it from that one's first
 * message, so a stop of all work pressed between the two ends it.
 */
async function goOn(open: OpenHarness, id: ConversationId, stops: number, ctx: Context): Promise<void> {
	const conversation = await open.durable.conversation(id, ctx);
	await open.durable.commit(async (tx) => {
		if ((await tx.doc(LiveDoc, id)).run !== undefined || (await tx.doc(StopsDoc, id)).count !== stops) return;
		const { items } = await tx.doc(InboxDoc, id);
		if (items.some((item) => item.mode !== "write" && !isOwn(item.entry)))
			await conversation?.admit(tx, { type: "continue" });
	}, ctx);
}

/** Whether a message ever reached the session; `request`: its author and its id, as Pi writes them. */
async function hasReached(open: OpenHarness, request: string, ctx: Context): Promise<boolean> {
	await open.ready(ctx);
	return open.durable.commit(async (tx) => {
		// Any of them: the main one may be another by now.
		for (const { id } of await conversationsOf(tx))
			if ((await tx.submissionByRequest(id, `inputs:${request}`)) !== undefined) return true;
		return false;
	}, ctx);
}

export function serveJobSession(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(
		JobSession,
		(_params, _principal, _admitted, self) => {
			const harness = self.registry(SessionHarness);
			const settings = self.registry(SessionSettings);
			const opened = async (ctx: Context) => (await until(harness, (one) => one !== undefined, ctx))!;
			return {
				stop: async ({ at, isDrop }, ctx) => {
					const open = await opened(ctx);
					const now = await until(settings, (one) => one?.known === true, ctx);
					const known = now as KnownSettings;
					const left = await endWork(open, known, at, isDrop, ctx);
					return {
						left: left.map((id) => {
							const key = conversationKey(id);
							return key === known.main
								? "the main agent"
								: (known.conversations.get(key)?.name ?? "a subagent");
						}),
					};
				},
				endMessage: async ({ from, requestId }, ctx) => {
					const open = await opened(ctx);
					await open.ready(ctx);
					await endMessage(open, `inputs:agent:${from}:${requestId}`, ctx);
					return null;
				},
				wrote: async ({ at }, ctx) => {
					const open = await opened(ctx);
					await open.ready(ctx);
					return open.durable.commit(async (tx) => {
						if (((await tx.doc(JobStopDoc)).returned ?? 0) >= at) return true;
						return wroteSince(tx, await conversationsOf(tx), at, isPersons);
					}, ctx);
				},
				hasGot: async ({ person, requestId }, ctx) =>
					hasReached(await opened(ctx), `person:${person}:${requestId}`, ctx),
				// As Bots sent it: its id is the job's.
				hasGoal: async ({ job }, ctx) => hasReached(await opened(ctx), `plugin:${botsPlugin.name}:${job}`, ctx),
				isQueued: async ({ requestId }, ctx) => {
					const open = await opened(ctx);
					const { main } = (await until(settings, (one) => one?.known === true, ctx)) as KnownSettings;
					await open.ready(ctx);
					return open.durable.commit(async (tx) => {
						const { items } = await tx.doc(InboxDoc, conversationId(main));
						// Pi puts the author before it.
						for (const { id } of items)
							if ((await tx.submission(id))?.requestId?.endsWith(`:${requestId}`)) return true;
						return false;
					}, ctx);
				},
			};
		},
		{
			admit: (_params, principal) =>
				constant(principal.kind === "server" ? allow({}) : deny("bots: only the server asks this")),
		},
	);
}

/** Ends the run that is about to ask a model when only the work of a stopped job started it, before it asks. */
export async function endLateRun(
	open: OpenHarness | undefined,
	settings: SessionSettings | undefined | null,
	id: ConversationId,
	context: Context,
): Promise<void> {
	if (open === undefined || settings?.known !== true) return;
	const last = await open.durable.snapshot(JobStopDoc, context);
	if (last === undefined || last.at === 0 || last.resumed) return;
	if (!(await workOf(open, last.at, false, context)).some((work) => work.id === id && work.working)) return;
	// The stop cancels the wait for it, and the request with that.
	const ending = endWork(open, settings, last.at, false, BACKGROUND_CONTEXT);
	ending.catch((error: unknown) => {
		if (!open.closing) reportError("bots: ending a late run of a stopped job", error, BACKGROUND_CONTEXT);
	});
	await awaitWithContext(ending, context);
}
