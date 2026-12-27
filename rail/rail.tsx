// The bots in the coding app's rail: those its reader pinned and put into sections of their own, then the other coordinators,
// under each who works for it now, and the other projects' bots. All of it is what the door and the Bots app read too, each as
// its reader may see it: an arrangement names bots, and each one named is read like any other.
import { Button } from "@earendil-works/elanor-react";
import { type EpochMs, idOf, type SessionId, sessionOf, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { CodingApp } from "@earendil-works/pi-roam/v1/coding";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	useAction,
	useHeld,
	useLinks,
	useLocate,
	useMessages,
	useSelection,
	useThing,
	useThings,
	useWorkspace,
} from "@earendil-works/pi-roam/v1/web";
import type { CodingRailSection, RailRow } from "@earendil-works/pi-roam/v1/web/coding";
import { usePreference } from "@earendil-works/pi-roam/v1/web/preferences";
import { TimeAgo } from "@earendil-works/pi-roam/v1/web/sessions";
import { type ComponentProps, Fragment, type ReactNode, useEffect, useEffectEvent, useRef, useState } from "react";
import { useMakeChat } from "../chat/make.ts";
import { messages as chatMessages } from "../chat/messages.ts";
import { useTellRail } from "../chat/shown.ts";
import {
	type BotId,
	BotKind,
	BotSessions,
	BotsApp,
	type CoordinatorId,
	CoordinatorKind,
	type Job,
	type Look,
	RailBots,
} from "../contract.ts";
import { chiefOf, Picked, type Talk, Talks, Today, talkKey } from "../door/contract.ts";
import { useDoneToday } from "../door/done.ts";
import { botsPlugin } from "../plugin.ts";
import { SIDE_PIECE } from "../side/side.tsx";
import { Avatar } from "../view/avatar.tsx";
import { isStopping, lookOf, useAllPaused } from "../view/data.ts";
import { lookFrom } from "../view/look.ts";
import { useNeeds } from "../view/needs.tsx";
import { useRequests, useWaiting, WaitingSessions } from "../view/waiting.tsx";
import { groupOf, inOrder, PINNED, REST, thingOf } from "./arrange.ts";
import { Arranging, GroupHead, InGroup, useArranging, useMoves } from "./arranging.tsx";
import type { ArrangedBot } from "./contract.ts";
import { messages, type Words } from "./messages.ts";
import styles from "./rail.module.css";

type RailProps = ComponentProps<CodingRailSection["component"]>;
type Model = RailProps["model"];

/** The rail's own, so that a move in the app asks for no new list. */
const SCREEN = { screen: botsPlugin.id("rail") } as const;
const TALKS = ["talks"] as const;
const TODAY = ["running", "done"] as const;
const PROFILE = ["profile", "paused"] as const;
const NAME = ["name"] as const;
const FACE = ["name", "profile"] as const;
const ACTIVITY = ["activity"] as const;
const INFO = ["info"] as const;
const TO_BOTS = { kind: "app", app: BotsApp } as const;
const TO_CODING = { kind: "app", app: CodingApp } as const;
const MOST = 99;
const FEW_COORDINATORS = 3;
const FEW_BOTS = 5;
const FEW_JOBS = 3;

export function BotsRail(props: RailProps) {
	return (
		<WaitingSessions>
			<Arranging>
				<Bots {...props} />
			</Arranging>
		</WaitingSessions>
	);
}

/** The jobs its reader may see: those that need them, those at work and those done today; undefined while they are read. */
type Jobs = {
	readonly needs: readonly Job[];
	readonly running: readonly Job[];
	readonly done: readonly Job[];
	readonly talks: readonly Talk[];
};

