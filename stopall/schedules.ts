// Holds what the Schedule plugin sends while the session's bot or coordinator is paused, "Stop all work" included: the run it
// started ends before the model is asked. Skipped, not put off: Schedule went on to its next time as it sent this one.
import { BACKGROUND_CONTEXT, reportError } from "@earendil-works/pi-roam/v1";
import { inputAuthor } from "@earendil-works/pi-roam/v1/harness";
import {
	type ConversationId,
	type EntryRecord,
	GenerationTask,
	hook,
	InboxDoc,
	LiveDoc,
	SystemEntry,
	type TaskId,
} from "@earendil-works/pi-roam/v1/worker";
import type { OpenHarness } from "@earendil-works/pi-roam/v1/worker/harness";
import { SkippedEntry } from "./contract.ts";

const SCHEDULE = "beowulf.schedule";
/** Starts the request id of the run that takes up what waited behind a skipped one. */
const AFTER = "bots:after-skipped:";
const PAGE = 100;

/** By the sender Pi noted, never by the text. */
function isSchedules(entry: EntryRecord): boolean {
	const author = inputAuthor(entry);
	return author?.kind === "plugin" && author.plugin === SCHEDULE;
}

export const skipSchedules = (open: () => OpenHarness | undefined, isPaused: () => boolean) =>
	hook(GenerationTask, {
		beforeRequest: async (_request, api, context) => {
			const harness = open();
			if (harness === undefined || !isPaused()) return undefined;
			const { conversationId } = api;
			const task = await harness.durable.commit(async (tx) => {
				const { run } = await tx.doc(LiveDoc, conversationId);
				if (run?.first === undefined) return undefined;
				for (const id of run.inputs) {
					const input = await tx.submission(id);
					const entry = input?.entry === undefined ? undefined : await tx.entry(input.entry);
					if (entry === undefined ? !input?.requestId?.startsWith(AFTER) : !isSchedules(entry)) return undefined;
				}
				const { items, next } = await tx.scanEntries({ conversationId, minEntryId: run.first }, PAGE);
				// Anything else a model reads: somebody else wrote too, or the run was at work already.
				const isOnlyIts = items.every((one) => one.model === undefined || SystemEntry.is(one) || isSchedules(one));
				if (next !== undefined || !isOnlyIts) return undefined;
				const noted = new Set(items.flatMap(({ edits }) => edits?.map(({ target }) => target) ?? []));
				const edits = items
					.filter((one) => isSchedules(one) && !noted.has(one.id))
					.map(({ id }) => ({ target: id, action: "omit" }) as const);
				// Without a `model`, if an empty one, Pi can't send an entry with edits to the page, nor what comes after it.
				if (edits.length > 0) await tx.appendEntry(SkippedEntry, conversationId, { data: {}, model: [], edits });
				return run.taskId;
			}, context);
			if (task === undefined) return undefined;
			end(harness, conversationId, task).catch((error: unknown) => {
				if (!harness.closing) reportError("bots: skipping a schedule", error, BACKGROUND_CONTEXT);
			});
			// Ending the run cancels this wait, and the request with it.
			return new Promise((_, reject) => {
				const cancelled = () => reject(context.abortSignal?.reason);
				if (context.abortSignal?.aborted) cancelled();
				else context.abortSignal?.addEventListener("abort", cancelled, { once: true });
			});
		},
	});

/** Not Pi's Stop, which would hand a person's message that waits behind the run back unanswered: that one gets its run. */
async function end({ durable }: OpenHarness, id: ConversationId, task: TaskId): Promise<void> {
	await durable.abortTask(task, BACKGROUND_CONTEXT);
	await durable.waitForTask(task, BACKGROUND_CONTEXT);
	const conversation = await durable.conversation(id, BACKGROUND_CONTEXT);
	await conversation?.commit(async (tx) => {
		const { run } = await tx.doc(LiveDoc, id);
		const { items } = await tx.doc(InboxDoc, id);
		if (run !== undefined || items.length === 0) return;
		await conversation.admit(tx, { type: "continue", requestId: `${AFTER}${task}` });
	}, BACKGROUND_CONTEXT);
}
