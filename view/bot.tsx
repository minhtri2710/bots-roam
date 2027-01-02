// One bot, whole: who it is, its special threads or the sessions that took it on, its memory and its dreams.
import { Button, IconButton } from "@earendil-works/elanor-react";
import type { SessionId, WorkspaceId } from "@earendil-works/pi-roam/v1";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	ChoiceRow,
	CloseIcon,
	ErrorLine,
	PickerShell,
	type Read,
	RowList,
	type ThingSettingsProps,
	type ThingViewProps,
	useAction,
	useMessages,
	useRolePlaces,
	useSheet,
	useThing,
	useWorkspace,
} from "@earendil-works/pi-roam/v1/web";
import { type ComponentType, type ReactNode, useState } from "react";
import { CalendarPart } from "../calendar/calendar.tsx";
import { BotKind, type CoordinatorId, CoordinatorKind, type Look, PERSONAL, type Proposal } from "../contract.ts";
import { Few } from "../door/fold.tsx";
import { MergePart } from "../merge/merge.tsx";
import type { Line } from "../rail/says.ts";
import { WaitsPart } from "../waits/waits.tsx";
import { Avatar } from "./avatar.tsx";
import {
	type AnyHeld,
	type BOT_READ,
	type BotHeld,
	type COORDINATOR_READ,
	type CoordinatorHeld,
	dreamsFailed,
	dreamsIdle,
	FOLLOW_READ,
	IDLE_DREAMS,
	lookOf,
	useAllPaused,
	useSettings,
} from "./data.ts";
import { BotForm } from "./editor.tsx";
import { JobsPart } from "./jobs.tsx";
import { MemoryPart, useChanges } from "./memory.tsx";
import { messages } from "./messages.ts";
import { InboxLink, Part, SessionLink } from "./parts.tsx";
import { RolesPart } from "./roles.tsx";
import type { stateOf } from "./state.ts";
import { useBotState, useCoordinatorState, useKnown, useTalks, useToday } from "./states.tsx";
import styles from "./view.module.css";
import { WaitingSessions } from "./waiting.tsx";

const WAITS_READ = ["proposal", "waits"] as const;
const MEMORY_READ = ["memory"] as const;
const JOBS_READ = ["jobs"] as const;

export function BotPage({
	held,
	thing,
	workspace,
	asked,
	here,
}: Pick<ThingViewProps<typeof BotKind, typeof BOT_READ>, "held" | "thing" | "workspace"> & {
	readonly asked?: SessionId | undefined;
	/** The session it shows beside. */
	readonly here?: SessionId | undefined;
}) {
	const follow = useThing(BotKind, workspace, thing, FOLLOW_READ);
	const proposal = follow.kind === "ready" ? follow.held.data.proposal : null;
	return (
		<Page head={BotHead} held={held} id={thing} proposal={proposal} workspace={workspace}>
			<JobsPart held={held as BotHeld} hold={follow} names="coordinator" />
			<MergePart bot={thing} project={workspace} />
			<RolesPart asked={asked} here={here} held={held as BotHeld} project={workspace} />
		</Page>
	);
}

type SettingsOf<K extends typeof BotKind | typeof CoordinatorKind, R extends readonly string[]> = ThingSettingsProps<
	K,
	R extends Read<K["contract"]> ? R : never
>;
const readOnlyOf = <H extends AnyHeld>(held: H, readOnly: boolean): H =>
	readOnly ? { ...held, can: { ...held.can, edit: undefined } } : held;

/** Where a link to the bot itself leads. */
export function BotSettings({ held, readOnly, ...at }: SettingsOf<typeof BotKind, typeof BOT_READ>) {
	return <BotPage held={readOnlyOf(held, readOnly)} thing={at.thing} workspace={at.workspace} />;
}

export function CoordinatorSettings({
	held,
	readOnly,
	...at
}: SettingsOf<typeof CoordinatorKind, typeof COORDINATOR_READ>) {
	return <CoordinatorPage held={readOnlyOf(held, readOnly)} thing={at.thing} workspace={at.workspace} />;
}

