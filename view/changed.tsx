// "What changed" on a job's row: its branch, with a link to the diff in Pi's Changes pane.
import type { SessionId } from "@earendil-works/pi-roam/v1";
import { CodingApp } from "@earendil-works/pi-roam/v1/coding";
import { useAction, useHeld, useLinks, useMessages } from "@earendil-works/pi-roam/v1/web";
import { useConversationLocation } from "@earendil-works/pi-roam/v1/web/sessions";
import { ChangesPaneToken } from "@earendil-works/pi-roam/v1/web/vcs";
import { useEffect, useState } from "react";
import { AsksForMe, type Job } from "../contract.ts";
import { type Changes, JobChanges } from "../jobs/contract.ts";
import { messages } from "../jobs/messages.ts";
import styles from "./view.module.css";

const NOTHING = [] as const;
const MARKS = ["marks"] as const;
const PIECE = ["~side", ChangesPaneToken.part] as const;

/** Nothing for who can't open its session, and once the job is closed. */
export function Changed({ job }: { readonly job: Job }) {
	const { session, state, hidden } = job;
	if (session === null || hidden || state === "closed") return null;
	return <ChangedIn job={job} session={session} />;
}

function ChangedIn({ job, session }: { readonly job: Job; readonly session: SessionId }) {
	const { t } = useMessages(messages);
	const links = useLinks();
	const where = useConversationLocation(session, undefined);
	const hold = useHeld(JobChanges, { job: job.id }, NOTHING);
	const held = hold.kind === "ready" ? hold.held : undefined;
	const { overlap } = useAction(held);
	const marked = useHeld(AsksForMe, {}, MARKS);
	const marks = marked.kind === "ready" ? marked.held.data.marks : undefined;
	const [read, setRead] = useState<{ readonly answer: Changes; readonly marks: string }>();
	const at = where.kind === "ready" ? where.chosen : null;
	const key = at === null ? undefined : JSON.stringify([at, job.changedAt]);
	// Read again when the job or its folder changed, or a session got a calendar's mark: it may be this one.
	useEffect(() => {
		if (key === undefined || held === undefined || marks === undefined) return;
		let isOver = false;
		void overlap((ctx) => held.plain.read({}, ctx)).then((result) => {
			if (isOver) return;
			if (result.kind === "done") setRead({ answer: result.value, marks });
			else if (result.kind === "failed") setRead({ answer: { kind: "unread" }, marks });
		});
		return () => {
			isOver = true;
		};
	}, [key, held, overlap, marks]);
	const answer = read?.marks === marks ? read?.answer : undefined;
	if (answer === undefined || answer.kind === "none") return null;
	if (answer.kind !== "branch")
		return <p className={styles.quiet}>{t(answer.kind === "apart" ? "changesApart" : "changesUnread")}</p>;
	const href = links.href({ kind: "workspace", workspace: session }, { kind: "app", app: CodingApp, piece: PIECE });
	return (
		<p className={styles.text} data-job-changes="">
			<a className={styles.link} href={href}>
				{t("changed", answer.branch)}
			</a>
		</p>
	);
}
