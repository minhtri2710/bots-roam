// A dream's model call, and whether a session is idle, on the session's worker. Only a Durable task reaches the models,
// so the call is one. Its prompt and its answer stay in memory: what other sessions said is not stored in this one. A
// restart therefore ends the task, and the server asks again.
import {
	allow,
	constant,
	contribute,
	deny,
	type FacetHost,
	invalid,
	type PiRoamPrincipal,
	SessionRequests,
	until,
	uuidv7,
	withAbortSignal,
} from "@earendil-works/pi-roam/v1";
import type { ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import { conversationId } from "@earendil-works/pi-roam/v1/harness";
import {
	type AssistantMessage,
	defineExtension,
	defineTask,
	recordUsage,
	WorkerRuntime,
} from "@earendil-works/pi-roam/v1/worker";
import { HarnessPlugins, SessionHarness, SessionSettings } from "@earendil-works/pi-roam/v1/worker/harness";
import { ProfileRequest } from "../contract.ts";
import { botsPlugin } from "../plugin.ts";
import { ownExtension } from "../src/names.ts";
import { DreamWork } from "./contract.ts";

const OUTPUT_MAX = 16_000;
const CALL_MS = 5 * 60_000;
/** How long the worker may take to hear of a model that was just set. */
const MODEL_MS = 30_000;

type Question = { model: ModelChoice | null; system: string; prompt: string };
type Answer = { text: string; error: string; tokens: number };

const failed = (error: string): Answer => ({ text: "", error, tokens: 0 });
const calls = new Map<string, { question: Question; answer: Answer }>();

const DreamTask = defineTask<{ id: string }, { phase: "ask" }, null>({
	name: botsPlugin.id("dream"),
	version: 1,
	initial: () => ({ phase: "ask" }),
	phases: {
		ask: async (task, runtime, context) => {
			const call = calls.get(task.input.id);
			const question = call?.question;
			const end = { status: "terminal", outcome: { status: "completed", result: null } } as const;
			const agent = await runtime.agent(context);
			const choice = question?.model ?? {
				provider: agent.model?.provider ?? "",
				model: agent.model?.modelId ?? "",
				thinking: agent.thinkingLevel,
			};
			const model = runtime.models.getModel(choice.provider, choice.model);
			if (question === undefined || model === undefined) {
				if (call !== undefined) call.answer = failed(`the model ${choice.model} isn't available here`);
				await runtime.commit(() => end, context);
				return;
			}
			const timestamp = runtime.now();
			const message = await runtime.models.completeSimple(
				model,
				{
					messages: [
						{ role: "system", content: question.system, timestamp },
						{ role: "user", content: question.prompt, timestamp },
					],
				},
				{
					maxTokens: Math.min(OUTPUT_MAX, model.maxTokens > 0 ? model.maxTokens : OUTPUT_MAX),
					signal: AbortSignal.any([runtime.signal, AbortSignal.timeout(CALL_MS)]),
					...(choice.thinking === "off" ? {} : { reasoning: choice.thinking }),
				},
			);
			runtime.signal.throwIfAborted();
			call!.answer = answerOf(message);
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

function answerOf(message: AssistantMessage): Answer {
	const text = message.content.flatMap((part) => (part.type === "text" ? [part.text] : [])).join("");
	const tokens = message.usage.totalTokens;
	if (message.stopReason === "stop") return { text, error: "", tokens };
	const why = message.stopReason === "length" ? "the model's answer was too long" : "the model call failed";
	return { text: "", error: message.errorMessage ?? why, tokens };
}

export function dreamWorker(host: FacetHost<PiRoamPrincipal>): void {
	contribute(host, botsPlugin.id("dreams"), (part) =>
		part.contribute(HarnessPlugins, [defineExtension({ name: ownExtension("dreams"), tasks: [DreamTask] })]),
	);
	host.serve(
		DreamWork,
		({ session }, _principal, _admitted, self) => {
			const harness = self.registry(SessionHarness);
			const runtime = self.registry(WorkerRuntime);
			const settings = self.registry(SessionSettings);
			/** Until the worker heard that the session is set to `model`: from then on `ready` waits for it to load. */
			const isSetTo = async (model: ModelChoice, ctx: Parameters<typeof until>[2]) => {
				const limit = AbortSignal.any([
					AbortSignal.timeout(MODEL_MS),
					...(ctx.abortSignal === undefined ? [] : [ctx.abortSignal]),
				]);
				await until(
					settings,
					(now) =>
						now?.known === true && now.model?.provider === model.provider && now.model.model === model.model,
					withAbortSignal(limit, ctx),
				);
			};
			const open = async (ctx: Parameters<typeof until>[2]) => {
				const now = (await until(harness, (one) => one !== undefined, ctx))!;
				await now.ready(ctx);
				return now.durable;
			};
			return {
				ask: async ({ conversation, ...question }, ctx) => {
					if (question.model !== null) await isSetTo(question.model, ctx);
					const durable = await open(ctx);
					const id = uuidv7();
					const call = { question, answer: failed("the call was cut off") };
					calls.set(id, call);
					try {
						const task = await durable.commit(
							(tx) =>
								tx.createTask(
									DreamTask,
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
						if (outcome.status !== "completed") throw invalid("args", "bots: the model call was cut off");
						return call.answer;
					} finally {
						calls.delete(id);
					}
				},
				idle: async (_args, ctx) => {
					const { tasks, submissions } = await (await open(ctx)).inspect(ctx);
					if (tasks.length > 0 || submissions.length > 0) return false;
					// As the session's worker, whose requests alone these are.
					return runtime.value.host.root(async (root) => {
						const requests = await root.get(SessionRequests, { session });
						for (let after: string | undefined; ; ) {
							const { rows, next } = await requests.page(
								{ closed: false, limit: 100, ...(after && { after }) },
								root,
							);
							// A proposal's asks a person about the bot: nothing in the session waits for it.
							if (rows.some(({ type }) => type !== ProfileRequest.name)) return false;
							if (next === undefined) return true;
							after = next;
						}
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
