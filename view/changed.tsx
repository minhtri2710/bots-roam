// "What changed" on a job's row: its branch, files and lines, and a link to the diff in Pi's Changes pane.
import type { SessionId } from "@earendil-works/pi-roam/v1";
import { CodingApp } from "@earendil-works/pi-roam/v1/coding";
import { Vcs } from "@earendil-works/pi-roam/v1/vcs";
import { useAction, useHeld, useLinks, useMessages } from "@earendil-works/pi-roam/v1/web";
import { useConversationLocation, useNearestDefaults } from "@earendil-works/pi-roam/v1/web/sessions";
import { ChangesPaneToken } from "@earendil-works/pi-roam/v1/web/vcs";
import { useEffect, useState } from "react";
import type { Job } from "../contract.ts";
import { messages } from "../jobs/messages.ts";
import { type Changes, readChanges } from "./changes.ts";
import styles from "./view.module.css";

const NOTHING = [] as const;
const PIECE = ["~side", ChangesPaneToken.part] as const;
/** The files named under Details; the rest are in the diff. */
const NAMED = 20;

/** Nothing for who can't open its session, and once the job is closed. `open`: its Details are. */
export function Changed({ job, open }: { readonly job: Job; readonly open: boolean }) {
	const { session, state, hidden } = job;
	if (session === null || hidden || state === "closed") return null;
	return <ChangedIn job={job} open={open} session={session} />;
}

type Answer = { readonly changes: Changes } | { readonly error: string };

function ChangedIn({ job, session, open }: { readonly job: Job; readonly session: SessionId; readonly open: boolean }) {
	const { t } = useMessages(messages);
	const links = useLinks();
	const where = useConversationLocation(session, undefined);
	const defaults = useNearestDefaults(job.project);
	const hold = useHeld(Vcs, { session }, NOTHING);
	const held = hold.kind === "ready" ? hold.held : undefined;
	const { overlap } = useAction(held);
	const [answer, setAnswer] = useState<Answer>();
	const at = where.kind === "ready" ? where.chosen : null;
	const starts = defaults.kind === "ready" ? (defaults.defaults?.location ?? null) : undefined;
	const project = starts?.kind === "folder" ? starts.location : null;
	const isReady = held !== undefined && at !== null && starts !== undefined;
	const key = isReady ? JSON.stringify([at, project, job.changedAt, open]) : undefined;
	// Read again when the job or its folder changed, and when its Details are opened.
	useEffect(() => {
		if (key === undefined || held === undefined) return;
		let isOver = false;
		const [at, project] = JSON.parse(key);
		void overlap((ctx) => readChanges(held.plain, { at, project }, ctx)).then((result) => {
			if (isOver) return;
			if (result.kind === "done") setAnswer({ changes: result.value });
			else if (result.kind === "failed") setAnswer({ error: result.error });
		});
		return () => {
			isOver = true;
		};
	}, [key, held, overlap]);
	if (answer === undefined) return null;
	if ("error" in answer) return <p className={styles.quiet}>{t("changesUnread", answer.error)}</p>;
	const { changes } = answer;
	if (changes.kind === "none") return null;
	if (changes.kind !== "read")
		return <p className={styles.quiet}>{t(changes.kind === "shared" ? "changesShared" : "changesNoBase")}</p>;
	const { branch, files, folders, cut } = changes;
	const count = folders.reduce((sum, folder) => sum + folder.files, files.length);
	const sum = (of: "additions" | "deletions") => files.reduce((all, file) => all + file[of], 0);
	const names = [
		...files.map(({ path, additions, deletions, binary }) => (binary ? path : `${path} +${additions} −${deletions}`)),
		...folders.map(({ path, files }) => t("changedFolder", path, files)),
	];
	const isPart = cut || folders.length > 0;
	return (
		<>
			<p className={styles.text} data-job-changes="">
				{count === 0 ? (
					t("noChanges", branch)
				) : (
					<a
						className={styles.link}
						href={links.href(
							{ kind: "workspace", workspace: session },
							{ kind: "app", app: CodingApp, piece: PIECE },
						)}
					>
						{t("changed", branch, count, sum("additions"), sum("deletions"), isPart)}
					</a>
				)}
			</p>
			{open && count > 0 ? (
				<ul className={styles.list}>
					{names.slice(0, NAMED).map((name) => (
						<li className={styles.text} key={name}>
							{name}
						</li>
					))}
					{names.length > NAMED ? (
						<li className={styles.quiet}>{t("changedMore", names.length - NAMED)}</li>
					) : null}
				</ul>
			) : null}
		</>
	);
}
