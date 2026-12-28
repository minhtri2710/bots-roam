// The marks of deleted sessions: each is kept while a job or a proposal still has the session's words, or a wait it asked for is to be told.
import type { Ctx, PiRoamPrincipal } from "@earendil-works/pi-roam/v1";
import { sessionsInJobs } from "../jobs/follow.ts";
import { allOf } from "../jobs/store.ts";
import { sessionsInWaits } from "../waits/follow.ts";
import { CalendarStore } from "./store.ts";

export async function clearLeft(root: Ctx<PiRoamPrincipal>): Promise<void> {
	const store = await root.get(CalendarStore, {});
	const left = (await allOf((options) => store.marks.gone.page({}, 100, root, options))).map(({ session }) => session);
	if (left.length === 0) return;
	const needed = new Set([...(await sessionsInJobs(root)), ...(await sessionsInWaits(root))]);
	const sessions = left.filter((session) => !needed.has(session));
	if (sessions.length > 0) await store.forget({ sessions }, root);
}