function Bots({ root, model }: RailProps) {
	const { t } = useMessages(messages);
	const told = useHeld(Talks, {}, TALKS);
	const today = useHeld(Today, {}, TODAY);
	const { jobs: needs, requests: asks, error: unread } = useNeeds();
	const [picked] = usePreference(Picked);
	const waiting = useWaiting();
	const requests = useRequests();
	const { now } = useArranging();
	const [places, setPlaces] = useState<ReadonlyMap<SessionId, Asking>>(new Map());
	const talks = told.kind === "ready" ? told.held.data.talks : [];
	const lists = today.kind === "ready" ? today.held.data : { running: [], done: [] };
	const done = useDoneToday(lists.done);
	const chief = chiefOf(talks, picked);
	const waits: Waits = { count: needs.length + asks.length, isUnread: unread !== undefined };
	const waitsAt = (coordinator: CoordinatorId) => (coordinator === chief ? waits : undefined);
	const jobs = today.kind === "loading" ? undefined : { running: lists.running, done, needs, talks };
	const asked = [...new Set(requests.flatMap(({ conversation }) => conversation?.session ?? []))];
	const asking = asked.flatMap((session) => places.get(session) ?? []);
	const busy = new Set<WorkspaceId>([
		...asking.map(({ project }) => project),
		...[...needs, ...lists.running].map(({ project }) => project),
		...requests.map((one) => one.workspace),
	]);
	const isBusy = (one: ArrangedBot) =>
		"bot" in one
			? busy.has(one.project)
			: isWaited(waitsAt(one.coordinator)) ||
				lists.running.some(({ coordinator }) => coordinator === one.coordinator) ||
				talks.some(
					({ coordinator, session }) =>
						coordinator === one.coordinator && session !== null && waiting.has(session),
				);
	const row = (one: ArrangedBot) =>
		"bot" in one ? (
			<ArrangedBotRow {...one} asking={asking} jobs={jobs} key={one.bot} model={model} root={root} />
		) : (
			<CoordinatorRow
				coordinator={one.coordinator}
				jobs={jobs}
				key={one.coordinator}
				model={model}
				talks={talks.filter(({ coordinator }) => coordinator === one.coordinator)}
				waits={waitsAt(one.coordinator)}
			/>
		);
	return (
		<>
			{asked.map((session) => (
				<PlaceOf
					key={session}
					onTold={(place) => setPlaces((now) => new Map(now).set(session, place))}
					session={session}
				/>
			))}
			{now.pinned.length === 0 ? null : (
				<div className={styles.pinned}>
					<GroupHead group={PINNED} />
					<InGroup value={{ id: PINNED }}>
						<ul aria-label={t("pinned")} className={styles.list}>
							{now.pinned.map(row)}
						</ul>
					</InGroup>
				</div>
			)}
			{now.sections.map((section) => (
				<Fragment key={section.id}>
					<GroupHead group={section.id} section={section} />
					<InGroup value={{ id: section.id }}>
						<ul aria-label={section.name} className={styles.list}>
							{(section.folded ? section.bots.filter(isBusy) : section.bots).map(row)}
						</ul>
					</InGroup>
				</Fragment>
			))}
			{now.pinned.length + now.sections.length === 0 ? null : <GroupHead group={REST} />}
			<Coordinators jobs={jobs} model={model} talks={talks} waitsAt={waitsAt} />
			<BotsBelow asking={asking} jobs={jobs} model={model} busy={busy} path={model.rootPath} workspace={root} />
		</>
	);
}

/** What waits for the reader over all projects. `isUnread`: some of it couldn't be read. */
type Waits = { readonly count: number; readonly isUnread: boolean };
const isWaited = (waits: Waits | undefined) => waits !== undefined && (waits.count > 0 || waits.isUnread);

