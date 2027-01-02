// Jobs coordinators opened: each with its state, its agent's report and what a person may do, and a project's rule for them.
import { Button } from "@earendil-works/elanor-react";
import type { PersonId, RequestId } from "@earendil-works/pi-roam/v1";
import { CodingApp } from "@earendil-works/pi-roam/v1/coding";
import {
	ConfirmSheet,
	ErrorLine,
	PickRow,
	RowHeading,
	RowList,
	RowNote,
	SwitchRow,
	useAction,
	useLinks,
	useMe,
	useMessages,
	useNarrowViewport,
	useSheet,
	useThing,
} from "@earendil-works/pi-roam/v1/web";
import { TimeAgo } from "@earendil-works/pi-roam/v1/web/sessions";
import { useContext, useState } from "react";
import {
	type Ask,
	BotKind,
	BotsApp,
	BRAKE_JOBS,
	JOB_MODES,
	type Job,
	STANDING,
	STANDING_RULES,
	type Standing,
} from "../contract.ts";
import { Few } from "../door/fold.tsx";
import { BACK_UNSENT, isBackUnsent, MAY_RUN, ONLY_THERE } from "../jobs/contract.ts";
import { Changed } from "./changed.tsx";
import { type BotHeld, isStopping } from "./data.ts";
import { ListedJobs } from "./listed.ts";
import { messages, type Words } from "./messages.ts";
import { useOver } from "./over.tsx";
import { InboxLink, Part, UnnamedLink, type Unready, Waiting } from "./parts.tsx";
import { ProgressLine } from "./progress.tsx";
import { QuestionsLine } from "./questions.tsx";
import { QuietLine } from "./quiet.tsx";
import { useSeen } from "./seen.tsx";
import { BackUnsent, EarlierReports, SendBack } from "./sendback.tsx";
import { TermsLine } from "./terms.tsx";
import styles from "./view.module.css";
import { questionOf, useRequests } from "./waiting.tsx";

const MODE = { ask: "jobsAsk", on: "jobsOn", off: "jobsOff" } as const;
const RULE = {
	push: "mayPush",
	pullRequest: "mayPullRequest",
	merge: "mayMerge",
	cleanUp: "mayCleanUp",
	unattended: "mayUnattended",
} as const;
const STATE = {
	asked: "jobAsked",
	opening: "jobOpening",
	running: "jobRunning",
	waiting: "jobWaiting",
	failed: "jobFailed",
	stopped: "jobStopped",
} as const;
const WHY = {
	"no-report": "whyNoReport",
	"run-stopped": "whyRunStopped",
	"run-failed": "whyRunFailed",
	declined: "whyDeclined",
	expired: "whyExpired",
	gone: "whyGone",
	"let-go": "whyLetGo",
	paused: "whyPaused",
	off: "whyOff",
	full: "whyFull",
	"not-made": "whyNotMade",
} as const;

/** `me`: the reader, undefined until known. */
function stateOfJob(job: Job, t: Words, me: PersonId | undefined): string {
	const { state, report, closed } = job;
	if (isStopping(job)) return t("jobStopping");
	if (state === "closed") {
		const isAccepted = closed?.outcome === "accepted";
		// Who closed one whose session the reader can't open isn't for them; the plugin's own closing is nobody's.
		if (closed === null || job.hidden || closed.by.kind === "plugin" || me === undefined)
			return t(isAccepted ? "jobAccepted" : "jobDropped");
		const who = closed.by.kind === "agent" ? "agent" : closed.by.person === me ? "you" : "person";
		return t(isAccepted ? "jobAcceptedBy" : "jobDroppedBy", who);
	}
	if (state === "reported") return t(report?.outcome === "blocked" ? "jobBlocked" : "jobReported");
	return t(STATE[state]);
}

/** The jobs of one bot or coordinator, the closed ones folded. `names`: which name each row adds to its own. */
export function JobsPart({
	hold,
	names,
	held,
	title,
}: {
	title?: string;
	hold: Unready | { readonly kind: "ready"; readonly held: { readonly data: { readonly jobs: readonly Job[] } } };
	names: "project" | "coordinator";
	held?: BotHeld;
}) {
	const { t } = useMessages(messages);
	const [showsClosed, setShowsClosed] = useState(false);
	const requests = useRequests();
	const jobs = hold.kind === "ready" ? hold.held.data.jobs : [];
	const over = useOver(jobs);
	const [listed] = useContext(ListedJobs);
	// A phone shows the page without that list.
	const narrow = useNarrowViewport();
	const all = jobs.filter(({ state }) => state !== "closed");
	const open = narrow ? all : all.filter(({ id }) => !listed.includes(id));
	const others = all.length - open.length;
	const closed = jobs.filter(({ state }) => state === "closed");
	const list = (rows: readonly Job[]) => (
		<Few>
			{rows.map((job) => (
				<JobRow
					job={job}
					key={job.id}
					name={names === "project" ? job.projectName : job.coordinatorName || t("aCoordinator")}
					onAnswer={over.open}
					onBack={over.back}
					question={questionOf(job, requests)}
				/>
			))}
		</Few>
	);
	return (
		<Part line={t(names === "project" ? "jobsLineCoordinator" : "jobsLine")} title={title ?? t("jobs")}>
			{held === undefined ? null : <JobRules held={held} />}
			{hold.kind !== "ready" ? (
				<Waiting hold={hold} />
			) : all.length === 0 ? (
				<p>{t("noJobs")}</p>
			) : open.length === 0 ? null : (
				<div className={styles.part} ref={over.at} tabIndex={-1}>
					{list(open)}
				</div>
			)}
			{others === 0 ? null : <p className={styles.quiet}>{t("jobsUnderNeeds", others)}</p>}
			{closed.length === 0 ? null : (
				<div>
					<Button aria-expanded={showsClosed} hierarchy="tertiary" onClick={() => setShowsClosed(!showsClosed)}>
						{t("closedJobs", closed.length)}
					</Button>
					{showsClosed ? list(closed) : null}
				</div>
			)}
			{over.sheet}
		</Part>
	);
}

