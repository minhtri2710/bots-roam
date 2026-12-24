// What waits for the reader across all projects: open requests, which are answered in their session or the Inbox, and jobs.
import { ErrorLine, useHeld, useMessages } from "@earendil-works/pi-roam/v1/web";
import { JobsForMe } from "../contract.ts";
import { JobRow } from "./jobs.tsx";
import { messages } from "./messages.ts";
import { InboxLink } from "./parts.tsx";
import styles from "./view.module.css";
import { useRequests } from "./waiting.tsx";

const JOBS = ["jobs"] as const;
const FEW = 5;

export function NeedsYou() {
	const { t } = useMessages(messages);
	const hold = useHeld(JobsForMe, {}, JOBS);
	const jobs = hold.kind === "ready" ? hold.held.data.jobs : [];
	const own = new Set<string>(jobs.flatMap(({ session }) => session ?? []));
	// A waiting job's own question is the job's row.
	const requests = useRequests().filter(({ conversation }) => !own.has(conversation?.session ?? ""));
	if (hold.kind === "failed") return <ErrorLine text={hold.error} />;
	if (jobs.length === 0 && requests.length === 0) return null;
	return (
		<section aria-label={t("needsYou")} className={styles.needs}>
			<h2 className={styles.sideTitle}>{t("needsYou")}</h2>
			<ul className={styles.list}>
				{requests.slice(0, FEW).map(({ request, conversation, description, place, workspace }) => (
					<li className={styles.job} key={request}>
						<InboxLink place={workspace} request={request} session={conversation?.session}>
							{description}
						</InboxLink>
						<p className={styles.quiet}>{t("requestIn", place.replace(/^Root › /, ""))}</p>
					</li>
				))}
				{requests.length > FEW ? (
					<li className={styles.job}>
						<InboxLink place={requests[0]!.workspace}>{t("moreRequests", requests.length - FEW)}</InboxLink>
					</li>
				) : null}
				{jobs.map((job) => (
					<JobRow job={job} key={job.id} linked name={job.projectName} />
				))}
			</ul>
		</section>
	);
}
