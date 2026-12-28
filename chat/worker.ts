// Writes a coordinator's first line into its new chat, on the session's worker: an entry without a message for a model, as a
// brief is, so that it reaches no agent and starts no run.
import { allow, constant, deny, type FacetHost, type PiRoamPrincipal } from "@earendil-works/pi-roam/v1";
import { mainConversation } from "../brief/worker.ts";
import { GreetingEntry, GreetWork } from "./contract.ts";

export function greetWorker(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(
		GreetWork,
		(_params, _principal, _admitted, self) => {
			const main = mainConversation(self);
			return {
				greet: async ({ name }, ctx) => {
					const conversation = await main(ctx);
					await conversation.commit(async (tx) => {
						// Its own line counts too, so it comes once.
						if ((await tx.latestEntryId(conversation.id)) !== undefined) return;
						await conversation.admit(tx, { type: "write", entry: { kind: GreetingEntry.kind, data: { name } } });
					}, ctx);
					return null;
				},
			};
		},
		{
			admit: (_params, principal) =>
				constant(principal.kind === "server" ? allow({}) : deny("bots: only the server greets")),
		},
	);
}
