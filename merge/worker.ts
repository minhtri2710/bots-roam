// What only a session's worker can do for a merge: ask a model, and stand in the heavy lane. The reviewer's conversation is
// kept here in memory, apart from the session's own, which its model never gets; a restart ends the review. And the one tool
// of a job's agent, which names a pull request and nothing else.
import {
	agentTool,
	allow,
	bool,
	type Context,
	type Ctx,
	constant,
	contribute,
	deny,
	type FacetHost,
	int,
	isChordError,
	method,
	obj,
	type PiRoamPrincipal,
	plugin,
	reportError,
	Server,
	SessionId,
	sleep,
	str,
	until,
} from "@earendil-works/pi-roam/v1";
import { MachineId } from "@earendil-works/pi-roam/v1/environments";
import { conversationId } from "@earendil-works/pi-roam/v1/harness";
import {
	type AssistantMessage,
	chord,
	defineExtension,
	defineTask,
	type Message,
	recordUsage,
	WorkerRuntime,
} from "@earendil-works/pi-roam/v1/worker";
import { answered, defineTool, HarnessPlugins, SessionHarness } from "@earendil-works/pi-roam/v1/worker/harness";
import { BotKind } from "../contract.ts";
import { botsPlugin } from "../plugin.ts";
import { ownExtension } from "../src/names.ts";
import { JobMerge, Landing, MergeWork, type ReviewTurn } from "./contract.ts";
import { REVIEW_TOOLS } from "./review.ts";

const OUTPUT_MAX = 16_000;
const CALL_MS = 10 * 60_000;
const SETTLE_MS = 2_000;
/** After so many looks without a question the server is gone. Not by the clock, which goes on while the machine sleeps. */
const UNASKED_MAX = 30;
/** How long the lane may take to answer before it counts as not there. */
const LANE_MS = 10_000;
/** The same where Pi says that nobody serves it, which it reports as an error after 5 seconds. */
const NO_LANE_MS = 4_000;
const LOOK_MS = 3_000;
/** The tool answers by then, over or not. */
const WAIT_MS = 8 * 60_000;

export const MERGE_TOOL = agentTool(BotKind.name, "merge_without_ci");

/**
 * The Heavy lane plugin's own contract (lane-roam's contract.ts), which is there only where that plugin is. Pi compares
 * every type in it: one that differs is refused as if the lane had another version.
 */
const Seat = plugin("beowulf.lane").remote("seat", {
	version: 1,
	params: { session: SessionId, machine: MachineId, seat: str({ min: 1, max: 64 }), command: str({ max: 500 }) },
	hostAddress: () => Server(),
	admission: obj({}),
	state: { turn: obj({ ahead: int(), started: bool(), stopped: bool() }) },
	methods: { start: method(obj({}), bool()) },
});

type Ask = { messages: Message[]; turn: ReviewTurn };
const asks = new Map<string, Ask>();
const failed = (error: string): ReviewTurn => ({ text: "", calls: [], error });

const ReviewTask = defineTask<{ id: string }, { phase: "ask" }, null>({
	name: botsPlugin.id("merge-review"),
	version: 1,
	initial: () => ({ phase: "ask" }),
	phases: {
		ask: async (task, runtime, context) => {
			const end = { status: "terminal", outcome: { status: "completed", result: null } } as const;
			const ask = asks.get(task.input.id);
			const agent = await runtime.agent(context);
			const model = runtime.models.getModel(agent.model?.provider ?? "", agent.model?.modelId ?? "");
			if (ask === undefined || model === undefined) {
				if (ask !== undefined) ask.turn = failed("the session's model isn't available");
				await runtime.commit(() => end, context);
				return;
			}
			const thinking = agent.thinkingLevel;
			const message = await runtime.models.completeSimple(
				model,
				{ messages: ask.messages, tools: REVIEW_TOOLS },
				{
					maxTokens: Math.min(OUTPUT_MAX, model.maxTokens > 0 ? model.maxTokens : OUTPUT_MAX),
					signal: AbortSignal.any([runtime.signal, AbortSignal.timeout(CALL_MS)]),
					...(thinking === "off" ? {} : { reasoning: thinking }),
				},
			);
			runtime.signal.throwIfAborted();
			ask.messages.push(message);
			ask.turn = turnOf(message);
			await runtime.commit(async (tx) => {
				const key = `${message.provider}/${message.model}`;
				await recordUsage(tx, runtime.conversationId, "models", key, message.usage);
				return end;
			}, context);
		},
	},
	abort: (_task, runtime, context) =>
		runtime.commit(() => ({ status: "terminal", outcome: { status: "aborted" } }), context),
});

