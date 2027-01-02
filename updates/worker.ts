// An update of a plugin that a person allowed with their answer to ask_person, in the coordinator's session: whether the
// gate lets the call pass, and the update by Bots' server in the tool's place, since the tool itself takes no content.

import type { RequestId } from "@earendil-works/pi-roam/v1";
import {
	agentTool,
	type Context,
	isChordError,
	type PluginSourceKey,
	type Static,
	sleep,
} from "@earendil-works/pi-roam/v1";
import {
	chord,
	type HookApi,
	type ToolExecutionApi,
	type ToolExecutionResult,
} from "@earendil-works/pi-roam/v1/worker";
import { answered } from "@earendil-works/pi-roam/v1/worker/harness";
import { PluginUpdates, type Ran } from "./contract.ts";

const UPDATE = agentTool("pi.control.plugins", "update");
const UPDATE_FROM = "pi.control.tools";
const LEAVE = "bots.update-leave";
/** `shown`: the arguments it was let pass with. */
type Leave = { request: RequestId; source: Static<typeof PluginSourceKey>; shown: string };

/** Whether a person's answer allows this very call, which then is the only one it allows. In doubt, no. */
export async function isAllowedUpdate(
	call: { name: string; arguments: object },
	{ from, shown }: { from: string; shown: string },
	api: HookApi,
	context: Context,
): Promise<boolean> {
	const { source, ...others } = call.arguments as { source?: unknown };
	if (call.name !== UPDATE || from !== UPDATE_FROM) return false;
	if (typeof source !== "string" || Object.keys(others).length > 0) return false;
	const now = await api.memo<Leave>(LEAVE, context);
	if (now !== undefined) return now.shown === shown;
	try {
		const asks = { source, call: String(api.taskId) };
		const request = await chord(async (ctx) => (await ctx.get(PluginUpdates, {})).allows(asks, ctx), context);
		if (request === null) return false;
		await api.memo<Leave>(LEAVE, { request, source: source as Leave["source"], shown }, context);
		return true;
	} catch {
		context.abortSignal?.throwIfAborted();
		return false;
	}
}

type Record = NonNullable<Extract<Extract<Ran, { kind: "changed" }>["rollout"], { kind: "applied" }>["record"]>;
/** Whether everything loaded the update, by the rule of Pi's own tool. */
const isWhole = ({ stopped, steps }: Record): boolean =>
	stopped === null &&
	steps.every(
		({ hosts, unreported = [] }) =>
			unreported.length === 0 &&
			hosts.every((host) => host.kind !== "failed" && (host.kind !== "reloaded" || host.failed.length === 0)),
	);

const AGAIN = "That yes counts no more. Call the update again and a person is asked about it.";
/** Nobody there to ask for so long: the update took this plugin to a version without `ended`. */
const GONE_MS = 30_000;
/** How long a rollout that replaced this plugin's own server code may take to say how it ended. */
const ENDS_MS = 5 * 60_000;

/** The update, where a person's answer let the call pass; undefined: the tool itself runs. */
export async function updateAllowed(
	shown: string,
	api: Pick<ToolExecutionApi, "memo" | "taskId">,
	context: Context,
): Promise<ToolExecutionResult | undefined> {
	const leave = await api.memo<Leave>(LEAVE, context);
	if (leave === undefined) return undefined;
	if (leave.shown !== shown) throw new Error("This call changed after it was let pass, so it didn't run.");
	const which = { request: leave.request, source: leave.source, call: String(api.taskId) };
	let ran: Ran | null = null;
	try {
		ran = await chord(async (ctx) => (await ctx.get(PluginUpdates, {})).run(which, ctx), context);
	} catch (error) {
		// Updating this plugin replaces what answers; the update itself goes on.
		if (!isChordError(error, "released") && !isChordError(error, "unavailable")) throw error;
		const until = Date.now() + ENDS_MS;
		for (let heard = Date.now(); ran === null && Date.now() < until && Date.now() - heard < GONE_MS; ) {
			await sleep(1_000, context);
			ran = await chord(async (ctx) => (await ctx.get(PluginUpdates, {})).ended(which, ctx), context).then(
				(now) => {
					heard = Date.now();
					return now;
				},
				() => null,
			);
			context.abortSignal?.throwIfAborted();
		}
	}
	if (ran === null)
		throw new Error(
			"The update may have started, and how it ended isn't known. Look at the plugins' sources before anything else.",
		);
	if (ran.kind === "failed") throw new Error(`The update didn't run: ${ran.why}. ${AGAIN}`);
	const { sources, rollout, restartNeeded } = ran;
	const isRolledOut = rollout.kind === "applied" && (rollout.record === null || isWhole(rollout.record));
	const isDone = sources.every(({ outcome }) => outcome.kind === "updated") && isRolledOut;
	const value = { kind: "changed", sources, neededBy: [], rollout, restartNeeded };
	const told = isDone
		? `Updated as a person allowed in advance${restartNeeded ? "; a restart is needed to apply it" : ""}.`
		: `The update isn't wholly done. ${AGAIN}`;
	return {
		...answered(value as never),
		output: [{ type: "text", text: `${told}\n${JSON.stringify(value)}` }],
		isError: !isDone,
	};
}