/** What a job may do by what is allowed in advance, in words; undefined: nothing. */
export function mayInAdvance(standing: Standing, t: Words): string | undefined {
	const may = STANDING.filter((kind) => standing[kind] !== null).map((kind) => t(RULE[kind]));
	return may.length === 0 ? undefined : may.join("; ");
}

function JobRules({ held }: { readonly held: BotHeld }) {
	const { t } = useMessages(messages);
	const { standing } = held.data;
	const allow = held.can.edit?.setStanding;
	const action = useAction(held);
	const { mode, max } = held.data.jobSettings;
	const set = held.can.edit?.setJobs;
	const save = set && ((next: Parameters<typeof set>[0]) => void action.run((ctx) => set(next, ctx)));
	return (
		<>
			<RowList>
				<PickRow
					label={t("jobsMode")}
					options={JOB_MODES.map((value) => ({ value, label: t(MODE[value]) }))}
					presentation="dropdown"
					value={mode}
					{...(save && { onPick: (value: typeof mode) => save({ mode: value, max }) })}
				/>
			</RowList>
			{mode !== "on" ? null : (
				<>
					<RowHeading>{t("inAdvance")}</RowHeading>
					<RowList>
						{STANDING_RULES.map((rule) => {
							const grant = standing[rule];
							const line = rule === "unattended" ? t("mayUnattendedLine", BRAKE_JOBS) : undefined;
							const by = grant === null ? undefined : t("allowedBy", grant.name, grant.at);
							const description = [line, by].filter((one) => one !== undefined).join(" ");
							return (
								<SwitchRow
									checked={grant !== null}
									disabled={action.pending}
									key={rule}
									label={<span className={styles.whole}>{t(RULE[rule])}</span>}
									{...(description !== "" && { description })}
									{...(allow && {
										onChange: (on: boolean) => void action.run((ctx) => allow({ rule, on }, ctx)),
									})}
								/>
							);
						})}
					</RowList>
					<RowNote>{t("inAdvanceLine")}</RowNote>
				</>
			)}
			{action.error === undefined ? null : <ErrorLine text={action.error} />}
		</>
	);
}

const NOTHING = [] as const;
const DONE = ["reported", "failed", "stopped"];

/**
 * `linked`: its title leads to its session, without one to its project's bot. `question`: what its session waits for,
 * answered with `onAnswer`. `onBack`: opens the form that sends it back.
 */