/** A coordinator's memory by itself; nothing where it can't be read, which its page says. */
export function CoordinatorMemory({
	thing,
	workspace,
}: {
	readonly thing: CoordinatorId;
	readonly workspace: WorkspaceId;
}) {
	const hold = useThing(CoordinatorKind, workspace, thing, MEMORY_READ);
	return hold.kind === "ready" ? <MemoryPart held={hold.held} of={thing} /> : null;
}

function CoordinatorJobs({ thing, workspace }: { readonly thing: CoordinatorId; readonly workspace: WorkspaceId }) {
	return <JobsPart hold={useThing(CoordinatorKind, workspace, thing, JOBS_READ)} names="project" />;
}

/** `short`: its memory and its jobs stand elsewhere on the screen. */
export function CoordinatorPage({
	held,
	thing,
	workspace,
	short = false,
}: Pick<ThingViewProps<typeof CoordinatorKind, typeof COORDINATOR_READ>, "held" | "thing" | "workspace"> & {
	readonly short?: boolean;
}) {
	const follow = useThing(CoordinatorKind, workspace, thing, WAITS_READ);
	const allPaused = useAllPaused(workspace);
	const proposal = follow.kind === "ready" ? follow.held.data.proposal : null;
	return (
		<Page head={CoordinatorHead} held={held} id={thing} proposal={proposal} short={short} workspace={workspace}>
			{short ? null : <CoordinatorJobs thing={thing} workspace={workspace} />}
			<WaitsPart held={held} hold={follow} paused={held.data.paused || allPaused} />
			<TakenPart held={held} workspace={workspace} />
			<CalendarPart coordinator={thing} />
		</Page>
	);
}

type HeadProps = { readonly held: AnyHeld; readonly id: string; readonly workspace: WorkspaceId };

/** The face, the name and how it is. What it is for stands there anyway, and how it is paused in a line of its own. */
function Head({ held, id, workspace, state }: HeadProps & { readonly state: ReturnType<typeof stateOf<Line>> }) {
	const { t } = useMessages(messages);
	const allPaused = useAllPaused(workspace);
	const { name, profile, paused } = held.data;
	return (
		<>
			<Avatar look={lookOf(id, profile)} mood={state.mood} size={64} />
			<div className={styles.words}>
				<h2 className={styles.title}>{name}</h2>
				{profile.role === "" ? null : <p>{profile.role}</p>}
				{state.mood === "idle" || state.mood === "paused" ? null : <p data-bot-now="">{state.line?.text}</p>}
				{paused || allPaused ? (
					<p className={styles.quiet}>
						{t("paused")}. {t(paused ? "pausedLine" : "pausedAbove")}
					</p>
				) : null}
			</div>
		</>
	);
}

function BotHead(props: HeadProps) {
	const { held, workspace } = props;
	const paused = useAllPaused(workspace) || held.data.paused;
	return <Head {...props} state={useBotState(workspace, { paused, role: "" })} />;
}

function CoordinatorHead(props: HeadProps) {
	const { held, id, workspace } = props;
	const paused = useAllPaused(workspace) || held.data.paused;
	const known = useKnown(useToday());
	const coordinator = id as CoordinatorId;
	const its = { coordinator, talks: useTalks(coordinator), ...known };
	return <Head {...props} state={useCoordinatorState(its, { paused, role: "" }).state} />;
}

