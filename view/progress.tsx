// Where a job at work stands, on its row: the last line its agent said.
import { useHeld, useMessages } from "@earendil-works/pi-roam/v1/web";
import { TimeAgo } from "@earendil-works/pi-roam/v1/web/sessions";
import type { Job } from "../contract.ts";
import { JobProgress } from "../jobs/contract.ts";
import { messages } from "./messages.ts";
import styles from "./view.module.css";

const PROGRESS = ["progress"] as const;

/** Nothing where nothing was said, and for who can't open its session. */
export function ProgressLine({ job }: { readonly job: Job }) {
	const isAtWork = (job.state === "running" && job.why === "none") || job.state === "waiting";
	return isAtWork && !job.hidden ? <Said job={job} /> : null;
}

function Said({ job }: { readonly job: Job }) {
	const { t } = useMessages(messages);
	const hold = useHeld(JobProgress, { job: job.id }, PROGRESS);
	const said = hold.kind === "ready" ? hold.held.data.progress : null;
	if (said === null) return null;
	return (
		<p className={styles.quiet} data-job-progress="">
			{t("jobProgress", said.text)} <TimeAgo at={said.at} />
		</p>
	);
}
