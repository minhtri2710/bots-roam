// A job at work that had nothing new for a while: the line on its row, and the form that tells people of it in the Inbox.
import { Button } from "@earendil-works/elanor-react";
import type { Static } from "@earendil-works/pi-roam/v1";
import { type RequestFormProps, useHeld, useMessages } from "@earendil-works/pi-roam/v1/web";
import type { Doing, Job, QuietRequest } from "../contract.ts";
import { JobQuiet } from "../jobs/contract.ts";
import { written } from "../src/words.ts";
import { Fact } from "./jobs.tsx";
import { messages, type Words } from "./messages.ts";
import { InboxLink } from "./parts.tsx";
import { Form } from "./requests.tsx";
import styles from "./view.module.css";

type QuietProps = RequestFormProps<Static<typeof QuietRequest.input>, Static<typeof QuietRequest.answer>>;
const QUIET = ["quiet"] as const;

const inWords = (doing: Doing, t: Words): string =>
	doing.kind === "lane"
		? t("doingLane", doing.ahead)
		: doing.kind === "tool"
			? t("doingTool", doing.name)
			: t("doingModel");

/** Nothing for a job that had something new of late, and for who can't open its session. */
export function QuietLine({ job }: { readonly job: Job }) {
	const { t } = useMessages(messages);
	const isAtWork = job.state === "running" && job.why === "none" && !job.hidden;
	const hold = useHeld(JobQuiet, isAtWork ? { job: job.id } : undefined, QUIET);
	const quiet = hold.kind === "ready" ? hold.held.data.quiet : null;
	if (quiet === null) return null;
	return (
		<p className={styles.quiet} data-job-quiet="">
			{t("nothingNew", quiet.minutes)} {inWords(quiet.doing, t)}{" "}
			{quiet.request !== null && job.canAct ? (
				<InboxLink place={job.project} request={quiet.request}>
					{t("openRequest")}
				</InboxLink>
			) : null}
		</p>
	);
}

export function QuietDescription({ input }: Pick<QuietProps, "input">) {
	const { t } = useMessages(messages);
	return t("quietRequest", input.project, input.minutes, written(input.title));
}

/** It goes by itself once the job has something new. To decline it is to keep waiting. */
export function QuietForm(form: QuietProps) {
	const { t } = useMessages(messages);
	const { input, pending, answer } = form;
	return (
		<Form
			acts={
				<Button disabled={pending} onClick={() => void answer({ choice: "stop" })}>
					{t("stopJob")}
				</Button>
			}
			declines={t("keepWaiting")}
			form={form}
		>
			<dl className={styles.facts}>
				<Fact name={t("jobTitle")} text={written(input.title)} />
				<Fact name={t("lastKnown")} text={inWords(input.doing, t)} />
				{input.said === "" ? null : <Fact name={t("agentSaid")} text={written(input.said)} />}
			</dl>
			<p className={styles.quiet}>{t("quietJobLine")}</p>
		</Form>
	);
}
