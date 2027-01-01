// The forms of the requests, in Pi's Inbox: may a coordinator open a job, may a proposed text become a bot's, and may a
// coordinator's session make one call.
import { Button } from "@earendil-works/elanor-react";
import type { Static } from "@earendil-works/pi-roam/v1";
import { ErrorLine, type RequestFormProps, useMessages, useThing } from "@earendil-works/pi-roam/v1/web";
import { type ReactNode, useState } from "react";
import { WHY_PASSED_ON } from "../calendar/text.ts";
import {
	BotKind,
	CoordinatorKind,
	FIRST_JOB_SETTINGS,
	type JobRequest,
	type LeaveRequest,
	NO_STANDING,
	type ProfileRequest,
} from "../contract.ts";
import { type CallRequest, WHY_HELD, WHY_MANY } from "../gate/contract.ts";
import { messages as gateMessages } from "../gate/messages.ts";
import { startOf } from "../gate/shown.ts";
import { written } from "../src/words.ts";
import { Fact, mayInAdvance } from "./jobs.tsx";
import { messages } from "./messages.ts";
import { useSays } from "./says.tsx";
import { inWords, PickModel, useTerms } from "./terms.tsx";
import styles from "./view.module.css";

type JobProps = RequestFormProps<Static<typeof JobRequest.input>, Static<typeof JobRequest.answer>>;
type LeaveProps = RequestFormProps<Static<typeof LeaveRequest.input>, Static<typeof LeaveRequest.answer>>;
type CallProps = RequestFormProps<Static<typeof CallRequest.input>, Static<typeof CallRequest.answer>>;
type ProfileProps = RequestFormProps<Static<typeof ProfileRequest.input>, Static<typeof ProfileRequest.answer>>;

export function JobDescription({ input }: Pick<JobProps, "input">) {
	const { t } = useMessages(messages);
	return t("jobRequest", input.coordinator, input.project, written(input.title));
}

export function LeaveDescription({ input }: Pick<LeaveProps, "input">) {
	const { t } = useMessages(messages);
	return t("leaveRequest", input.project, written(input.title));
}

export function ProfileDescription({ input }: Pick<ProfileProps, "input">) {
	const { t } = useMessages(messages);
	return t("profileRequest", input.name);
}

export function CallDescription({ input }: Pick<CallProps, "input">) {
	const { t } = useMessages(messages);
	return t("callRequest", input.tool);
}

/** What a held call does, else the start of what it is called with: the yes is in the full view, beside the whole call. */
function CallStart({ input, session }: Pick<CallProps, "input" | "session">) {
	const { t } = useMessages(gateMessages);
	const { says } = useSays(input, session, true);
	const start = startOf(input.arguments);
	return (
		<div data-call-start="">
			{says ?? <p className={styles.text}>{start.text}</p>}
			{says !== null || start.isCut ? <p className={styles.quiet}>{t("onlyPart")}</p> : null}
		</div>
	);
}

/** The call whole, what it does in words where that is known, and a yes to it alone. */
export function CallForm(form: CallProps) {
	const { t } = useMessages(gateMessages);
	const { input, pending, answer, canAnswer, compact, session, why } = form;
	const { waits, says } = useSays(compact ? undefined : input, session);
	return (
		<Form
			acts={
				<Button disabled={pending || waits} onClick={() => void answer({})}>
					{t("allowOnce")}
				</Button>
			}
			brief={
				canAnswer && compact && (why === WHY_HELD || why === WHY_MANY) ? (
					<CallStart input={input} session={session} />
				) : null
			}
			declines={t("decline")}
			form={form}
		>
			{says}
			<dl className={styles.facts}>
				<Fact name={t("callTool")} text={input.tool} />
				<Fact name={t("callArguments")} text={input.arguments} />
			</dl>
			<p className={styles.quiet}>{t("callRequestLine")}</p>
		</Form>
	);
}

