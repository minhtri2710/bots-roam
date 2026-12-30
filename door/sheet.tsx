// What the door's sheet holds.
import { Button } from "@earendil-works/elanor-react";
import { type Context, PI_WORKSPACE, type RequestId, type SessionId } from "@earendil-works/pi-roam/v1";
import { MyPreferences } from "@earendil-works/pi-roam/v1/preferences";
import { AgentConversation } from "@earendil-works/pi-roam/v1/sessions";
import {
	ErrorLine,
	ExpandLessIcon,
	ExpandMoreIcon,
	NotAvailable,
	PickRow,
	RowList,
	useAction,
	useHeld,
	useLinks,
	useMessages,
	useNarrowViewport,
	useWorkspace,
} from "@earendil-works/pi-roam/v1/web";
import { MainConversationOf, type MainConversationTold, NOT_TOLD } from "@earendil-works/pi-roam/v1/web/sessions";
import {
	SessionComposer,
	type SessionComposerHandle,
	Transcript,
	TranscriptDock,
	useMarkRead,
} from "@earendil-works/pi-roam/v1/web/transcript";
import { type ReactNode, type RefObject, useEffect, useLayoutEffect, useRef, useState } from "react";
import { AboutPart } from "../about/about.tsx";
import { useMakeChat, useMakeCoordinator } from "../chat/make.ts";
import { messages as chatMessages } from "../chat/messages.ts";
import { BotsApp, type CoordinatorId, type Job } from "../contract.ts";
import { ReminderPart } from "../remind/remind.tsx";
import { StopButton, StoppedPart } from "../stopall/stop.tsx";
import { JobRow } from "../view/jobs.tsx";
import { messages as viewMessages } from "../view/messages.ts";
import { NeedsList, useNeeds } from "../view/needs.tsx";
import { useOver } from "../view/over.tsx";
import { type Unready, Waiting } from "../view/parts.tsx";
import view from "../view/view.module.css";
import { firstOf, Picked, type Talk, Talks, Today, talkKey } from "./contract.ts";
import { useDoneToday } from "./done.ts";
import styles from "./door.module.css";
import { Few, Fold, Late } from "./fold.tsx";
import { LooksPart } from "./looks.tsx";
import { messages } from "./messages.ts";

const TALKS = ["talks"] as const;
const PICK = ["current"] as const;
const TODAY = ["running", "done"] as const;
const TO_BOTS = { kind: "app", app: BotsApp } as const;
const INFO = ["info"] as const;
const NO_READ = [] as const;
const NO_JOBS: readonly Job[] = [];
const SLOW_MS = 10_000;
/** How long after the sheet opens its lists wait for what stands above them. */
const WAITED_MS = 3000;