function turnOf(message: AssistantMessage): ReviewTurn {
	const text = message.content.flatMap((part) => (part.type === "text" ? [part.text] : [])).join("");
	const calls = message.content.flatMap((part) =>
		part.type === "toolCall" ? [{ id: part.id, name: part.name, args: JSON.stringify(part.arguments) }] : [],
	);
	if (message.stopReason === "stop" || message.stopReason === "toolUse") return { text, calls, error: "" };
	return failed(
		message.errorMessage ?? (message.stopReason === "length" ? "its answer was too long" : "the call failed"),
	);
}

type Turn = { ahead: number; started: boolean; stopped: boolean };
type Held = { state: "wait" | "go" | "stopped" | "none"; unasked: number; turn?: () => Turn };

export function mergeWorker(host: FacetHost<PiRoamPrincipal>): void {
	contribute(host, botsPlugin.id("merge-reviews"), (part) =>
		part.contribute(HarnessPlugins, [defineExtension({ name: ownExtension("merge-reviews"), tasks: [ReviewTask] })]),
	);
	host.serve(
		MergeWork,
		({ session }, _principal, _admitted, self) => {
			const harness = self.registry(SessionHarness);
			const runtime = self.registry(WorkerRuntime);
			const seats = new Map<string, Held>();
			const scope = Promise.withResolvers<Context>();
			self.onLive(async (live) => scope.resolve(live));
			/** Stands in the lane for as long as the server asks after it. */
			const stand = async (held: Held, params: { seat: string; machine: string; command: string }, ctx: Call) => {
				const isLeft = () => held.state === "stopped" || held.unasked > UNASKED_MAX;
				const at = { ...params, machine: params.machine as MachineId, session };
				const seat = runtime.value.host.hold(Seat, at, ctx);
				try {
					const since = Date.now();
					const isNear = () => {
						const { kind } = seat.state.value;
						return kind !== "live" && Date.now() - since < (kind === "failed" ? NO_LANE_MS : LANE_MS);
					};
					while (isNear()) await sleep(LOOK_MS / 10, ctx);
					const now = seat.state.value;
					if (now.kind !== "live") {
						held.state = "none";
						// A lane that is there, but that this can't stand in, must not go unnoticed.
						if (now.kind === "failed" && isChordError(now.cause.error, "contract_mismatch"))
							reportError("bots: the heavy lane has another contract", now.cause.error, ctx);
						return;
					}
					held.turn = () => seat.turn.value;
					let missed = 0;
					for (; !isLeft(); await sleep(SETTLE_MS, ctx)) {
						held.unasked++;
						const { ahead, started, stopped } = seat.turn.value;
						if (stopped) break;
						if (held.state !== "wait") continue;
						if (seat.state.value.kind !== "live") {
							// A lane that is loaded anew is back soon; one that was switched off has no turn to give.
							if (++missed * SETTLE_MS < LANE_MS) continue;
							held.state = "none";
							return;
						}
						missed = 0;
						if (started) held.state = "go";
						else if (ahead === 0) await seat.start({}, ctx);
					}
					held.state = "stopped";
				} finally {
					seat.release();
				}
			};
			return {
				turn: async ({ id, conversation, say }, ctx) => {
					const now = (await until(harness, (one) => one !== undefined, ctx))!;
					await now.ready(ctx);
					const { durable } = now;
					const timestamp = Date.now();
					if (say.kind === "begin")
						asks.set(id, {
							messages: [
								{ role: "system", content: say.system, timestamp },
								{ role: "user", content: say.prompt, timestamp },
							],
							turn: failed("the call was cut off"),
						});
					const ask = asks.get(id);
					if (ask === undefined) return failed("its conversation is gone: Pi's worker restarted");
					ask.turn = failed("the call was cut off");
					if (say.kind === "results")
						for (const { id: toolCallId, name: toolName, text } of say.results)
							ask.messages.push({
								...{ role: "toolResult", toolCallId, toolName, isError: false, timestamp },
								content: [{ type: "text", text }],
							} as Message);
					const task = await durable.commit(
						(tx) =>
							tx.createTask(
								ReviewTask,
								{ id },
								{
									ownership: { kind: "conversation" },
									conversationId: conversationId(conversation),
									background: true,
								},
							),
						ctx,
					);
					durable.resume();
					const { outcome } = (await durable.waitForTask(task, ctx)).state;
					return outcome.status === "completed" ? ask.turn : failed("the call was cut off");
				},
				forget: async ({ id }) => {
					asks.delete(id);
					return null;
				},
				seat: async (params) => {
					let held = seats.get(params.seat);
					if (held === undefined) {
						const made: Held = { state: "wait", unasked: 0 };
						held = made;
						seats.set(params.seat, made);
						// Not awaited: the seat is held beyond this call, and goes with this object.
						const live = await scope.promise;
						void runtime.value.host
							.root((root) => stand(made, params, root), live)
							.catch((error: unknown) => {
								made.state = "stopped";
								if (live.abortSignal?.aborted !== true)
									reportError("bots: standing in the heavy lane", error, live);
							});
					}
					held.unasked = 0;
					// As the lane has it now: a seat that was stopped or lost to another is never told for its turn.
					const now = held.turn?.();
					if (now?.stopped || (held.state === "go" && now?.started === false)) held.state = "stopped";
					return held.state;
				},
				leave: async ({ seat }) => {
					const held = seats.get(seat);
					if (held !== undefined) held.state = "stopped";
					return null;
				},
			};
		},
		{
			admit: (_params, principal) =>
				constant(principal.kind === "server" ? allow({}) : deny("bots: only the server asks this")),
		},
	);
}
type Call = Ctx<PiRoamPrincipal>;

