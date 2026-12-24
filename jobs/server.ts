// The jobs and proposals of a bot, on the server.
import {
	allow,
	constant,
	deny,
	type FacetHost,
	type FacetSelf,
	invalid,
	type PiRoamPrincipal,
} from "@earendil-works/pi-roam/v1";
import { callerOfPrincipal, serveRequestTypes } from "@earendil-works/pi-roam/v1/server";
import { FIRST_JOB_SETTINGS, type Job, JobRequest, JobsForMe, ProfileRequest } from "../contract.ts";

const notYet = async (): Promise<never> => {
	throw invalid("args", "bots: jobs don't work yet");
};

/** A project's bot's members for jobs and proposals. */
export const botMembers = () => ({
	jobs: () => constant([]),
	proposal: () => constant(null),
	jobSettings: () => constant(FIRST_JOB_SETTINGS),
	ownJob: () => constant(null),
	setJobs: notYet,
	stopJob: notYet,
	closeJob: notYet,
	report: notYet,
	propose: notYet,
});

/** A coordinator's. */
export const coordinatorMembers = () => ({
	jobs: () => constant([]),
	proposal: () => constant(null),
	openJob: notYet,
	seeJobs: notYet,
	closeOwnJob: notYet,
	propose: notYet,
});

export function serveJobs(host: FacetHost<PiRoamPrincipal>, self: FacetSelf): void {
	serveRequestTypes(self, [JobRequest, ProfileRequest]);
	host.serve(JobsForMe, () => ({ jobs: constant<Job[]>([]) }), {
		admit: (_params, principal) =>
			constant(callerOfPrincipal(principal).kind === "person" ? allow({}) : deny("bots: people only")),
	});
}
