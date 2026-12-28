// What may be told of a job in the words of the session that asked for it. Every place that tells a job's title goes by this.
import { reportError, type SessionId } from "@earendil-works/pi-roam/v1";
import { markOf, mayStandOutside } from "../calendar/mark.ts";
import type { Call } from "../dream/places.ts";
import { BACK_UNSENT, ONLY_THERE, STOPPED_IN_SESSION } from "./contract.ts";
import type { JobRow } from "./store.ts";

const ONLY = "Shown only on the request to open the job, to those who may answer it.";
/** In place of the words of a job that no person allowed. */
export const WITHHELD = { title: "A job nobody has said yes to", goal: ONLY, doneWhen: ONLY } as const;

/**
 * Whether it got past its request. `approvedBy` alone doesn't say it: it is empty too where jobs open by themselves, and
 * where a person said yes but the job was hindered then, which these reasons tell.
 */
const isAllowed = ({ approvedBy, openedAt, session, state, why }: JobRow): boolean =>
	approvedBy !== null ||
	openedAt !== null ||
	session !== null ||
	state === "opening" ||
	(state !== "asked" && (why === "full" || why === "paused" || why === "off"));

async function isWithheld(job: JobRow, ctx: Call, reader?: SessionId): Promise<boolean> {
	if (job.asker === reader || isAllowed(job)) return false;
	try {
		return (await markOf(job.asker, ctx)) !== null;
	} catch (error) {
		ctx.abortSignal?.throwIfAborted();
		reportError("bots: looking whether a job's words may be told", error, ctx);
		return true;
	}
}

/**
 * The words of `job` for anyone but its request: not those of a session with a calendar's mark before a person allowed the
 * job, nor where the mark can't be read. `reader`: the session that gets them, which may have its own.
 */
export async function wordsOf(job: JobRow, ctx: Call, reader?: SessionId) {
	const { title, goal, doneWhen, detail, closed } = job;
	if (!(await isWithheld(job, ctx, reader))) return { title, goal, doneWhen, detail, closed };
	return { ...WITHHELD, detail: "", closed: closed?.by.kind === "agent" ? { ...closed, note: "" } : closed };
}

/**
 * What lists show of what the job's own session said: nothing of one with a calendar's mark. Its report too: whether a
 * person allowed that one isn't stored. The sentences of Bots itself stay.
 */
export async function saidOf({ session, report, detail, left }: JobRow, ctx: Call) {
	if (session === null || (await mayStandOutside(session, ctx))) return { report, detail, left };
	const said = detail.replace(STOPPED_IN_SESSION, "").replace(BACK_UNSENT, "").trim();
	const own = [STOPPED_IN_SESSION, ONLY_THERE, BACK_UNSENT]
		.filter((one) => (one === ONLY_THERE ? said !== "" : detail.includes(one)))
		.join("\n");
	return { report: report && { ...report, summary: ONLY_THERE, evidence: "" }, detail: own, left: "" };
}
