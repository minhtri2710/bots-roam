// Requests of a session's subagent, on the case's server.
import {
	BACKGROUND_CONTEXT as context,
	Question,
	type RequestId,
	type SessionId,
	SessionRequestWrites,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { raiseAsServer, Things } from "@earendil-works/pi-roam/v1/server";
import { caseServer } from "@earendil-works/pi-roam/v1/testing";
import { PersonRequest } from "../looks/contract.ts";

/** What a coordinator's session asks a person by `ask_person`. */
export async function asksPerson(session: SessionId, what: string): Promise<RequestId> {
	const input = { coordinator: "Otto", matter: "Day", what, why: "It has to know.", choices: ["Yes", "Leave it"] };
	const by = { kind: "agent", session } as const;
	const ask = { workspace: session as unknown as WorkspaceId, input, why: input.why, by, key: "asks:1" };
	return caseServer().host.root(
		async (ctx) => (await raiseAsServer(await ctx.get(Things, {}), PersonRequest, ask as never, ctx)).request,
		context,
	);
}

/** A question that a subagent of the session asks. */
export async function subagentAsks(session: SessionId, question: string): Promise<RequestId> {
	const origin = { conversation: "77", toolCall: "ask" };
	const ask = { type: Question.name, input: { question }, why: "It has to know.", origin, invocation: "77" };
	const principal = { kind: "worker", session } as const;
	const { request } = await caseServer().host.root(
		async (ctx) => (await ctx.get(SessionRequestWrites, { session })).raise(ask as never, ctx),
		context,
		{ principal },
	);
	return request;
}