function Coordinators({
	talks,
	jobs,
	model,
	waitsAt,
}: {
	readonly waitsAt: (coordinator: CoordinatorId) => Waits | undefined;
	readonly talks: readonly Talk[];
	readonly jobs: Jobs | undefined;
	readonly model: Model;
}) {
	const { t } = useMessages(messages);
	const waiting = useWaiting();
	const { now } = useArranging();
	const [all, setAll] = useState(false);
	const byId = Map.groupBy(
		talks.filter(({ coordinator }) => groupOf(now, coordinator) === REST),
		({ coordinator }) => coordinator,
	);
	if (byId.size === 0) return null;
	const rows = inOrder([...byId.values()], now, (own) => own[0]!.coordinator);
	const busy = (own: readonly Talk[]) =>
		isWaited(waitsAt(own[0]!.coordinator)) ||
		own.some(({ session }) => session !== null && waiting.has(session)) ||
		jobs?.running.some(({ coordinator }) => coordinator === own[0]!.coordinator) === true;
	const few = rows.filter((own, at) => at < FEW_COORDINATORS || busy(own));
	return (
		<InGroup value={{ id: REST, shown: rows.map((own) => ({ coordinator: own[0]!.coordinator })) }}>
			<ul aria-label={t("coordinators")} className={styles.list}>
				{(all ? rows : few).map((own) => (
					<CoordinatorRow
						coordinator={own[0]!.coordinator}
						jobs={jobs}
						key={own[0]!.coordinator}
						model={model}
						talks={own}
						waits={waitsAt(own[0]!.coordinator)}
					/>
				))}
				<Fold all={all} left={rows.length - few.length} setAll={setAll} />
			</ul>
		</InGroup>
	);
}

type CoordinatorProps = {
	readonly waits: Waits | undefined;
	readonly coordinator: CoordinatorId;
	readonly talks: readonly Talk[];
	readonly jobs: Jobs | undefined;
	readonly model: Model;
};

/** `talks`: its sessions the reader may open; none where they don't see the coordinator, and then nothing is told of it. */
function CoordinatorRow({ talks, ...rest }: CoordinatorProps) {
	const [picked] = usePreference(Picked);
	// The one the door shows.
	const talk = talks.find((one) => talkKey(one) === picked) ?? talks[0];
	return talk === undefined ? null : <SeenCoordinator {...rest} talk={talk} talks={talks} />;
}

function SeenCoordinator({ talk, talks, jobs, model, waits }: CoordinatorProps & { readonly talk: Talk }) {
	const { t } = useMessages(messages);
	const links = useLinks();
	const waiting = useWaiting();
	const { coordinator, place, name } = talk;
	const hold = useThing(CoordinatorKind, place, coordinator, PROFILE);
	const pausedHere = useAllPaused(place);
	const session = talk.session ?? undefined;
	const activity = useWorkspace(session, ACTIVITY);
	const data = hold.kind === "ready" ? hold.held.data : undefined;
	const paused = data?.paused === true || pausedHere;
	const its = (job: Job) => job.coordinator === coordinator;
	const running = jobs?.running.filter(its) ?? [];
	const asks = talks.find((one) => one.session !== null && waiting.has(one.session));
	const works = activity.kind === "ready" && activity.held.data.activity.attention === "working";
	const line = (): Line | undefined => {
		if (asks !== undefined) return { text: t("needsFor", asks.sessionName), needs: true };
		if (data === undefined || jobs === undefined) return undefined;
		if (works) return { text: t("working") };
		if (running.length > 0) {
			const stops = running.filter(isStopping).length;
			const works = running.length - stops;
			const parts = [works > 0 && t("atWork", works), stops > 0 && t("jobsStopping", stops)];
			return { text: parts.filter((part) => part !== false).join(", ") };
		}
		return restOf({ paused, done: jobs.done.find(isDone(its)), role: data.profile.role }, t);
	};
	const opens = asks?.session ?? session;
	const { start, error } = useMakeChat(place, coordinator, name, opens === undefined);
	const { t: c } = useMessages(chatMessages);
	const none = error ?? c(start === undefined ? "noChat" : "startChat");
	return (
		<Row
			chat={opens === undefined ? start : chatOf(opens, links)}
			large
			line={opens === undefined ? { text: none } : line()}
			look={data === undefined ? lookFrom(coordinator) : lookOf(coordinator, data.profile)}
			model={model}
			name={name}
			one={{ coordinator }}
			openPage={() => links.open({ kind: "thing", workspace: place, thing: coordinator }, TO_BOTS)}
			waits={waits}
			shows={opens}
			working={works}
		>
			{running.length === 0 ? null : <WorkingFor jobs={running} name={name} />}
		</Row>
	);
}