export function DoorSheet({
	isUnfolded,
	onUnfold,
	picked,
	pick,
}: {
	readonly isUnfolded: boolean;
	readonly onUnfold: (isUnfolded: boolean) => void;
	readonly picked: string;
	readonly pick: (key: string, ctx: Context) => Promise<void>;
}) {
	const { t } = useMessages(messages);
	const told = useHeld(Talks, {}, TALKS);
	const mine = useHeld(MyPreferences, { key: Picked.name }, PICK);
	/** What the sheet showed last, and for which pick: it goes to another coordinator only when the person says so. */
	const last = useRef<{ readonly picked: string; readonly talk: Talk }>(undefined);
	const had = last.current?.picked === picked ? last.current.talk : undefined;
	/** Nobody is shown before the pick is read: the words could go to another one. Who is shown stays when it can't be read. */
	const isPickRead = picked !== "" || mine.kind === "ready" || had !== undefined;
	const [hasWaited, setWaited] = useState(false);
	useEffect(() => {
		const timer = setTimeout(() => setWaited(true), WAITED_MS);
		return () => clearTimeout(timer);
	}, []);
	/** On a phone the conversation comes first: the lists are one line until the person unfolds them. */
	const isPhone = useNarrowViewport();
	const action = useAction();
	const isLoading = told.kind === "loading" || (told.kind === "ready" && !isPickRead && mine.kind === "loading");
	const talks = told.kind === "ready" && isPickRead ? told.held.data.talks : [];
	const talk = talkFor(talks, picked, had);
	// Here, as what stands below changes once the coordinator is there and its session isn't.
	const first = useMakeCoordinator(told.kind === "ready" && (talk === undefined || talk.session === null));
	const isFirst = talk !== undefined && talk.coordinator === first.coordinator;
	/** The coordinator made here was shown with its session: without one later, it was let go. */
	const hasTalked = useRef(false);
	useLayoutEffect(() => {
		if (talk !== undefined) last.current = { picked, talk };
		if (isFirst && talk.session !== null) hasTalked.current = true;
	}, [picked, talk, isFirst]);
	return (
		<div className={styles.door} data-door-sheet="">
			<div className={styles.now} data-waited={hasWaited || undefined}>
				{isPhone ? null : <StoppedPart />}
				<Now {...(isPhone && { line: { isOpen: isUnfolded, onTurn: () => onUnfold(!isUnfolded) } })} />
				{talk !== undefined ? <LooksPart key={talk.coordinator} talk={talk} /> : isLoading ? <Late /> : null}
				<ReminderPart />
				<Fold title={t("about")}>
					<AboutPart />
				</Fold>
			</div>
			<div className={styles.main}>
				{talks.length < (talk === undefined ? 1 : 2) ? null : (
					<RowList>
						<PickRow
							// The picker saves another choice by itself when the one it shows leaves its options.
							key={talks.map(talkKey).join()}
							label={t("talkTo")}
							onPick={(key: string) => void action.run((ctx) => pick(key, ctx))}
							options={[
								...(talk === undefined ? [{ value: "", label: t("choose") }] : []),
								...talks.map((one) => ({ value: talkKey(one), label: nameOf(one, talks) })),
							]}
							presentation="dropdown"
							value={talk === undefined ? "" : talkKey(talk)}
						/>
					</RowList>
				)}
				{action.error === undefined ? null : <ErrorLine text={action.error} />}
				<section
					aria-label={talk === undefined ? t("conversation") : t("conversationWith", talk.name)}
					className={styles.talk}
				>
					{isLoading ? (
						<Loading />
					) : told.kind !== "ready" ? (
						<Waiting hold={told} />
					) : !isPickRead ? (
						<ErrorLine text={t("pickUnread")} />
					) : talk === undefined ? (
						talks.length === 0 ? (
							<None first={first} isComing={first.isDone === true && had === undefined} />
						) : (
							<p className={view.quiet}>{t("pickedGone")}</p>
						)
					) : talk.session === null ? (
						isFirst && !hasTalked.current ? (
							<Start {...first} name={talk.name} pending={first.pending || first.isDone === true} />
						) : (
							<NoSession talk={talk} />
						)
					) : (
						<Conversation key={talk.session} session={talk.session} />
					)}
				</section>
			</div>
		</div>
	);
}

function Loading() {
	const { t } = useMessages(messages);
	const [isSlow, setSlow] = useState(false);
	useEffect(() => {
		const timer = setTimeout(() => setSlow(true), SLOW_MS);
		return () => clearTimeout(timer);
	}, []);
	return (
		<>
			<Waiting hold={{ kind: "loading" }} />
			{isSlow ? <p className={view.quiet}>{t("slow")}</p> : null}
		</>
	);
}

/** The picked one, else the one shown for that pick, also by its coordinator alone: its sessions come and go. */
function talkFor(talks: readonly Talk[], picked: string, had: Talk | undefined): Talk | undefined {
	const found =
		talks.find((one) => talkKey(one) === picked) ??
		talks.find((one) => had !== undefined && talkKey(one) === talkKey(had)) ??
		talks.find(({ coordinator }) => coordinator === picked || coordinator === had?.coordinator);
	return found ?? (had === undefined && picked === "" ? firstOf(talks) : undefined);
}

/** The line that stands for the lists on a phone: whether they are unfolded, and its press. */
type Line = { readonly isOpen: boolean; readonly onTurn: () => void };

