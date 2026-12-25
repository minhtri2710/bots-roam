// Looks in a coordinator's session: the tool that tells its person something, and what the prompt says of it.
import { agentTool, obj } from "@earendil-works/pi-roam/v1";
import { chord, section } from "@earendil-works/pi-roam/v1/worker";
import { answered, defineTool, getThingWith, type HeldThing } from "@earendil-works/pi-roam/v1/worker/harness";
import { CoordinatorKind } from "../contract.ts";
import { Asked, PersonAsk } from "./contract.ts";
import { LOOKS_PROMPT } from "./text.ts";

export const looksTools = ({ thing }: HeldThing<typeof CoordinatorKind>) => [
	defineTool({
		name: agentTool(CoordinatorKind.name, "ask_person"),
		scope: "main",
		description:
			"Tells your person something or asks them one question, in their Inbox. matter: the address or job id it is about. what: the news or the question, whole. why: why it matters to them. choices: answers to pick from. asked: it is there now, the answer comes as a message; open: it waits there already; dismissed: they dismissed this matter and it didn't change since.",
		parameters: obj(PersonAsk),
		structuredOutputSchema: Asked,
		execute: async (args, _api, context) =>
			answered(
				await chord(
					async (ctx) => (await getThingWith(CoordinatorKind, thing, "work", ctx)).askPerson(args, ctx),
					context,
				),
			),
	}),
];
export const looksPrompt = (_held: HeldThing<typeof CoordinatorKind>) => [
	section("coordinator_person", () => LOOKS_PROMPT),
];
