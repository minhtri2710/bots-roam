// Tells the plugin Voice, for an Admin of this Pi, where which of Bots' voice settings begin.
import {
	callerKeyOf,
	type FacetHost,
	invalid,
	PI_WORKSPACE,
	type PiRoamPrincipal,
	RolePlaces,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { callerOfPrincipal, ServerRuntime, Things } from "@earendil-works/pi-roam/v1/server";
import { FIRST_SETTINGS, SettingsKind } from "../contract.ts";
import { type Call, settingsThingAt } from "../dream/places.ts";
import { peopleOnly } from "../src/people.ts";
import { VoiceSettings } from "./aside.ts";
import { messages } from "./messages.ts";

/** Every place that isn't archived, from Pi down, as the caller sees them: an Admin of this Pi sees all. */
async function placesOf(ctx: Call) {
	const all = { under: PI_WORKSPACE, kind: "", containers: false, makes: "", activity: false };
	const list = await (await ctx.get(RolePlaces, all)).list.watch(ctx);
	const { rows } = list.value;
	await list.stop();
	return [...rows].sort((a, b) => a.path.length - b.path.length);
}

async function voiceAt(workspace: WorkspaceId, thing: Awaited<ReturnType<typeof settingsThingAt>>, root: Call) {
	if (thing === undefined) return FIRST_SETTINGS.voice;
	return withTicks(await root.get(SettingsKind.contract, { workspace, thing }), "read")!.settings.value.voice;
}

export function serveVoiceSettings(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(
		VoiceSettings,
		(_params, principal, _admitted, self) => {
			const callerKey = callerKeyOf(callerOfPrincipal(principal));
			const runtime = self.registry(ServerRuntime);
			return {
				places: (_args, ctx) =>
					runtime.value.host.root(async (root) => {
						const things = await root.get(Things, {});
						const pi = await things.pi({}, root);
						// Who may change Bots' settings alone isn't told of every place.
						const answer = await things.answerOf({ workspace: pi, thing: pi, callerKey }, root);
						if (answer?.ticks.includes("share") !== true)
							throw invalid("args", "bots: only an Admin of this Pi may do this", {
								message: messages.message("adminOnly"),
							});
						const holds = new Map<WorkspaceId, Awaited<ReturnType<typeof settingsThingAt>>>();
						const places = [];
						for (const { workspace, name, path } of await placesOf(ctx)) {
							const thing = await settingsThingAt(workspace, root);
							holds.set(workspace, thing);
							const above = path.findLast((step) => step.workspace !== workspace)?.workspace;
							if (above !== undefined && holds.get(above) === thing) continue;
							places.push({ workspace, name, voice: await voiceAt(workspace, thing, root) });
						}
						return { places };
					}, ctx),
			};
		},
		peopleOnly,
	);
}