/** Who works for a coordinator now, on what and since when. */
function WorkingFor({ jobs, name }: { readonly jobs: readonly Job[]; readonly name: string }) {
	const { t } = useMessages(messages);
	const [all, setAll] = useState(false);
	const left = jobs.length - FEW_JOBS;
	return (
		<ul aria-label={t("workingFor", name)} className={styles.jobs}>
			{(all ? jobs : jobs.slice(0, FEW_JOBS)).map((job) => (
				<WorkingJob job={job} key={job.id} />
			))}
			{left > 0 && !all ? (
				<li className={styles.fold}>
					<Button density="compact" hierarchy="tertiary" onClick={() => setAll(true)}>
						{t("moreJobs", left)}
					</Button>
				</li>
			) : null}
		</ul>
	);
}

/** What a row says of a job at work. */
function saysOf(job: Job) {
	if (isStopping(job)) return "stopping";
	return job.state === "waiting" ? "waits" : job.state === "opening" ? "opening" : "workingOn";
}

function WorkingJob({ job }: { readonly job: Job }) {
	const { t } = useMessages(messages);
	const links = useLinks();
	const hold = useThing(BotKind, job.project, job.bot, FACE);
	const data = hold.kind === "ready" ? hold.held.data : undefined;
	const name = data?.name ?? job.projectName;
	const say = saysOf(job);
	const line = say === "workingOn" ? job.title : t(say, job.title);
	const row = (
		<>
			<Avatar
				look={data === undefined ? lookFrom(job.bot) : lookOf(job.bot, data.profile)}
				size={20}
				working={job.state === "running"}
			/>
			<span className={styles.words}>
				<span className={styles.name}>{name}</span>
				<span className={styles.line} data-needs={say === "waits" ? "" : undefined} data-rail-line="">
					{line}
				</span>
			</span>
			<TimeAgo at={sinceOf(job)} className={styles.time} />
		</>
	);
	return (
		<li data-rail-job={job.id}>
			{job.session === null || job.hidden ? (
				<span className={styles.job}>{row}</span>
			) : (
				<a className={styles.job} href={chatOf(job.session, links)} title={`${name}: ${line}`}>
					{row}
				</a>
			)}
		</li>
	);
}

type BelowProps = {
	readonly workspace: WorkspaceId;
	readonly path: readonly WorkspaceId[];
	readonly jobs: Jobs | undefined;
	readonly model: Model;
	/** The projects in which something waits for the reader or a job is at work. */
	readonly busy: ReadonlySet<WorkspaceId>;
	readonly asking: readonly Asking[];
};

