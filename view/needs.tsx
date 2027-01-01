// What waits for the reader across all projects: open requests, which are answered in their session or the Inbox, and jobs.
import { Button } from "@earendil-works/elanor-react";
import type { RequestId } from "@earendil-works/pi-roam/v1";
import { ErrorLine, useHeld, useMessages } from "@earendil-works/pi-roam/v1/web";
import { TimeAgo } from "@earendil-works/pi-roam/v1/web/sessions";
import { useContext, useEffect, useState } from "react";
import { type Job, JobsForMe } from "../contract.ts";
import { messages as doorMessages } from "../door/messages.ts";
import { jobKey, requestKey } from "../notices/contract.ts";
import { useSaw } from "../notices/hold.tsx";
import { JobRow } from "./jobs.tsx";
import { ListedJobs } from "./listed.ts";
import { messages } from "./messages.ts";
import { useOver } from "./over.tsx";
import { UnnamedLink } from "./parts.tsx";
import styles from "./view.module.css";
import { questionOf, useInboxPending, useInboxUnread, useRequests } from "./waiting.tsx";

const JOBS = ["jobs"] as const;
const FEW = 5;

/** Inside `WaitingSessions`. */
export function useNeeds() {
	const { t } = useMessages(messages);
	const unread = useInboxUnread();
	const isPending = useInboxPending();
	const hold = useHeld(JobsForMe, {}, JOBS);
	const jobs = hold.kind === "ready" ? hold.held.data.jobs : [];
	const all = useRequests();
	// The question a job waits for is the job's row.
	const questions = new Map(jobs.map((job) => [job.id, questionOf(job, all)]));
	const own = [...questions.values()];
	const requests = all.filter((one) => !own.includes(one));
	const errors = [...(hold.kind === "failed" ? [hold.error] : []), ...(unread ? [t("inboxUnread")] : [])];
	return {
		error: errors.length === 0 ? undefined : errors.join(" "),
		/** There may be some that aren't read yet. */
		isPending: isPending || hold.kind === "loading",
		jobs,
		requests,
		questions,
	};
}

export function NeedsYou() {
	const { t } = useMessages(messages);
	const needs = useNeeds();
	const over = useOver(needs.jobs);
	const isEmpty = needs.error === undefined && needs.jobs.length === 0 && needs.requests.length === 0;
	return (
		<div ref={over.at} tabIndex={-1}>
			{isEmpty ? null : (
				<section aria-label={t("needsYou")} className={styles.needs}>
					<h2 className={styles.sideTitle}>{t("needsYou")}</h2>
					<NeedsList {...needs} onAnswer={over.open} onBack={over.back} />
				</section>
			)}
			{over.sheet}
		</div>
	);
}

/** Its first rows, the rest with a press. `onAnswer`: opens a request. `onBack`: the form that sends a job back. `none`: what it says when nothing waits. */
export function NeedsList({
	error,
	jobs,
	requests,
	questions,
	onAnswer,
	onBack,
	none,
}: ReturnType<typeof useNeeds> & {
	readonly onAnswer: (request: RequestId) => void;
	readonly onBack: (job: Job) => void;
	readonly none?: string;
}) {
	const { t } = useMessages(messages);
	const { t: d } = useMessages(doorMessages);
	const [all, setAll] = useState(false);
	const count = requests.length + jobs.length;
	const shown = all ? requests : requests.slice(0, FEW);
	const shownJobs = all ? jobs : jobs.slice(0, FEW - shown.length);
	const [, setListed] = useContext(ListedJobs);
	const listed = shownJobs.map(({ id }) => id).join();
	useEffect(() => {
		setListed(listed === "" ? [] : listed.split(","));
		return () => setListed([]);
	}, [listed, setListed]);
	// What is folded away has not been seen: its notice still comes.
	useSaw([
		...[...shown, ...shownJobs.map(({ id }) => questions.get(id))].flatMap((one) =>
			one === undefined ? [] : requestKey(one.request),
		),
		...shownJobs.map(jobKey),
	]);
	if (error === undefined && jobs.length === 0 && requests.length === 0) return <p className={styles.quiet}>{none}</p>;
	return (
		<>
			{error === undefined ? null : <ErrorLine text={error} />}
			<ul className={styles.list}>
				{shown.map((one) => (
					<li className={styles.job} key={one.request}>
						{one.named ? (
							<>
								<button
									className={styles.ask}
									data-ask={one.request}
									onClick={() => onAnswer(one.request)}
									type="button"
								>
									{one.description}
								</button>
								<p className={styles.quiet}>{t("requestIn", one.place.replace(/^Root › /, ""))}</p>
							</>
						) : (
							<UnnamedLink ask={one} />
						)}
						<p className={styles.quiet} data-ask-since="">
							{t("waitsSince", one.raisedAt)} · <TimeAgo at={one.raisedAt} />
						</p>
					</li>
				))}
				{shownJobs.map((job) => (
					<JobRow
						job={job}
						key={job.id}
						linked
						name={job.projectName}
						onAnswer={onAnswer}
						onBack={onBack}
						question={questions.get(job.id)}
					/>
				))}
			</ul>
			{count > FEW ? (
				<Button aria-expanded={all} hierarchy="tertiary" onClick={() => setAll(!all)}>
					{all ? d("less") : d("more", count - FEW)}
				</Button>
			) : null}
		</>
	);
}
