// What waits for the reader across all projects: open requests, which are answered in their session or the Inbox, and jobs.
import { ErrorLine, useHeld, useMessages } from "@earendil-works/pi-roam/v1/web";
import { JobsForMe, ProfileRequest } from "../contract.ts";
import { jobKey, requestKey } from "../notices/contract.ts";
import { useSaw } from "../notices/hold.tsx";
import { JobRow } from "./jobs.tsx";
import { messages } from "./messages.ts";
import { InboxLink } from "./parts.tsx";
import styles from "./view.module.css";
import { useInboxUnread, useRequests } from "./waiting.tsx";

const JOBS = ["jobs"] as const;
const FEW = 5;

/** Inside `WaitingSessions`. */
export function useNeeds() {
	const { t } = useMessages(messages);
	const unread = useInboxUnread();
	const hold = useHeld(JobsForMe, {}, JOBS);
	const jobs = hold.kind === "ready" ? hold.held.data.jobs : [];
	const all = useRequests();
	// The question a job waits for is the job's row: the first its session asked. No job waits for its proposals.
	const own = jobs
		.filter(({ state }) => state === "waiting")
		.map(({ session }) =>
			all.findLast(({ type, conversation }) => conversation?.session === session && type !== ProfileRequest.name),
		);
	const requests = all.filter((one) => !own.includes(one));
	const seen = [...requests.slice(0, FEW), ...own].flatMap((one) =>
		one === undefined ? [] : requestKey(one.request),
	);
	const errors = [...(hold.kind === "failed" ? [hold.error] : []), ...(unread ? [t("inboxUnread")] : [])];
	return {
		error: errors.length === 0 ? undefined : errors.join(" "),
		jobs,
		requests,
		seen: [...seen, ...jobs.map(jobKey)],
	};
}

export function NeedsYou() {
	const { t } = useMessages(messages);
	const needs = useNeeds();
	if (needs.error === undefined && needs.jobs.length === 0 && needs.requests.length === 0) return null;
	return (
		<section aria-label={t("needsYou")} className={styles.needs}>
			<h2 className={styles.sideTitle}>{t("needsYou")}</h2>
			<NeedsList {...needs} />
		</section>
	);
}

/** `none`: what it says when nothing waits. */
export function NeedsList({
	error,
	jobs,
	requests,
	seen,
	none,
}: ReturnType<typeof useNeeds> & { readonly none?: string }) {
	const { t } = useMessages(messages);
	useSaw(seen);
	if (error === undefined && jobs.length === 0 && requests.length === 0) return <p className={styles.quiet}>{none}</p>;
	return (
		<>
			{error === undefined ? null : <ErrorLine text={error} />}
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
		</>
	);
}
