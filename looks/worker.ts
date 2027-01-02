// Looks in a coordinator's session: the tool that tells its person something, and what the prompt says of it.
import { agentTool, obj } from "@earendil-works/pi-roam/v1";
import { chord, section } from "@earendil-works/pi-roam/v1/worker";
import { answered, defineTool, getThingWith, type HeldThing } from "@earendil-works/pi-roam/v1/worker/harness";
import { CoordinatorKind } from "../contract.ts";
import { PERSON_ASK, PluginUpdates } from "../updates/contract.ts";
import { Asked } from "./contract.ts";
import { LOOKS_PROMPT } from "./text.ts";

export const looksTools = ({ thing }: HeldThing<typeof CoordinatorKind>) => [
	defineTool({
		name: agentTool(CoordinatorKind.name, "ask_person"),
		scope: "main",
		description:
			"Tells your person something or asks them one question, in their Inbox. matter: the address or job id it is about. what: the news or the question, whole. why: why it matters to them. choices: answers to pick from. asked: it is there now, the answer comes as a message; open: it waits there already; dismissed: they dismissed this matter and it didn't change since. " +
			"updates: plugin updates that one answer allows, so that nobody is asked about them again. yes: the one of the choices that allows them. plugins: for each its source, as the plugins' sources tool lists it, and the whole commit that was tested, already pushed. What you install later has to hold the same files as that commit: bring the main branch in before you ask, and ask before the merge or after it. The yes counts for two hours, for your own pi__control__plugins__update with that source, once. If it can't count, that call asks a person as always.",
		parameters: obj(PERSON_ASK),
		structuredOutputSchema: Asked,
		execute: async ({ updates, ...ask }, _api, context) =>
			answered(
				await chord(
					async (ctx) =>
						updates === undefined
							? (await getThingWith(CoordinatorKind, thing, "work", ctx)).askPerson(ask, ctx)
							: (await ctx.get(PluginUpdates, {})).ask({ ...ask, updates }, ctx),
					context,
				),
			),
	}),
];
export const looksPrompt = (_held: HeldThing<typeof CoordinatorKind>) => [
	section("coordinator_person", () => LOOKS_PROMPT),
];