/** What needs the reader, what runs and what was done today; the last two of `coordinator` alone where one is given. */
export function Now({ coordinator, line }: { readonly coordinator?: CoordinatorId; readonly line?: Line }) {
	const { t } = useMessages(messages);
	const { t: v } = useMessages(viewMessages);
	const today = useHeld(Today, {}, TODAY);
	const needs = useNeeds();
	const runs = useRef<HTMLElement>(null);
	// A job that waits for the reader is under Needs you.
	const own = new Set(needs.jobs.map(({ id }) => id));
	const lists = today.kind === "ready" ? today.held.data : undefined;
	const doneToday = useDoneToday(lists?.done ?? NO_JOBS);
	const its = (job: Job) => coordinator === undefined || job.coordinator === coordinator;
	const running = lists?.running.filter((job) => its(job) && !own.has(job.id));
	const done = lists && doneToday.filter(its);
	const isTodayUnread = today.kind === "failed" || today.kind === "unavailable";
	const over = useOver<HTMLElement>([...needs.jobs, ...(running ?? []), ...(done ?? [])]);
	const hasNeeds = needs.error !== undefined || needs.jobs.length + needs.requests.length > 0;
	return (
		<>
			<Block
				action={
					// Up here, as what needs the reader may be long.
					<>
						{line === undefined && hasNeeds && running !== undefined && running.length > 0 ? (
							<Button
								density="compact"
								hierarchy="tertiary"
								onClick={() => {
									runs.current?.focus({ preventScroll: true });
									runs.current?.scrollIntoView({ block: "start" });
								}}
							>
								{t("runs", running.length)}
							</Button>
						) : null}
						<StopButton keepsRoom={line !== undefined} />
					</>
				}
				at={over.at}
				inline={!hasNeeds && line === undefined}
				isFolded={line?.isOpen === false}
				line={
					line === undefined ? undefined : (
						<ListsButton
							{...line}
							isPending={needs.isPending}
							isUnread={needs.error !== undefined}
							needs={needs.jobs.length + needs.requests.length}
							running={isTodayUnread ? "?" : (running?.length ?? 0)}
						/>
					)
				}
				title={v("needsYou")}
			>
				{line === undefined ? null : (
					<>
						{line.isOpen || !isTodayUnread ? null : <Waiting hold={today as Unready} />}
						<StoppedPart />
					</>
				)}
				{line === undefined || (line.isOpen && hasNeeds) ? (
					<NeedsList {...needs} none={t("nothingNeeds")} onAnswer={over.open} onBack={over.back} />
				) : needs.error === undefined ? null : (
					// The list isn't there: what it shows counts as seen.
					<ErrorLine text={needs.error} />
				)}
			</Block>
			<Block at={runs} inline={running?.length === 0} title={t("running")}>
				{today.kind === "loading" ? (
					<Late />
				) : running === undefined ? (
					<Waiting hold={today as Unready} />
				) : (
					<Jobs jobs={running} none={t("nothingRuns")} onAnswer={over.open} onBack={over.back} />
				)}
			</Block>
			<Fold count={done?.length} title={t("done")}>
				{done === undefined ? (
					<Waiting hold={today as Unready} />
				) : (
					<Jobs jobs={done} none={t("nothingDone")} onAnswer={over.open} onBack={over.back} />
				)}
			</Fold>
			{over.sheet}
		</>
	);
}

function ListsButton({
	isOpen,
	onTurn,
	needs,
	isPending,
	isUnread,
	running,
}: Line & {
	readonly needs: number;
	readonly isPending: boolean;
	readonly isUnread: boolean;
	readonly running: number | "?";
}) {
	const { t } = useMessages(messages);
	return (
		<Button
			aria-expanded={isOpen}
			density="compact"
			hierarchy="tertiary"
			iconEnd={isOpen ? <ExpandLessIcon /> : <ExpandMoreIcon />}
			onClick={onTurn}
		>
			<span className={styles.words}>
				<span>
					{needs === 0 && !isUnread ? (
						t(isPending ? "readsNeeds" : "noneNeeds")
					) : (
						<>
							<span className={styles.badge} data-needs="">
								{needs === 0 ? "" : needs}
								{isUnread ? "?" : ""}
							</span>{" "}
							{t("needYou", needs)}
						</>
					)}
					{running === 0 ? "" : ","}
				</span>
				{running === 0 ? null : (
					<>
						{" "}
						<span>{t("atWork", running)}</span>
					</>
				)}
			</span>
		</Button>
	);
}

/** The session's name goes along when the coordinator's own would stand there twice. */
const nameOf = ({ name, sessionName, coordinator }: Talk, all: readonly Talk[]): string =>
	sessionName === "" || all.filter((one) => one.name === name || one.coordinator === coordinator).length === 1
		? name
		: `${name} · ${sessionName}`;