const JOBS = ["jobs"] as const;
// Read apart, as who may answer may still not follow the bot.
const STANDS = ["standing", "jobSettings"] as const;
const NO_RULES = { standing: NO_STANDING, jobSettings: FIRST_JOB_SETTINGS };

export function JobForm(form: JobProps) {
	const { t } = useMessages(messages);
	const { input, pending, answer, canAnswer, why } = form;
	const hold = useThing(BotKind, input.workspace, canAnswer ? input.bot : undefined, JOBS);
	const stands = useThing(BotKind, input.workspace, canAnswer ? input.bot : undefined, STANDS);
	// Both are read each time: Pi warns of what a page asks for and doesn't read.
	const { standing, jobSettings } = stands.kind === "ready" ? stands.held.data : NO_RULES;
	// Nothing of it holds for a job of a session with a calendar's mark.
	const may = jobSettings.mode === "on" && !why.includes(WHY_PASSED_ON) ? mayInAdvance(standing, t) : undefined;
	const terms = useTerms(canAnswer ? input.job : undefined);
	const needs = terms.kind === "ready" ? terms.held.data.terms?.needs : undefined;
	const [picking, setPicking] = useState(false);
	const mayApprove = !pending && !picking && needs !== undefined;
	const job = hold.kind === "ready" ? hold.held.data.jobs.find(({ id }) => id === input.job) : undefined;
	// A dropped job's request can't be withdrawn: it stays open, and approving it opens nothing.
	const stale = hold.kind === "ready" && job?.state !== "asked";
	return (
		<Form
			acts={
				<>
					<Button
						disabled={!mayApprove || stale}
						hierarchy="secondary"
						onClick={() => void answer({ choice: "always" })}
					>
						{t("approveAlways")}
					</Button>
					<Button disabled={!mayApprove || stale} onClick={() => void answer({ choice: "approve" })}>
						{t("approve")}
					</Button>
				</>
			}
			form={form}
		>
			<dl className={styles.facts}>
				<Fact name={t("goal")} text={written(input.goal)} />
				<Fact name={t("doneWhen")} text={written(input.doneWhen)} />
			</dl>
			{stale ? (
				<ErrorLine text={t("jobStale")} />
			) : (
				<>
					{canAnswer && job?.session == null ? (
						<PickModel job={input.job} onPending={setPicking} workspace={input.workspace} />
					) : null}
					{terms.kind === "failed" ? <ErrorLine text={terms.error} /> : null}
					{needs === undefined || needs.length === 0 ? null : <p>{t("jobNeedsLine", inWords(needs, t))}</p>}
					<p>{t("jobAllowsLine")}</p>
					{may === undefined ? null : <p>{t("jobMayLine", may)}</p>}
					<p className={styles.quiet}>{t("jobRequestLine", input.project)}</p>
				</>
			)}
		</Form>
	);
}

/**
 * One yes to all the job asks for. Bots closes the request once the job is over or somebody allowed it on its row; one that
 * an older version raised stays, and says so.
 */
export function LeaveForm(form: LeaveProps) {
	const { t } = useMessages(messages);
	const { input, pending, refreshing, answer, canAnswer, request } = form;
	const terms = useTerms(canAnswer ? input.job : undefined);
	const now = terms.kind === "ready" ? terms.held.data.terms : undefined;
	const hold = useThing(BotKind, input.workspace, canAnswer ? input.bot : undefined, JOBS);
	const job = hold.kind === "ready" ? hold.held.data.jobs.find(({ id }) => id === input.job) : undefined;
	const mayAnswer = now != null && now.request === request;
	// Raised just now, and the job doesn't name it yet.
	const isComing =
		now != null &&
		now.request === null &&
		input.needs.every((kind) => now.asks.includes(kind)) &&
		(hold.kind !== "ready" || job?.state === "running" || job?.state === "waiting");
	// The job takes an answer before this page hears that it was sent.
	const stale = now != null && !mayAnswer && !isComing && !pending && !refreshing;
	return (
		<Form
			acts={
				<Button disabled={pending || !mayAnswer} onClick={() => void answer({})}>
					{t("allowJob")}
				</Button>
			}
			form={form}
		>
			<dl className={styles.facts}>
				<Fact name={t("jobTitle")} text={written(input.title)} />
				<Fact name={t("goal")} text={written(input.goal)} />
				<Fact name={t("leaveAsks")} text={inWords(input.needs, t)} />
			</dl>
			{terms.kind === "failed" ? <ErrorLine text={terms.error} /> : null}
			{stale || now === null ? (
				<ErrorLine text={t(stale ? "leaveStale" : "notYours")} />
			) : (
				<p className={styles.quiet}>{t("leaveLine")}</p>
			)}
		</Form>
	);
}

