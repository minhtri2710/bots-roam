// Tells the server of each Stop in the session's main conversation as it happens. The session shows only its last run, so
// one that follows at once, a message's or a subagent's report's, would hide the Stop from the loop that looks at the jobs.
import { contribute, type FacetHost, type PiRoamPrincipal } from "@earendil-works/pi-roam/v1";
import { conversationKey } from "@earendil-works/pi-roam/v1/harness";
import { chord, defineExtension, GenerationTask, hook } from "@earendil-works/pi-roam/v1/worker";
import { HarnessPlugins, SessionHarness, SessionSettings } from "@earendil-works/pi-roam/v1/worker/harness";
import { botsPlugin } from "../plugin.ts";
import { ownExtension } from "../src/names.ts";
import { JobRun } from "./contract.ts";
import { serveJobPulse } from "./pulse.ts";
import { endLateRun, serveJobSession } from "./stop.ts";

export function jobsWorker(host: FacetHost<PiRoamPrincipal>): void {
	serveJobSession(host);
	serveJobPulse(host);
	contribute(host, botsPlugin.id("job-stops"), (part) => {
		const session = part.registry(SessionSettings);
		const harness = part.registry(SessionHarness);
		const stops = hook(GenerationTask, {
			beforeRequest: async (_request, api, context) => {
				await endLateRun(harness.value, session.value, api.conversationId, context);
				return undefined;
			},
			onRunEnd: async (end, api, context) => {
				const now = session.value;
				if (now?.known !== true || now.main !== conversationKey(api.conversationId)) return;
				if ((end.kind === "answered" ? end.cut : end.reason) !== "aborted") return;
				await chord(async (ctx) => (await ctx.get(JobRun, {})).stopped(ctx), context);
			},
		});
		part.contribute(HarnessPlugins, [defineExtension({ name: ownExtension("job-stops"), hooks: [stops] })]);
	});
}