function Page({
	head: Head,
	held,
	id,
	proposal,
	workspace,
	short = false,
	children,
}: HeadProps & {
	readonly head: ComponentType<HeadProps>;
	readonly short?: boolean;
	readonly proposal: Proposal | null;
	readonly children: ReactNode;
}) {
	const { t } = useMessages(messages);
	const sheet = useSheet();
	const action = useAction(held);
	const allPaused = useAllPaused(workspace);
	const { profile, paused } = held.data;
	const look = lookOf(id, profile);
	const edit = held.can.edit;
	return (
		<WaitingSessions>
			<article className={styles.page} data-bot-page={id}>
				<header className={styles.head}>
					<Head held={held} id={id} workspace={workspace} />
					{edit === undefined ? null : (
						<div className={styles.acts}>
							<Button
								disabled={action.pending}
								hierarchy="tertiary"
								onClick={() => void action.run((ctx) => edit.pause({ paused: !paused }, ctx))}
							>
								{t(paused ? "resume" : "pause")}
							</Button>
							<Button hierarchy="secondary" onClick={() => sheet.open("edit")}>
								{t("edit")}
							</Button>
						</div>
					)}
				</header>
				{action.error === undefined ? null : <ErrorLine text={action.error} />}
				<Part title={t("soul")}>
					<p className={profile.soul === "" ? styles.quiet : styles.text}>{profile.soul || t("noSoul")}</p>
					{edit !== undefined && proposal?.state === "open" && proposal.request !== null ? (
						<p>
							{t("proposalOpen")}{" "}
							<InboxLink place={workspace} request={proposal.request}>
								{t("lookAtIt")}
							</InboxLink>
						</p>
					) : null}
					{edit !== undefined && (proposal?.state === "changed" || proposal?.state === "refused") ? (
						<p className={styles.quiet}>
							{t(proposal.state === "changed" ? "proposalChanged" : "proposalRefused")}
						</p>
					) : null}
				</Part>
				{children}
				{short ? null : <MemoryPart held={held} of={id} />}
				<DreamPart held={held} paused={paused || allPaused} workspace={workspace} />
				{edit !== undefined && sheet.isOpen("edit") ? (
					<EditBot edit={edit.editProfile} held={held} look={look} onClose={sheet.close} />
				) : null}
			</article>
		</WaitingSessions>
	);
}

/** Saves at the revision the form opened with, so that what another person saved meanwhile is never overwritten. */
function EditBot({
	held,
	look,
	edit,
	onClose,
}: {
	readonly held: AnyHeld;
	readonly look: Look;
	readonly edit: NonNullable<AnyHeld["can"]["edit"]>["editProfile"];
	readonly onClose: () => void;
}) {
	const { t } = useMessages(messages);
	const action = useAction(held);
	const { name, profile } = held.data;
	const [first] = useState({ rev: profile.rev, draft: { name, role: profile.role, soul: profile.soul, look } });
	return (
		<BotForm
			action={action}
			changed={profile.rev !== first.rev}
			first={first.draft}
			onClose={onClose}
			onSave={async ({ name, look: picked, ...fields }) => {
				// A rename elsewhere has no revision to be refused by: the name goes along only when it was changed here.
				const renamed = name === first.draft.name ? {} : { name };
				// A look that is sent counts as picked.
				const isPicked = (Object.keys(picked) as (keyof Look)[]).some(
					(field) => picked[field] !== first.draft.look[field],
				);
				const looked = isPicked ? { look: picked } : {};
				const done = await action.run((ctx) => edit({ rev: first.rev, ...fields, ...renamed, ...looked }, ctx));
				if (done.kind === "done") onClose();
			}}
			title={t("editBot", first.draft.name)}
		/>
	);
}

function DreamPart({
	held,
	paused,
	workspace,
}: {
	readonly held: AnyHeld;
	readonly paused: boolean;
	readonly workspace: WorkspaceId;
}) {
	const { t } = useMessages(messages);
	const action = useAction(held);
	const on = useSettings(workspace)?.dream.on === true;
	const { open, runs } = held.data.dreams;
	const changes = useChanges(held, action, runs.length >= IDLE_DREAMS);
	const idle = changes !== undefined && dreamsIdle(runs, changes, held.data.memory.rev);
	const dream = held.can.edit?.dreamNow;
	const [last] = runs;
	return (
		<Part
			actions={
				dream === undefined || paused ? null : (
					<Button
						disabled={open !== null}
						hierarchy="secondary"
						onClick={() => void action.run((ctx) => dream(ctx))}
						pending={action.pending}
					>
						{t("dream")}
					</Button>
				)
			}
			line={t("dreamModeLine")}
			title={t("dreamMode")}
		>
			{open !== null ? (
				<p>{t("dreaming", open.sessions.length)}</p>
			) : last === undefined ? (
				<p>{t("noDream")}</p>
			) : (
				<p>
					{t("when", last.at)} ·{" "}
					{last.error === PERSONAL
						? t("dreamPersonal")
						: last.error === ""
							? t("dreamRun", last.sessions.length, last.tokens)
							: t("dreamFailed", last.error)}
				</p>
			)}
			{open === null && dreamsFailed(runs) ? <p>{t("dreamsFailed", IDLE_DREAMS)}</p> : null}
			{idle ? (
				<p>
					{t("dreamsIdle", IDLE_DREAMS)}
					{on ? ` ${t("dreamsIdleOff")}` : ""}
				</p>
			) : null}
			{action.error === undefined ? null : <ErrorLine text={action.error} />}
		</Part>
	);
}

