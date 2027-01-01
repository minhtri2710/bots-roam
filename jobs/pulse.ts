// What the agents of a job's session do now, from the live state that Pi keeps of each conversation, and a mark by which the
// server tells that it changed. Nothing is stored or sent here, and no model is asked.
import { createHash } from "node:crypto";
import { allow, constant, deny, type FacetHost, type PiRoamPrincipal, until } from "@earendil-works/pi-roam/v1";
import { LiveDoc } from "@earendil-works/pi-roam/v1/worker";
import { SessionHarness } from "@earendil-works/pi-roam/v1/worker/harness";
import type { Doing } from "../contract.ts";
import { JobPulse, type Pulse } from "./contract.ts";
import { conversationsOf } from "./stop.ts";

/** The heavy lane's tool, another plugin's. While its command waits, the details say how many go first. */
const LANE_TOOL = "beowulf__lane__tools__run";

type Live = NonNullable<ReturnType<typeof LiveDoc.definition.initial>>;
type Slot = Pick<
	NonNullable<Live["tools"]>[number],
	"callId" | "name" | "status" | "output" | "droppedBytes" | "details"
>;

function aheadOf({ name, details }: Slot): number {
	if (name !== LANE_TOOL || typeof details !== "object" || details === null) return 0;
	const { ahead } = details as { ahead?: unknown };
	return typeof ahead === "number" && Number.isInteger(ahead) && ahead > 0 ? ahead : 0;
}

const isOn = ({ status }: Slot) => status !== "done" && status !== "pending";

/** The calls that are under way and made none themselves that is. */
function innermost({ tools = [], nestedTools = [] }: Live): Slot[] {
	const nested = nestedTools.filter(isOn);
	const callers = new Set(nested.map(({ parentCallId }) => parentCallId));
	return [...tools.filter(isOn), ...nested].filter(({ callId }) => !callers.has(callId));
}

/** What counts as new. A failed model request that is only tried again, or about to be, doesn't. */
const newsOf = ({ run, generation, tools = [], nestedTools = [], compactions = [] }: Live) => [
	...[run?.taskId, run?.turns, run?.afterRun !== undefined, run?.yield !== undefined, generation?.message],
	[...tools, ...nestedTools].map(({ callId, status, output, droppedBytes, details }) => [
		...[callId, status, output, droppedBytes, details],
	]),
	compactions.map(({ taskId }) => taskId),
];

/** `all`: the live state of each conversation of the session, the main one first. */
export function pulseOf(all: readonly Live[]): Pulse {
	const working = all.filter(({ run }) => run !== undefined);
	if (working.length === 0) return null;
	const calls = working.flatMap(innermost);
	// One that waits for its turn is what the job waits for only where nothing else is under way.
	const last = calls.findLast((call) => aheadOf(call) === 0) ?? calls.at(-1);
	const ahead = last === undefined ? 0 : aheadOf(last);
	const doing: Doing =
		last === undefined ? { kind: "model" } : ahead > 0 ? { kind: "lane", ahead } : { kind: "tool", name: last.name };
	const mark = createHash("sha256")
		.update(JSON.stringify(working.map(newsOf)))
		.digest("base64url");
	return { mark, doing };
}

export function serveJobPulse(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(
		JobPulse,
		(_params, _principal, _admitted, self) => {
			const harness = self.registry(SessionHarness);
			return {
				read: async (_args, ctx) => {
					const open = (await until(harness, (one) => one !== undefined, ctx))!;
					await open.ready(ctx);
					return open.durable.commit(async (tx) => {
						const all: Live[] = [];
						for (const { id } of await conversationsOf(tx)) all.push(await tx.doc(LiveDoc, id));
						return pulseOf(all);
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