/** The bots of the projects below a place; where the reader isn't in that place, those of the places in it that they are in. */
function BotsBelow({ workspace, path, asking, busy, jobs, model }: BelowProps) {
	const { t } = useMessages(messages);
	const { now } = useArranging();
	const list = useSelection(RailBots, { workspace, ...SCREEN });
	const outside = list.kind === "unavailable";
	const level = model.source.useLevel(outside ? workspace : undefined, path);
	const [all, setAll] = useState(false);
	const action = useAction();
	if (outside)
		return level.kind !== "ready"
			? null
			: level.value.children
					?.filter(({ kind }) => kind !== SessionWorkspace.name)
					.map((child) => (
						<BotsBelow
							asking={asking}
							jobs={jobs}
							key={child.workspace}
							model={model}
							busy={busy}
							path={[...path, child.workspace]}
							workspace={child.workspace}
						/>
					));
	if (list.kind !== "ready") return null;
	const { moreAfter } = list;
	const rows = inOrder(
		list.rows.filter(({ row }) => groupOf(now, row) === REST),
		now,
		({ row }) => row,
	);
	if (rows.length === 0 && !moreAfter) return null;
	const refs = rows.map(({ kind, row, parent }) => ({ bot: idOf(BotKind, { kind, thing: row })!, project: parent }));
	const shown = all ? rows : rows.filter(({ parent }, at) => at < FEW_BOTS || busy.has(parent));
	// Jobs and requests come whole, and say which bots are busy: of those not read yet only these are looked up.
	const read = new Set(list.rows.map(({ parent }) => parent));
	const beyond = moreAfter ? [...busy].filter((project) => !read.has(project)) : [];
	const left = rows.length - rows.filter(({ parent }, at) => at < FEW_BOTS || busy.has(parent)).length;
	return (
		<InGroup value={{ id: REST, shown: refs }}>
			<ul aria-label={t("bots")} className={styles.list}>
				{shown.map(({ kind, row, name, parent }) => (
					<BotRow
						asking={asking}
						bot={idOf(BotKind, { kind, thing: row })!}
						jobs={jobs}
						key={row}
						model={model}
						name={name}
						project={parent}
					/>
				))}
				<InGroup value={{ id: REST, unread: true }}>
					{beyond.map((project) => (
						<BotBeyond
							asking={asking}
							jobs={jobs}
							key={project}
							model={model}
							project={project}
							root={workspace}
						/>
					))}
				</InGroup>
				{all && moreAfter ? (
					<li className={styles.fold}>
						<Button hierarchy="tertiary" onClick={() => void action.run(list.more)} pending={action.pending}>
							{t("load")}
						</Button>
					</li>
				) : null}
				<Fold all={all} left={left} more={moreAfter} setAll={setAll} />
			</ul>
		</InGroup>
	);
}

/** A session that asks its reader something, and the project it is in. */
type Asking = { readonly session: SessionId; readonly name: string; readonly project: WorkspaceId };

/** Tells where a session is that asks something: its request names the session alone, and its bot may be folded. */
function PlaceOf({ session, onTold }: { readonly session: SessionId; readonly onTold: (place: Asking) => void }) {
	const hold = useWorkspace(session, INFO);
	const { parent, name } = hold.kind === "ready" ? hold.held.data.info : { parent: null, name: "" };
	const tell = useEffectEvent(onTold);
	useEffect(() => {
		if (parent !== null) tell({ session, name, project: parent });
	}, [session, name, parent]);
	return null;
}

/** The bot of `project`, which the list hasn't read yet; nothing where the project has none, isn't below `root`, or its bot is arranged. */
function BotBeyond({ project, root, ...rest }: Omit<BotProps, "bot"> & { readonly root: WorkspaceId }) {
	const { now } = useArranging();
	const located = useLocate({ kind: "workspace", workspace: project });
	const things = useThings(project, { kind: BotKind, from: "here" });
	if (located.kind !== "ready" || !located.path.some(({ workspace }) => workspace === root)) return null;
	const made = things.kind === "ready" ? things.rows[0] : undefined;
	const bot = made && idOf(BotKind, { kind: made.kind, thing: made.thing });
	if (made === undefined || bot === undefined || groupOf(now, bot) !== REST) return null;
	return <BotRow {...rest} bot={bot} name={made.name} project={project} />;
}

type BotProps = {
	readonly bot: BotId;
	readonly project: WorkspaceId;
	readonly asking: readonly Asking[];
	readonly jobs: Jobs | undefined;
	readonly model: Model;
};

/** A bot the reader arranged, held by itself: the list of all may not have come to it. Nothing where they can't see it below `root`. */
function ArrangedBotRow({ root, ...props }: BotProps & { readonly root: WorkspaceId }) {
	const hold = useThing(BotKind, props.project, props.bot, NAME);
	const at = useLocate({ kind: "workspace", workspace: props.project });
	const name = hold.kind === "ready" ? hold.held.data.name : undefined;
	if (name === undefined || at.kind !== "ready" || !at.path.some(({ workspace }) => workspace === root)) return null;
	return <BotRow {...props} name={name} />;
}

