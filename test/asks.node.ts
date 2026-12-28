// Requests of a session's subagent, on the case's server.
import {
	BACKGROUND_CONTEXT as context,
	Question,
	type RequestId,
	type SessionId,
	SessionRequestWrites,
} from "@earendil-works/pi-roam/v1";
import { caseServer } from "@earendil-works/pi-roam/v1/testing";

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
