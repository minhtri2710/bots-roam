// "Send back" on a reported job: a note, sent into its session as the person's own message, and under Details the reports that
// were sent back before.
import { Button, ControlAndLabel, TextArea } from "@earendil-works/elanor-react";
import type { EpochMs } from "@earendil-works/pi-roam/v1";
import {
	ErrorLine,
	plugin,
	SheetFrame,
	useAction,
	useHeld,
	useMessages,
	usePageSlot,
} from "@earendil-works/pi-roam/v1/web";
import type { Job } from "../contract.ts";
import { BACK_NOTE_MAX, isBackUnsent, JobBack } from "../jobs/contract.ts";
import { messages } from "../jobs/messages.ts";
import { botsPlugin } from "../plugin.ts";
import { messages as viewMessages } from "./messages.ts";
import styles from "./view.module.css";

const NOTHING = [] as const;
const EARLIER = ["earlier"] as const;
/** A note neither sent nor cancelled, by job and report: the coordinator's key closes the sheet under it with the form. */
const BackNotes = plugin(botsPlugin.name).pageSlot<string>("back-note", { initial: "" });

/** Nothing for who may not send it back. `onBack` opens the form, see `useOver`. */
export function SendBack({ job, onBack }: { readonly job: Job; readonly onBack: (job: Job) => void }) {
	const { t } = useMessages(messages);
	if (job.state !== "reported" || !job.canAct || job.hidden) return null;
	return (
		<Button data-back={job.id} hierarchy="secondary" onClick={() => onBack(job)}>
			{t("sendBack")}
		</Button>
	);
}

/** `reportedAt`: the report the person opened this on, not one that came since. `title`: none where they don't see the job now. */
export function BackForm({
	job,
	reportedAt,
	title,
	onSent,
	onClose,
}: {
	readonly job: string;
	readonly reportedAt: EpochMs;
	readonly title: string | undefined;
	readonly onSent: () => void;
	readonly onClose: () => void;
}) {
	const { t } = useMessages(messages);
	const hold = useHeld(JobBack, { job }, NOTHING);
	const held = hold.kind === "ready" ? hold.held : undefined;
	const action = useAction(held);
	const [note, setNote] = usePageSlot(BackNotes, `${job}:${reportedAt}`);
	const close = () => {
		setNote("");
		onClose();
	};
	const send = async () => {
		if (held === undefined) return;
		if ((await action.run((ctx) => held.plain.send({ reportedAt, note: note.trim() }, ctx))).kind !== "done") return;
		setNote("");
		onSent();
	};
	return (
		<SheetFrame onClose={close} title={title === undefined ? t("backTitleGone") : t("backTitle", title)}>
			<form
				className={styles.form}
				onSubmit={(event) => {
					event.preventDefault();
					void send();
				}}
			>
				<p className={styles.quiet}>{t("backText")}</p>
				<ControlAndLabel label={t("backNote")}>
					<TextArea maxLength={BACK_NOTE_MAX} onValueChange={setNote} required rows={4} value={note} />
				</ControlAndLabel>
				{hold.kind === "failed" ? <ErrorLine text={hold.error} /> : null}
				{action.error === undefined ? null : <ErrorLine text={action.error} />}
				<div className={styles.ends}>
					<Button hierarchy="secondary" onClick={close}>
						{t("cancel")}
					</Button>
					<Button
						disabled={held === undefined || note.trim() === ""}
						hierarchy="primary"
						pending={action.pending}
						type="submit"
					>
						{t("sendBack")}
					</Button>
				</div>
			</form>
		</SheetFrame>
	);
}

/** Said of a job that ended before the note could be sent. */
export function BackUnsent({ job }: { readonly job: Job }) {
	const { t } = useMessages(messages);
	return isBackUnsent(job) ? <p className={styles.quiet}>{t("backUnsent")}</p> : null;
}

/** The reports of the job that were sent back, the last one first; only the note where the report isn't for the reader. */
export function EarlierReports({ job }: { readonly job: string }) {
	const { t } = useMessages(messages);
	const { t: view } = useMessages(viewMessages);
	const hold = useHeld(JobBack, { job }, EARLIER);
	if (hold.kind === "failed") return <ErrorLine text={hold.error} />;
	if (hold.kind !== "ready") return null;
	return hold.held.data.earlier.map(({ report, reportedAt, note, name, at, isUnsent }) => (
		<div className={styles.said} data-earlier={reportedAt} key={reportedAt}>
			{report === null ? null : (
				<>
					<p className={styles.label}>{t("earlier", name, view("when", at))}</p>
					<p className={styles.text}>{report.summary}</p>
				</>
			)}
			{report === null || report.evidence === "" ? null : (
				<>
					<p className={styles.label}>{view("evidence")}</p>
					<p className={styles.text}>{report.evidence}</p>
				</>
			)}
			<p className={styles.label}>{t(isUnsent ? "backNotSent" : "backWrote")}</p>
			<p className={styles.text}>{note}</p>
		</div>
	));
}