export function JobRow({
	job,
	name,
	linked = false,
	question,
	onAnswer,
	onBack,
}: {
	job: Job;
	name: string;
	linked?: boolean;
	question?: Ask | undefined;
	onAnswer: (request: RequestId) => void;
	onBack: (job: Job) => void;
}) {
	const { t } = useMessages(messages);
	const me = useMe();
	const links = useLinks();
	const sheet = useSheet();
	const [open, setOpen] = useState(false);
	const { see } = useSeen();
	const { state, report, session } = job;
	const live = state !== "closed" && job.canAct;
	const hold = useThing(BotKind, job.project, live ? job.bot : undefined, NOTHING);
	const held = hold.kind === "ready" ? hold.held : undefined;
	const action = useAction(held);
	const edit = held?.can.edit;
	const stopping = isStopping(job);
	// The row says that one by itself.
	const detail = job.detail.replace(MAY_RUN, "").replace(BACK_UNSENT, "").replace(ONLY_THERE, t("onlyThere")).trim();
	const why = stopping
		? detail === ""
			? undefined
			: t("whyStillWorks", detail)
		: job.why === "none"
			? undefined
			: t(WHY[job.why]);
	const requests = useRequests();
	const asks = state === "asked" ? requests.find(({ request }) => request === job.request) : question;
	const unproven = state === "failed" || state === "stopped";
	const reason = state === "failed" && !stopping ? detail : "";
	const changed = t("when", job.changedAt);
	const toSession =
		session === null || job.hidden
			? undefined
			: links.href({ kind: "workspace", workspace: session }, { kind: "app", app: CodingApp });
	const toBot = links.href({ kind: "workspace", workspace: job.project }, { kind: "app", app: BotsApp });
	const openSession = toSession !== undefined && (
		<a className={unproven ? styles.framed : styles.link} href={toSession}>
			{t("openSession")}
		</a>
	);
	return (
		<li className={styles.job} data-bot-job={job.id}>
			<p className={styles.text}>{linked ? <a href={toSession ?? toBot}>{job.title}</a> : job.title}</p>
			<p className={styles.quiet}>
				{`${stateOfJob(job, t, me?.kind === "person" ? me.person : undefined)} · ${name} · `}
				<span title={changed}>
					<TimeAgo aria-hidden="true" at={job.changedAt} />
					<span className={styles.unseen}>{changed}</span>
				</span>
			</p>
			{why === undefined ? null : (
				<p className={open ? styles.quiet : `${styles.quiet} ${styles.clamped}`}>
					{why}
					{reason === "" ? null : <span className={styles.text}> {reason}</span>}
				</p>
			)}
			{job.detail.includes(MAY_RUN) ? <p className={styles.quiet}>{t("mayRun")}</p> : null}
			{job.hidden ? <p className={styles.quiet}>{t("jobHidden")}</p> : null}
			<ProgressLine job={job} />
			<QuietLine job={job} />
			{state === "closed" ? null : <TermsLine job={job} open={open} />}
			<QuestionsLine job={job} open={open} />
			<Changed job={job} />
			<BackUnsent job={job} />
			{report === null ? null : (
				<div className={styles.said}>
					<p className={styles.label}>{t(report.outcome === "none" ? "lastAnswer" : "agentReport")}</p>
					<p className={open ? styles.text : styles.clamped}>
						{report.summary === ONLY_THERE ? (
							<a className={styles.link} href={toSession}>
								{t(live && DONE.includes(state) ? "readThere" : "onlyThere")}
							</a>
						) : (
							report.summary
						)}
					</p>
				</div>
			)}
			{open ? (
				<dl className={styles.facts}>
					{report === null || report.evidence === "" ? null : <Fact name={t("evidence")} text={report.evidence} />}
					{detail === "" || reason !== "" || stopping ? null : <Fact name={t("jobDetail")} text={detail} />}
					<Fact name={t("goal")} text={job.goal} />
					<Fact name={t("doneWhen")} text={job.doneWhen} />
					{job.closed === null || job.closed.note === "" ? null : (
						<Fact name={t("jobNote")} text={job.closed.note} />
					)}
				</dl>
			) : null}
			{open && (!job.hidden || isBackUnsent(job)) ? <EarlierReports job={job.id} /> : null}
			<div className={styles.jobActs}>
				{live && asks?.named ? (
					<Button data-ask={asks.request} hierarchy="tertiary" onClick={() => onAnswer(asks.request)}>
						{t("answerRequest")}
					</Button>
				) : null}
				{live && state === "asked" && job.request !== null && !asks?.named ? (
					<InboxLink place={job.project} request={job.request}>
						{t("openRequest")}
					</InboxLink>
				) : null}
				{live && state === "waiting" && asks?.named === false ? <UnnamedLink ask={asks} /> : null}
				{unproven ? openSession : null}
				{edit !== undefined && DONE.includes(state) ? (
					<Button
						disabled={action.pending}
						hierarchy={unproven ? "tertiary" : "secondary"}
						onClick={() => void action.run((ctx) => edit.closeJob({ job: job.id, outcome: "accepted" }, ctx))}
					>
						{t(session === null ? "accept" : "acceptArchive")}
					</Button>
				) : null}
				<SendBack job={job} onBack={onBack} />
				{edit !== undefined && !stopping && (state === "running" || state === "waiting") ? (
					<Button
						disabled={action.pending}
						hierarchy="tertiary"
						onClick={() => void action.run((ctx) => edit.stopJob({ job: job.id }, ctx))}
					>
						{t("stop")}
					</Button>
				) : null}
				{edit === undefined || job.closed !== null ? null : (
					<Button disabled={action.pending} hierarchy="tertiary" onClick={() => sheet.open("drop")}>
						{t("drop")}
					</Button>
				)}
				{unproven ? null : openSession}
				<Button
					aria-expanded={open}
					hierarchy="tertiary"
					onClick={() => {
						if (!open) see([job]);
						setOpen(!open);
					}}
				>
					{t(open ? "lessDetails" : "details")}
				</Button>
			</div>
			{action.error === undefined ? null : <ErrorLine text={action.error} />}
			{edit !== undefined && sheet.isOpen("drop") ? (
				<ConfirmSheet
					act={t("drop")}
					onClose={sheet.close}
					onConfirm={(ctx) => edit.closeJob({ job: job.id, outcome: "dropped" }, ctx)}
					text={t(session === null ? "dropUnopened" : "dropText")}
					title={t("dropTitle", job.title)}
				/>
			) : null}
		</li>
	);
}

export function Fact({ name, text }: { readonly name: string; readonly text: string }) {
	return (
		<div>
			<dt className={styles.label}>{name}</dt>
			<dd className={styles.text}>{text}</dd>
		</div>
	);
}
