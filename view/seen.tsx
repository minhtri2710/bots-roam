// Which of the jobs that failed the reader looked at: they opened its session, or its details in a list. A list that merely
// shows it doesn't count, nor what somebody else did. Kept as a preference of theirs, so on all their devices.
import { BACKGROUND_CONTEXT } from "@earendil-works/pi-roam/v1";
import { MyPreferences } from "@earendil-works/pi-roam/v1/preferences";
import { useHeld } from "@earendil-works/pi-roam/v1/web";
import { useRoute } from "@earendil-works/pi-roam/v1/web/kit";
import { usePreference } from "@earendil-works/pi-roam/v1/web/preferences";
import { useEffect, useEffectEvent } from "react";
import { type Job, JobsForMe } from "../contract.ts";
import { FAILURES_SEEN_MAX, FailuresSeen } from "../jobs/contract.ts";
import { jobKey } from "../notices/contract.ts";
import { useIsAtIt } from "../notices/hold.tsx";
import { isBroken } from "./state.ts";

const NOTHING = [] as const;
const JOBS = ["jobs"] as const;
/** What this page told: two looks in a row are both kept, though the first isn't back yet when the second is saved. */
const told = new Set<string>();

/** Undefined until read. `see`: the reader looks at these jobs now. */
export function useSeen() {
	const [keys, save] = usePreference(FailuresSeen);
	const isLoading = useHeld(MyPreferences, { key: FailuresSeen.name }, NOTHING).kind === "loading";
	const seen = isLoading ? undefined : new Set(keys);
	return {
		seen,
		see: (jobs: readonly Job[]) => {
			const fresh = seen === undefined ? [] : jobs.filter((job) => isBroken(job, seen)).map(jobKey);
			if (fresh.length === 0) return;
			// Unsaved, the job goes on as one nobody looked at, which the next look mends.
			for (const key of fresh) told.add(key);
			const all = [...new Set([...keys, ...told])].slice(-FAILURES_SEEN_MAX);
			void save(all, BACKGROUND_CONTEXT).catch(() => {});
		},
	};
}

/** On every page: a job whose session its reader has on screen while they are at it is looked at. */
export function SeesFailures() {
	const isThere = useIsAtIt();
	const route = useRoute();
	const at = route.kind === "target" || route.kind === "at" ? route.target.workspace : undefined;
	const hold = useHeld(JobsForMe, {}, JOBS);
	const { seen, see } = useSeen();
	const jobs = hold.kind === "ready" && isThere && at !== undefined ? hold.held.data.jobs : [];
	const shown = jobs.filter((job) => job.session === (at as string) && seen !== undefined && isBroken(job, seen));
	const tell = useEffectEvent(() => see(shown));
	const key = shown.map(jobKey).join();
	useEffect(() => {
		if (key !== "") tell();
	}, [key]);
	return null;
}
