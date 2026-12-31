// What waits for the reader across all projects: open requests, which are answered in their session or the Inbox, and jobs.
import { Button } from "@earendil-works/elanor-react";
import type { RequestId } from "@earendil-works/pi-roam/v1";
import { ErrorLine, useHeld, useMessages } from "@earendil-works/pi-roam/v1/web";
import { useContext, useEffect, useLayoutEffect, useState } from "react";
import { type Job, JobsForMe } from "../contract.ts";
import { messages as doorMessages } from "../door/messages.ts";
import { jobKey, requestKey } from "../notices/contract.ts";
import { useSaw } from "../notices/hold.tsx";
import { JobRow } from "./jobs.tsx";
import { ListedJobs } from "./listed.ts";
import { messages } from "./messages.ts";
import { useOver } from "./over.tsx";
import { UnnamedLink } from "./parts.tsx";
import { useOrder, useStays, useSteady } from "./steady.ts";
import styles from "./view.module.css";
import { questionOf, useInboxUnread, useRequests } from "./waiting.tsx";

const JOBS = ["jobs"] as const;
const FEW = 5;

/** It only waits to be accepted. The others are stuck, and stand first. */
const isReady = ({ state, report }: Job) => state === "reported" && report?.outcome !== "blocked";

/** Inside `WaitingSessions`. The jobs of each kind the oldest first. */
export function useNeeds() {
	const { t } = useMessages(messages);
	const unread = useInboxUnread();
	const hold = useHeld(JobsForMe, {}, JOBS);
	const jobs = (hold.kind === "ready" ? hold.held.data.jobs : []).toSorted(
		(a, b) => Number(isReady(a)) - Number(isReady(b)) || a.changedAt - b.changedAt,
	);
	const all = useRequests();
	// The question a job waits for is the job's row.
	const questions = new Map(jobs.map((job) => [job.id, questionOf(job, all)]));
	const own = [...questions.values()];
	const requests = all.filter((one) => !own.includes(one));
	const errors = [...(hold.kind === "failed" ? [hold.error] : []), ...(unread ? [t("inboxUnread")] : [])];
	return {
		error: errors.length === 0 ? undefined : errors.join(" "),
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

/** Its first rows and those it has shown before, the rest with a press. `onAnswer`: opens a request. `onBack`: the form that sends a job back. `none`: what it says when nothing waits. */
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
	const { order, ...held } = useOrder([...requests.map(({ request }) => request), ...jobs.map(({ id }) => id)]);
	const { stays, shows, forget } = useStays();
	const places = order.filter((id, i) => all || i < FEW || stays(id));
	const { rows, heightOf, on } = useSteady(places, held);
	useLayoutEffect(() => shows(places));
	const shown = requests.filter(({ request }) => places.includes(request));
	const shownJobs = jobs.filter(({ id }) => places.includes(id));
	const isOpen = (id: string) => requests.some(({ request }) => request === id) || jobs.some((job) => job.id === id);
	const count = order.filter(isOpen).length;
	const more = count - shown.length - shownJobs.length;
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
		<div className={styles.asIs} {...on}>
			{error === undefined ? null : <ErrorLine text={error} />}
			<ul className={styles.list} ref={rows}>
				{places.map((id) => {
					const job = shownJobs.find((one) => one.id === id);
					if (job !== undefined)
						return (
							<JobRow
								job={job}
								key={id}
								linked
								name={job.projectName}
								onAnswer={onAnswer}
								onBack={onBack}
								question={questions.get(id)}
							/>
						);
					const one = shown.find(({ request }) => request === id);
					// It has gone: its place stays, so that no other row comes under a press.
					if (one === undefined) return <li aria-hidden="true" key={id} style={{ blockSize: heightOf(id) }} />;
					return (
						<li className={styles.job} key={id}>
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
						</li>
					);
				})}
			</ul>
			{more > 0 || (all && count > FEW) ? (
				<Button
					aria-expanded={all}
					hierarchy="tertiary"
					onClick={() => {
						if (all) forget();
						setAll(!all);
					}}
				>
					{all ? d("less") : d("more", more)}
				</Button>
			) : null}
		</div>
	);
}
