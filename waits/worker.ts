// A coordinator's tool to wait for something, checked by the server while no agent runs.
import { agentTool, obj } from "@earendil-works/pi-roam/v1";
import { chord } from "@earendil-works/pi-roam/v1/worker";
import { answered, defineTool, getThingWith, type HeldThing } from "@earendil-works/pi-roam/v1/worker/harness";
import { CoordinatorKind } from "../contract.ts";
import { WaitAnswer, WaitAsk } from "./contract.ts";

export const waitForTool = ({ thing }: HeldThing<typeof CoordinatorKind>) =>
	defineTool({
		name: agentTool(CoordinatorKind.name, "wait_for"),
		scope: "main",
		description:
			"Waits until something happens in a project (project from list), without using tokens: pull-request: the one with the number ref is merged or closed; run: the CI run with the id ref has finished; job: your job ref is closed. hours: the deadline from now. " +
			"waiting: end your turn, a message tells you once that it happened or that the deadline passed; already: it has happened, text says how; no: it can't be checked, text says why. " +
			"Your person sees your waits and can cancel each; a cancelled one tells you nothing. A job you open after such a message waits for a person's approval, unless its project lets such jobs begin.",
		parameters: obj(WaitAsk),
		structuredOutputSchema: WaitAnswer,
		execute: async (args, _api, context) =>
			answered(
				await chord(
					async (ctx) => (await getThingWith(CoordinatorKind, thing, "work", ctx)).waitFor(args, ctx),
					context,
				),
			),
	});