function TakenPart({ held, workspace }: { readonly held: CoordinatorHeld; readonly workspace: WorkspaceId }) {
	const { t } = useMessages(messages);
	const action = useAction(held);
	const { sessions } = held.data;
	const edit = held.can.edit;
	return (
		<Part
			actions={
				edit === undefined ? null : (
					<PickerShell
						align="end"
						title={t("takeOn")}
						trigger={<Button hierarchy="secondary">{t("takeOn")}</Button>}
					>
						{(close) => (
							<FreeSessions
								onPick={(session) => {
									close();
									void action.run((ctx) => edit.takeOn({ session }, ctx));
								}}
								taken={sessions}
								workspace={workspace}
							/>
						)}
					</PickerShell>
				)
			}
			line={t("sessionsLine")}
			title={t("sessions")}
		>
			{sessions.length === 0 ? <p>{t("noTaken")}</p> : null}
			<Few>
				{sessions.map((session) => (
					<li className={styles.entry} key={session}>
						<Taken session={session}>
							{(name) =>
								edit === undefined ? null : (
									<IconButton
										aria-label={t("letGo", name)}
										disabled={action.pending}
										onClick={() => void action.run((ctx) => edit.letGo({ session }, ctx))}
										title={t("letGo", name)}
									>
										<CloseIcon />
									</IconButton>
								)
							}
						</Taken>
					</li>
				))}
			</Few>
			{action.error === undefined ? null : <ErrorLine text={action.error} />}
		</Part>
	);
}

const SESSION_READ = ["info", "activity"] as const;

/** A session known by its id only, wherever it is, with what stands after it. */
export function Taken({
	session,
	children,
}: {
	readonly session: SessionId;
	readonly children?: (name: string) => ReactNode;
}) {
	const { t } = useMessages(messages);
	const hold = useWorkspace(session, SESSION_READ);
	if (hold.kind === "loading") return <span className={styles.quiet}>{t("loading")}</span>;
	const name = hold.kind === "ready" ? hold.held.data.info.name : t("gone");
	return (
		<>
			{hold.kind === "ready" ? (
				<SessionLink name={name} session={session} status={{ ...hold.held.data.activity, marks: {} }} />
			) : (
				<span className={styles.quiet}>{name}</span>
			)}
			{children?.(name)}
		</>
	);
}

/** The sessions at and below the coordinator's place that the reader has a part in. */
function FreeSessions({
	workspace,
	taken,
	onPick,
}: {
	readonly workspace: WorkspaceId;
	readonly taken: readonly SessionId[];
	readonly onPick: (session: SessionId) => void;
}) {
	const { t } = useMessages(messages);
	const places = useRolePlaces(workspace, ALL);
	if (places.kind !== "ready") return <p className={styles.quiet}>{t("loading")}</p>;
	const free = places.rows.filter(
		(row) => row.kind === SessionWorkspace.name && !taken.some((one) => (one as string) === row.workspace),
	);
	return free.length === 0 ? (
		<p className={styles.quiet}>{t("noSessions")}</p>
	) : (
		<RowList>
			{free.map((row) => (
				<ChoiceRow
					Icon={undefined}
					key={row.workspace}
					name={row.name}
					onChoose={() => onPick(row.workspace as unknown as SessionId)}
				/>
			))}
		</RowList>
	);
}
const ALL = {};