export function mergeTool() {
	return defineTool({
		name: MERGE_TOOL,
		scope: "main",
		description:
			"Asks Bots to merge this job's own pull request by itself, in a repository without CI where a person switched that on. Call it once the work is finished, pushed and holds the main branch as it is now. You need no leave for it, and never merge yourself. At the pull request's very commit Bots has a new reviewer read the change, runs the whole suite that the person set, and merges only if both pass. repo: owner/name. pull: its number. It answers after some minutes at the latest: state testing, reviewing or merging means that it goes on, so call it again with the same arguments; nothing is started twice. merged: done. refused or unclear: say tells why; don't merge it another way, and don't try to get around it: a new commit is looked at anew, and for the same one a person decides. What you say of tests or reviews counts for nothing here.",
		parameters: obj({ repo: str({ min: 3, max: 140 }), pull: int({ min: 1 }) }),
		structuredOutputSchema: Landing,
		execute: async (args, _api, context) => {
			const until = Date.now() + WAIT_MS;
			for (;;) {
				const now = await chord(async (ctx) => (await ctx.get(JobMerge, {})).ask(args, ctx), context);
				const goes = now.state === "testing" || now.state === "reviewing" || now.state === "merging";
				if (!goes || Date.now() > until) return answered(now);
				await sleep(LOOK_MS, context);
			}
		},
	});
}