// Read apart: who may answer may still not follow the bot.
const PROFILE = ["profile"] as const;
const PROPOSAL = ["proposal"] as const;

export function ProfileForm(form: ProfileProps) {
	const { t } = useMessages(messages);
	const { input, pending, answer, canAnswer } = form;
	const { thing, workspace, now, next } = input;
	const bot = canAnswer && thing.kind === "bot" ? thing.id : undefined;
	const coordinator = canAnswer && thing.kind === "coordinator" ? thing.id : undefined;
	const profiles = [
		useThing(BotKind, workspace, bot, PROFILE),
		useThing(CoordinatorKind, workspace, coordinator, PROFILE),
	];
	const proposals = [
		useThing(BotKind, workspace, bot, PROPOSAL),
		useThing(CoordinatorKind, workspace, coordinator, PROPOSAL),
	];
	const stale =
		profiles.some(
			(hold) =>
				hold.kind === "ready" &&
				(hold.held.data.profile.role !== now.role || hold.held.data.profile.soul !== now.soul),
		) || proposals.some((hold) => hold.kind === "ready" && hold.held.data.proposal?.id !== input.proposal);
	return (
		<Form
			acts={
				<Button disabled={pending || stale} onClick={() => void answer({})}>
					{t("apply")}
				</Button>
			}
			form={form}
		>
			{(["role", "soul"] as const).map((field) =>
				now[field] === next[field] ? null : (
					<section aria-label={t(field)} className={styles.compare} key={field}>
						<Fact name={t("fieldNow", t(field))} text={written(now[field]) || t("empty")} />
						<Fact name={t("fieldNext", t(field))} text={written(next[field]) || t("empty")} />
					</section>
				),
			)}
			{stale ? <ErrorLine text={t("proposalStale")} /> : null}
		</Form>
	);
}

/** What is asked and its buttons, while it can be answered; in a transcript's card only the way to it. */
export function Form({
	form,
	acts,
	brief,
	declines,
	children,
}: {
	form: Pick<JobProps, "compact" | "pending" | "refreshing" | "failed" | "canAnswer" | "decline" | "openSheet">;
	acts: ReactNode;
	/** What the card in the chat shows, where the full view has `children`. */
	brief?: ReactNode;
	/** What declining is called, where it isn't Decline. */
	declines?: string;
	children: ReactNode;
}) {
	const { t } = useMessages(messages);
	const { compact, pending, refreshing, failed, canAnswer, decline, openSheet } = form;
	return (
		<div className={styles.request} data-refreshing={refreshing || undefined} inert={pending}>
			{compact ? brief : children}
			{failed ? <ErrorLine text={t("answerFailed")} /> : null}
			{canAnswer || refreshing ? (
				<div className={styles.ends}>
					<Button disabled={pending} hierarchy="tertiary" onClick={() => void decline()}>
						{declines ?? t("decline")}
					</Button>
					{compact ? <Button onClick={openSheet}>{t("lookAtIt")}</Button> : acts}
				</div>
			) : null}
		</div>
	);
}
