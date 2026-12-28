// Writes a brief into the session's conversation, on its worker: an entry of its own without a message for a model, so
// that nothing in it reaches an agent or starts a run.
import {
	allow,
	constant,
	deny,
	type FacetHost,
	invalid,
	type PiRoamPrincipal,
	type Self,
	until,
} from "@earendil-works/pi-roam/v1";
import { conversationId } from "@earendil-works/pi-roam/v1/harness";
import { SessionHarness, SessionSettings } from "@earendil-works/pi-roam/v1/worker/harness";
import { BriefEntry, BriefWork } from "./contract.ts";

/** The session's main conversation, once its worker has it. */
export function mainConversation(self: Pick<Self<PiRoamPrincipal>, "registry">) {
	const harness = self.registry(SessionHarness);
	const settings = self.registry(SessionSettings);
	return async (ctx: Parameters<typeof until>[2]) => {
		const open = (await until(harness, (one) => one !== undefined, ctx))!;
		const now = await until(settings, (one) => one !== undefined && one !== null, ctx);
		await open.ready(ctx);
		if (now?.known !== true || open.closing) throw invalid("args", "bots: this session's work ended");
		const conversation = await open.durable.conversation(conversationId(now.main), ctx);
		if (conversation === undefined) throw invalid("args", "bots: the session has no conversation");
		return conversation;
	};
}

export function briefWorker(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(
		BriefWork,
		(_params, _principal, _admitted, self) => {
			const main = mainConversation(self);
			return {
				give: async ({ id, brief }, ctx) => {
					const conversation = await main(ctx);
					await conversation.commit(async (tx) => {
						if ((await tx.submissionByRequest(conversation.id, id)) !== undefined) return;
						const entry = { kind: BriefEntry.kind, data: brief };
						await conversation.admit(tx, { type: "write", requestId: id, entry });
					}, ctx);
					return null;
				},
				has: async ({ id }, ctx) => {
					const conversation = await main(ctx);
					return conversation.commit(
						async (tx) => (await tx.submissionByRequest(conversation.id, id)) !== undefined,
						ctx,
					);
				},
			};
		},
		{
			admit: (_params, principal) =>
				constant(principal.kind === "server" ? allow({}) : deny("bots: only the server gives a brief")),
		},
	);
}