/** `inline`: it has one line to say, beside its title. `line`: in the title's place; `isFolded`: what comes after it is hidden. */
function Block({
	title,
	line,
	isFolded = false,
	inline = false,
	action,
	at,
	children,
}: {
	/** Given where the focus may be sent to it. */
	readonly at?: RefObject<HTMLElement | null>;
	readonly action?: ReactNode;
	readonly title: string;
	readonly line?: ReactNode;
	readonly isFolded?: boolean;
	readonly inline?: boolean;
	readonly children: ReactNode;
}) {
	return (
		<section
			aria-label={title}
			className={inline ? styles.line : styles.block}
			data-folded={isFolded || undefined}
			ref={at}
			tabIndex={at === undefined ? undefined : -1}
		>
			<div className={styles.head}>
				{line === undefined ? (
					<h3 className={view.sideTitle}>{title}</h3>
				) : (
					<h3 className={styles.lists}>{line}</h3>
				)}
				{inline ? children : null}
				{action}
			</div>
			{inline ? null : children}
		</section>
	);
}

function Jobs({
	jobs,
	none,
	onAnswer,
	onBack,
}: {
	readonly jobs: readonly Job[];
	readonly none: string;
	readonly onAnswer: (request: RequestId) => void;
	readonly onBack: (job: Job) => void;
}) {
	if (jobs.length === 0) return <p className={view.quiet}>{none}</p>;
	return (
		<Few always>
			{jobs.map((job) => (
				<JobRow job={job} key={job.id} linked name={job.projectName} onAnswer={onAnswer} onBack={onBack} />
			))}
		</Few>
	);
}

type First = ReturnType<typeof useMakeCoordinator>;

/** `isComing`: one was just made and isn't in the list yet. */
function None({ first, isComing }: { readonly first: First; readonly isComing: boolean }) {
	const { t } = useMessages(messages);
	const { t: c } = useMessages(chatMessages);
	const { start, pending, error } = first;
	const links = useLinks();
	const home = useWorkspace(PI_WORKSPACE, INFO);
	const at = home.kind === "ready" ? home.held.data.info.workspace : undefined;
	return (
		<div className={styles.none}>
			<p>{start === undefined ? t("none") : c("noCoordinator")}</p>
			{start === undefined ? null : (
				<Button onClick={start} pending={pending || isComing}>
					{c("makeCoordinator")}
				</Button>
			)}
			{error === undefined ? null : <ErrorLine text={error} />}
			{at === undefined ? null : (
				<a className={view.link} href={links.href({ kind: "workspace", workspace: at }, TO_BOTS)}>
					{t("openBots")}
				</a>
			)}
		</div>
	);
}

function NoSession({ talk }: { readonly talk: Talk }) {
	return <Start {...useMakeChat(talk.place, talk.coordinator, talk.name, true)} name={talk.name} />;
}

function Start({
	name,
	start,
	pending,
	error,
}: Pick<First, "pending" | "error"> & { readonly name: string; readonly start: (() => unknown) | undefined }) {
	const { t } = useMessages(chatMessages);
	return (
		<div className={styles.none}>
			<p>{t("noSession", name)}</p>
			{start === undefined ? null : (
				<Button onClick={() => void start()} pending={pending}>
					{t("giveChat")}
				</Button>
			)}
			{error === undefined ? null : <ErrorLine text={error} />}
		</div>
	);
}

/** The session's own transcript and composer: what is sent here is the person's message, as in the session itself. */
function Conversation({ session }: { readonly session: SessionId }) {
	const composer = useRef<SessionComposerHandle>(null);
	const [{ main, agent }, setTold] = useState<MainConversationTold>(NOT_TOLD);
	const feed = useHeld(AgentConversation, main === undefined ? undefined : { session, conversation: main }, NO_READ);
	const writes = feed.kind === "ready" && feed.held.can.send !== undefined;
	const { onShown, error } = useMarkRead(session);
	return (
		<>
			{error === undefined ? null : <ErrorLine text={error} />}
			<MainConversationOf onTold={setTold} session={session} />
			{agent?.kind === "failed" ? <ErrorLine text={agent.error} /> : null}
			{agent?.kind === "unavailable" ? <NotAvailable /> : null}
			<Transcript
				conversation={main}
				onPickModel={writes ? () => composer.current?.pickModel() : undefined}
				onQuote={writes ? (quote) => composer.current?.quote(quote) : undefined}
				onShown={onShown}
				session={session}
			/>
			<TranscriptDock>
				{writes && main !== undefined ? (
					<SessionComposer conversation={main} key={main} ref={composer} session={session} />
				) : null}
			</TranscriptDock>
		</>
	);
}