function BotRow({ bot, project, name, asking, jobs, model }: BotProps & { readonly name: string }) {
	const { t } = useMessages(messages);
	const links = useLinks();
	const requests = useRequests();
	const hold = useThing(BotKind, project, bot, PROFILE);
	const pausedHere = useAllPaused(project);
	const list = useSelection(BotSessions, { workspace: project, ...SCREEN });
	const data = hold.kind === "ready" ? hold.held.data : undefined;
	const paused = data?.paused === true || pausedHere;
	const sessions = list.kind === "ready" ? list.rows : [];
	const its = (job: Job) => job.project === project;
	const last = sessions[0] && sessionOf(sessions[0].row);
	/** A job without a session its reader can open is in the view beside the bot's chat, else beside its coordinator's. */
	const whereIs = (job: Job) => {
		if (!job.hidden && job.session !== null) return { session: job.session };
		const asker = jobs?.talks.find((one) => one.coordinator === job.coordinator && one.session !== null);
		return { beside: true, session: last ?? asker?.session ?? undefined };
	};
	const working = sessions.find(({ attention }) => attention === "working");
	const running = jobs?.running.find(its);

	const line = (): Line | undefined => {
		const failed = jobs?.needs.find(its);
		if (failed !== undefined) return { text: t("needsFor", failed.title), needs: true, ...whereIs(failed) };
		const asks = asking.find((one) => one.project === project);
		if (asks !== undefined) return { text: t("needsFor", asks.name), needs: true, session: asks.session };
		// Of the project itself: it is answered in the Inbox, for it has no session that shows it.
		const request = requests.find((one) => one.workspace === project && one.conversation === undefined);
		if (request !== undefined) {
			const to = { ...TO_CODING, piece: ["~inbox", request.request] };
			return { text: t("needs"), needs: true, href: links.href({ kind: "workspace", workspace: project }, to) };
		}
		if (data === undefined || jobs === undefined || list.kind === "loading") return undefined;
		if (running !== undefined) {
			return { text: t(saysOf(running), running.title), at: sinceOf(running), ...whereIs(running) };
		}
		if (working !== undefined) return { text: t("workingOn", working.name), session: sessionOf(working.row) };
		return restOf({ paused, done: jobs.done.find(isDone(its)), role: data.profile.role }, t);
	};
	const said = line();
	const session = said?.session ?? last;
	const start = links.href({ kind: "workspace", workspace: project }, TO_CODING);
	return (
		<Row
			chat={said?.href ?? (session === undefined ? start : chatOf(session, links, said?.beside))}
			line={said}
			look={data === undefined ? lookFrom(bot) : lookOf(bot, data.profile)}
			model={model}
			name={name}
			one={{ bot, project }}
			openPage={() => links.open({ kind: "workspace", workspace: project }, TO_BOTS)}
			shows={said?.href === undefined ? (session ?? project) : undefined}
			working={working !== undefined || running?.state === "running"}
		/>
	);
}

/** What a row says; `at`: since when. `session`, `href`: where that is; `beside`: in the view beside the chat. */
type Line = {
	readonly text: string;
	/** The reader has to do something. */
	readonly needs?: boolean;
	readonly at?: EpochMs;
	readonly session?: SessionId | undefined;
	readonly href?: string;
	readonly beside?: boolean;
};

const chatOf = (session: SessionId, links: ReturnType<typeof useLinks>, beside = false) =>
	links.href({ kind: "workspace", workspace: session }, { ...TO_CODING, ...(beside && { piece: SIDE_PIECE }) });

const sinceOf = ({ state, openedAt, changedAt }: Job): EpochMs =>
	state === "running" && openedAt !== null ? openedAt : changedAt;

const isDone = (its: (job: Job) => boolean) => (job: Job) => its(job) && job.closed?.outcome === "accepted";

