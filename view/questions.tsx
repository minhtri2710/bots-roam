// What a job's agent asked its coordinator: on its row with who has it or who answered, and the form of one a person is asked.
import type { Static } from "@earendil-works/pi-roam/v1";
import { ErrorLine, type RequestFormProps, useHeld, useMessages } from "@earendil-works/pi-roam/v1/web";
import { TimeAgo } from "@earendil-works/pi-roam/v1/web/sessions";
import type { Job, QuestionRequest } from "../contract.ts";
import { JobQuestions, type QuestionSeen } from "../jobs/contract.ts";
import { AnswerForm } from "../looks/ask.tsx";
import { written } from "../src/words.ts";
import { Fact } from "./jobs.tsx";
import { messages } from "./messages.ts";
import { InboxLink } from "./parts.tsx";
import styles from "./view.module.css";

type QuestionProps = RequestFormProps<Static<typeof QuestionRequest.input>, Static<typeof QuestionRequest.answer>>;
const QUESTIONS = ["questions"] as const;
const BOTH = ["questions", "waiting"] as const;

/** The open ones; with `open` all, each with its answer and whose that is. Nothing for who can't open the job's session. */
export function QuestionsLine({ job, open }: { readonly job: Job; readonly open: boolean }) {
	// A closed job has no open ones.
	const isShown = !job.hidden && (open || job.state !== "closed");
	const hold = useHeld(JobQuestions, isShown ? { job: job.id } : undefined, QUESTIONS);
	const all = hold.kind === "ready" ? hold.held.data.questions : [];
	const isWaiting = ({ state }: QuestionSeen) => state === "coordinator" || state === "person";
	return all
		.filter((one) => open || isWaiting(one))
		.map((one) => <Question job={job} key={one.number} one={one} open={open} />);
}

const HAS = {
	coordinator: "questionAtCoordinator",
	person: "questionAtPerson",
	answered: "questionAsked",
	unanswered: "questionUnanswered",
	over: "questionOver",
} as const;

function Question({ job, one, open }: { readonly job: Job; readonly one: QuestionSeen; readonly open: boolean }) {
	const { t } = useMessages(messages);
	const { number, question, state, request, answer, at } = one;
	return (
		<div className={styles.said} data-job-question={number}>
			<p className={styles.label}>
				{t(HAS[state])} <TimeAgo at={at} />
			</p>
			<p className={open ? styles.text : styles.clamped}>{written(question)}</p>
			{answer === null ? null : (
				<>
					<p className={styles.label}>
						{t(answer.by === "coordinator" ? "answeredByCoordinator" : "answeredByPerson", answer.name)}
					</p>
					<p className={styles.text}>{written(answer.text)}</p>
				</>
			)}
			{state === "person" && request !== null ? (
				<InboxLink place={job.project} request={request}>
					{t("openRequest")}
				</InboxLink>
			) : null}
		</div>
	);
}

export function QuestionDescription({ input }: Pick<QuestionProps, "input">) {
	const { t } = useMessages(messages);
	return t("questionRequest", input.project, written(input.title), written(input.question));
}

/** Bots closes the request once the job is over; one that an older version raised stays, and says so. */
export function QuestionForm(form: QuestionProps) {
	const { t } = useMessages(messages);
	const { input, canAnswer, pending, refreshing, request } = form;
	const hold = useHeld(JobQuestions, canAnswer ? { job: input.job } : undefined, BOTH);
	const now = hold.kind === "ready" ? hold.held.data : undefined;
	const mayAnswer = now?.waiting?.includes(request) === true;
	// Raised just now, and the job doesn't name it yet.
	const isComing = now?.questions.some(
		(one) => one.state === "person" && one.request === null && one.question === input.question,
	);
	// The job takes an answer before this page hears that it was sent.
	const stale = now?.waiting != null && !mayAnswer && !isComing && !pending && !refreshing;
	return (
		<AnswerForm
			choices={input.choices}
			declines={t("noAnswer")}
			form={form}
			isOff={!mayAnswer}
			line={t("questionLine")}
		>
			<p className={styles.text}>{written(input.question)}</p>
			<dl className={styles.facts}>
				<Fact name={t("jobTitle")} text={written(input.title)} />
				{input.advice === "" ? null : <Fact name={t("questionAdvice")} text={written(input.advice)} />}
			</dl>
			{hold.kind === "failed" ? <ErrorLine text={hold.error} /> : null}
			{stale ? <ErrorLine text={t("questionStale")} /> : null}
			{now?.waiting === null ? <ErrorLine text={t("notYours")} /> : null}
		</AnswerForm>
	);
}
