// Has a coordinator's first line written into its new chat, for who may give it one.
import { callerKeyOf, type FacetHost, type PiRoamPrincipal, withAbortSignal } from "@earendil-works/pi-roam/v1";
import { callerOfPrincipal, ServerRuntime, Things } from "@earendil-works/pi-roam/v1/server";
import { coordinatorAt } from "../brief/brief.ts";
import { heldBot } from "../dream/places.ts";
import { holds } from "../jobs/follow.ts";
import { peopleOnly } from "../src/people.ts";
import { refused } from "../src/stored.ts";
import { Greeter, GreetWork } from "./contract.ts";

/** How long the session may take to start. */
const WORK_MS = 60_000;

export function serveGreeter(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(
		Greeter,
		(_params, principal, _admitted, self) => {
			const callerKey = callerKeyOf(callerOfPrincipal(principal));
			const runtime = self.registry(ServerRuntime);
			return {
				greet: async ({ coordinator, session }, ctx) => {
					const signals = [
						AbortSignal.timeout(WORK_MS),
						...(ctx.abortSignal === undefined ? [] : [ctx.abortSignal]),
					];
					await runtime.value.host.root(
						async (root) => {
							const things = await root.get(Things, {});
							const bot = await coordinatorAt(coordinator, root);
							const may =
								bot !== undefined &&
								(
									await things.answerOf({ workspace: bot.workspace, thing: coordinator, callerKey }, root)
								)?.ticks.includes("edit") &&
								(
									await things.answerOf({ workspace: session, thing: session, callerKey }, root)
								)?.ticks.includes("rename") &&
								(await holds({ coordinator, asker: session }, root));
							if (!may) throw refused(new Error("there is no such chat"));
							const name = (await heldBot(bot, root)).name.value;
							await (await root.get(GreetWork, { session })).greet({ name }, root);
						},
						withAbortSignal(AbortSignal.any(signals), ctx),
					);
					return null;
				},
			};
		},
		peopleOnly,
	);
}