/** What is said of a bot that does nothing now; nothing where there is nothing to say. */
function restOf(
	{ paused, done, role }: { readonly paused: boolean; readonly done: Job | undefined; readonly role: string },
	t: Words,
): Line | undefined {
	if (paused) return { text: t("paused") };
	if (done !== undefined) return { text: t("lastDone", done.title), at: done.changedAt };
	return role === "" ? undefined : { text: role };
}

/** `chat`: its address, or what starts one; undefined where there is none to open. `shows`: what it opens, for the mark of what is open now. */
function Row({
	one,
	name,
	look,
	line,
	chat,
	openPage,
	waits,
	shows,
	model,
	working,
	large = false,
	children,
}: {
	readonly one: ArrangedBot;
	readonly name: string;
	readonly look: Look;
	readonly line: Line | undefined;
	readonly chat: string | (() => Promise<void>) | undefined;
	readonly openPage: () => void;
	readonly waits?: Waits | undefined;
	readonly shows: SessionId | WorkspaceId | undefined;
	readonly model: Model;
	readonly working: boolean;
	readonly large?: boolean;
	readonly children?: ReactNode;
}) {
	const { t: c } = useMessages(chatMessages);
	const current = model.state.useSelected({ kind: "workspace", workspace: shows } as RailRow);
	const moves = useMoves(one, name, openPage);
	const at = useRef<HTMLLIElement>(null);
	useTellRail(at, waits !== undefined);
	const count = waits?.count ?? 0;
	const number = count > MOST ? `${MOST}+` : String(count);
	const link = {
		...moves.link,
		"aria-current": current ? ("page" as const) : undefined,
		className: styles.chat,
		"data-rail-chat": "",
	};
	const inside = (
		<>
			<Avatar look={look} size={large ? 44 : 28} working={working} />
			<span className={styles.words}>
				<span className={styles.name} title={name}>
					{name}
				</span>
				{line === undefined ? null : (
					<span
						className={styles.line}
						data-needs={line.needs ? "" : undefined}
						data-rail-line=""
						title={line.text}
					>
						{line.text}
					</span>
				)}
			</span>
			{line?.at === undefined ? null : <TimeAgo at={line.at} className={styles.time} data-rail-time="" />}
			{isWaited(waits) ? (
				<span
					aria-label={[count > 0 && c("waits", number), waits?.isUnread && c("unread")].filter(Boolean).join(". ")}
					className={styles.badge}
					data-rail-waits=""
					role="img"
				>
					{count > 0 ? number : ""}
					{waits?.isUnread ? "?" : ""}
				</span>
			) : null}
		</>
	);
	return (
		<li data-rail-bot={name} data-rail-thing={thingOf(one)} data-rail-unread={moves.unread} ref={at}>
			<div
				{...moves.row}
				className={styles.row}
				data-current={current ? "" : undefined}
				data-large={large ? "" : undefined}
			>
				{typeof chat === "string" ? (
					<a {...link} href={chat}>
						{inside}
					</a>
				) : (
					<button {...link} aria-disabled={chat === undefined} onClick={() => void chat?.()} type="button">
						{inside}
					</button>
				)}
				<span className={styles.ends}>{moves.menu}</span>
			</div>
			{children}
		</li>
	);
}

/** `left`: how many rows are folded. `more`: and some that aren't read yet. */
function Fold({
	all,
	left,
	more = false,
	setAll,
}: {
	readonly all: boolean;
	readonly left: number;
	readonly more?: boolean;
	readonly setAll: (all: boolean) => void;
}) {
	const { t } = useMessages(messages);
	if (left <= 0 && !more) return null;
	return (
		<li className={styles.fold} data-rail-fold="">
			<Button aria-expanded={all} hierarchy="tertiary" onClick={() => setAll(!all)}>
				{all ? t("less") : t("more", more ? `${left}+` : String(left))}
			</Button>
		</li>
	);
}
