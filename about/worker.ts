// What a coordinator's agent knows of the one person who can open its session. It is added to each request and never stored
// with the conversation, so somebody who is let in later finds none of it there.
import { agentTool, type Context, epochNow, type JsonObject, obj, type Static } from "@earendil-works/pi-roam/v1";
import { type ConversationId, chord, GenerationTask, hook } from "@earendil-works/pi-roam/v1/worker";
import { answered, defineTool, getThingWith, type HeldThing } from "@earendil-works/pi-roam/v1/worker/harness";
import { CoordinatorKind, type Memory } from "../contract.ts";
import { authorsOf, startedBy } from "../gate/worker.ts";
import { aboutText } from "../src/prompt.ts";
import { changeOf, editOf, Remember } from "../src/remember.ts";

type Held = HeldThing<typeof CoordinatorKind>;
const SECTION = "about_person";

export const aboutHook = ({ thing }: Held, isMain: (id: ConversationId) => boolean) =>
	hook(GenerationTask, {
		beforeRequest: async ({ messages }, api, context) => {
			if (!isMain(api.conversationId)) return undefined;
			// Another session's agent may ask for somebody else.
			const { kinds, persons } = await authorsOf(api, context);
			if (kinds.has("agent")) return undefined;
			let memory: Memory | null;
			try {
				memory = await chord(
					async (ctx) => (await getThingWith(CoordinatorKind, thing, "work", ctx)).aboutPerson({ persons }, ctx),
					context,
				);
			} catch {
				// Not known whether others can open the session: it goes without.
				return undefined;
			}
			if (memory === null) return undefined;
			const text = `<${SECTION}>\n${aboutText(memory, epochNow())}\n</${SECTION}>`;
			const [first, ...rest] = messages;
			return first?.role === "system"
				? { messages: [{ ...first, sections: { ...first.sections, [SECTION]: text } }, ...rest] }
				: { messages: [{ role: "system", content: text, timestamp: epochNow() }, ...messages] };
		},
	});

export const rememberPersonTool = ({ thing }: Held, session: string) =>
	defineTool({
		name: agentTool(CoordinatorKind.name, "remember_person"),
		scope: "main",
		description:
			"Changes what is known about the person you talk to, for their sessions with any coordinator, all or nothing; they see each change on their page and can undo it. " +
			"Works only in a run that person started, in a session nobody else can open. add, update, remove, until, note: as in remember; the refs are in about_person in your prompt. Say in your answer what you kept.",
		parameters: Remember,
		structuredOutputSchema: obj({}),
		subject: changeOf,
		execute: async (args: Static<typeof Remember>, api, context: Context) => {
			const [person, ...others] = await startedBy(api, context);
			if (person === undefined || others.length > 0)
				throw new Error("This run wasn't started by a person alone: nothing about them is kept in it");
			const edit = { ...editOf(args), id: `${session}:${api.taskId}` };
			const { change } = await chord(
				async (ctx) =>
					(await getThingWith(CoordinatorKind, thing, "work", ctx)).rememberPerson({ person, edit }, ctx),
				context,
			);
			return { ...answered({}), details: (change === null ? {} : { change }) as JsonObject };
		},
	});
