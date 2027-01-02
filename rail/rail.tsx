// The bots in the coding app's rail: those its reader pinned and put into sections of their own, then the other coordinators.
// Any other project's bot has its project's row in the tree below (`tree.tsx`), and one here only while that row can't tell
// what its reader should know. All of it is what the door and the Bots app read too, each as
// its reader may see it: an arrangement names bots, and each one named is read like any other.
import { Button } from "@earendil-works/elanor-react";
import { idOf, type SessionId, sessionOf, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { CodingApp } from "@earendil-works/pi-roam/v1/coding";
import {
	type Destination,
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
import {
	type ComponentProps,
	createContext,
	Fragment,
	type ReactNode,
	useContext,
	useEffect,
	useEffectEvent,
	useLayoutEffect,
	useRef,
	useState,
} from "react";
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
	type Look,
	WorkingSessions,
} from "../contract.ts";
import { chiefOf, Picked, type Talk, Talks } from "../door/contract.ts";
import { botsPlugin } from "../plugin.ts";
import { SIDE_PIECE } from "../side/side.tsx";
import { Avatar } from "../view/avatar.tsx";
import { lookOf, useAllPaused } from "../view/data.ts";
import { lookFrom } from "../view/look.ts";
import { type Mood, stateOf } from "../view/state.ts";
import { type TodayRead, useCoordinatorState, useKnown, useToday } from "../view/states.tsx";
import { useRequests, useWaiting, WaitingSessions } from "../view/waiting.tsx";
import { groupOf, inOrder, PINNED, REST, thingOf } from "./arrange.ts";
import { ArrangeSheet, Arranging, GroupHead, InGroup, useArranging, useMoves } from "./arranging.tsx";
import type { ArrangedBot } from "./contract.ts";
import { type Face, Faces } from "./faces.ts";
import { type Lead, useAnswerMenus } from "./menu.ts";
import { messages } from "./messages.ts";
import styles from "./rail.module.css";
import { type Asking, botLines, failureOf, jobOf, type Known, type Line, needOf } from "./says.ts";
import { type Shown, useDrawn, useTellTree } from "./tree.tsx";
import { untoldOf } from "./untold.ts";

type RailProps = ComponentProps<CodingRailSection["component"]>;
type Model = RailProps["model"];

/** The rail's own, so that a move in the app asks for no new list. */
const SCREEN = { screen: botsPlugin.id("rail") } as const;
const TALKS = ["talks"] as const;
const FACES = ["faces"] as const;
const PROFILE = ["profile", "paused"] as const;
const NAME = ["name"] as const;
const INFO = ["info"] as const;
const TO_BOTS = { kind: "app", app: BotsApp } as const;
const TO_CODING = { kind: "app", app: CodingApp } as const;
const MOST = 99;
const FEW_COORDINATORS = 3;
const NOTHING_SAID = stateOf<Line>({});

export function BotsRail(props: RailProps) {
	return <RailWithToday {...props} today={useToday()} />;
}

export function RailWithToday({ today, ...props }: RailProps & { today: TodayRead }) {
	return (
		<WaitingSessions>
			<Arranging>
				<Titled>
					<Bots {...props} today={today} />
				</Titled>
			</Arranging>
		</WaitingSessions>
	);
}

const CountRow = createContext<(by: number) => void>(() => {});
function useCounted(): void {
	const countRow = useContext(CountRow);
	useLayoutEffect(() => {
		countRow(1);
		return () => countRow(-1);
	}, [countRow]);
}

/** The group's heading, once it has a row or a section. The rail's own `title` would also stand where there is no bot. */
function Titled({ children }: { readonly children: ReactNode }) {
	const { t } = useMessages(chatMessages);
	const { now } = useArranging();
	const [rows, setRows] = useState(0);
	const [count] = useState(() => (by: number) => setRows((had) => had + by));
	return (
		<CountRow value={count}>
			{rows + now.sections.length === 0 ? null : <h3 className={styles.title}>{t("bots")}</h3>}
			{children}
		</CountRow>
	);
}

function Bots({ root, model, today }: RailProps & { today: TodayRead }) {
	const { t } = useMessages(messages);
	const told = useHeld(Talks, {}, TALKS);
	const { needs: all, known: jobs, isPending: readingNeeds } = useKnown(today);
	const { jobs: needs, requests: asks, error: unread } = all;
	const [picked] = usePreference(Picked);
	const waiting = useWaiting();
	const requests = useRequests();
	const { now } = useArranging();
	const [places, setPlaces] = useState<ReadonlyMap<SessionId, Asking | null>>(new Map());
	const talks = told.kind === "ready" ? told.held.data.talks : [];
	const running = today?.running ?? [];
	const chief = chiefOf(talks, picked);
	const waits: Waits = { count: needs.length + asks.length, isUnread: unread !== undefined };
	const waitsAt = (coordinator: CoordinatorId) => (coordinator === chief ? waits : undefined);
	const asked = [...new Set(requests.flatMap(({ session }) => session ?? []))];
	const asking = asked.flatMap((session) => places.get(session) ?? []);
	const waited = new Set<WorkspaceId>([
		...[...asking, ...needs].map(({ project }) => project),
		...requests.flatMap(({ session, workspace }) => (session === null ? [workspace] : [])),
	]);
	const working = running.map(({ project }) => project);
	const busy = new Set([...waited, ...working]);
	const faces = useHeld(Faces, {}, FACES);
	const known = faces.kind === "ready" ? faces.held.data.faces : [];
	// No row in the tree is theirs: their reader can't open the project, or the rail is the project's own.
	const alone = known.flatMap(({ alone, bot, project }) => (alone || project === root ? [{ bot, project }] : []));
	const open = new Map(known.flatMap((face) => (face.alone ? [] : [[face.project, face]])));
	const drawn = useDrawn();
	const isReading = faces.kind === "loading";
	const level = model.source.useLevel(root, model.rootPath);
	const untold = untoldOf({
		needs: waited,
		working,
		isRead: level.kind !== "loading" && !isReading,
		tells: (project) => drawn[project] !== undefined && drawn[project] > 0 && open.has(project),
	});
	for (const { project } of alone) untold.delete(project);
	const others = alone.filter(({ bot }) => groupOf(now, bot) === REST);
	const sessions = useSelection(WorkingSessions, { workspace: root, ...SCREEN });
	// Who isn't in the rail's own place is told of each project they are in.
	const isGuest = sessions.kind !== "ready" && sessions.kind !== "loading";
	const [there, setThere] = useState<ReadonlyMap<WorkspaceId, string | undefined>>(new Map());
	const workingIn = (project: WorkspaceId) =>
		sessions.kind === "ready"
			? sessions.rows.find(({ parent }) => parent === project)?.name
			: isGuest
				? there.get(project)
				: undefined;
	const facts = {
		...{ ...jobs, readingNeeds, asking },
		findingAsks: asked.some((session) => !places.has(session)),
		talks: told.kind === "loading" ? undefined : talks,
	};
	const tree = useTree(facts, workingIn, isReading ? undefined : [...open.values()]);
	type Chat = { project: WorkspaceId; tell: (lead: Lead | undefined) => void };
	const [chat, setChat] = useState<Chat>();
	const pending = useRef<Chat | undefined>(undefined);
	useLayoutEffect(() => () => pending.current?.tell(undefined), []);
	const [arranged, arrange] = useState<WorkspaceId>();
	useAnswerMenus({
		has: (project) => open.has(project),
		chat: (project) =>
			new Promise((tell) => {
				pending.current?.tell(undefined);
				pending.current = { project, tell };
				setChat(pending.current);
			}),
		arrange,
	});
	const sheet = arranged === undefined ? undefined : tree.get(arranged);
	const isBusy = (one: ArrangedBot) =>
		"bot" in one
			? busy.has(one.project)
			: isWaited(waitsAt(one.coordinator)) ||
				running.some(({ coordinator }) => coordinator === one.coordinator) ||
				talks.some(
					({ coordinator, session }) =>
						coordinator === one.coordinator && session !== null && waiting.has(session),
				);
	const row = (one: ArrangedBot) =>
		"bot" in one ? (
			<ArrangedBotRow {...one} known={facts} key={one.bot} model={model} root={root} />
		) : (
			<CoordinatorRow
				coordinator={one.coordinator}
				known={jobs}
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
					onTold={(place) => setPlaces((now) => new Map(now).set(session, place ?? now.get(session) ?? null))}
					session={session}
				/>
			))}
			{isGuest
				? [...open.keys()].map((project) => (
						<WorkingIn
							key={project}
							onTold={(name) => setThere((now) => new Map(now).set(project, name))}
							project={project}
						/>
					))
				: null}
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
			<Coordinators known={jobs} model={model} talks={talks} waitsAt={waitsAt} />
			{others.length + untold.size === 0 ? null : (
				<InGroup value={{ id: REST, passing: true }}>
					<ul aria-label={t("bots")} className={styles.list}>
						{others.map(row)}
						{[...untold].map((project) => (
							<UntoldBot known={facts} key={project} model={model} project={project} root={root} />
						))}
					</ul>
				</InGroup>
			)}
			{chat === undefined ? null : (
				<FindChat
					known={facts}
					key={chat.project}
					onFound={(lead) => {
						if (pending.current !== chat) return;
						chat.tell(lead);
						pending.current = undefined;
						setChat(undefined);
					}}
					project={chat.project}
				/>
			)}
			{sheet === undefined ? null : (
				<ArrangeSheet
					line={sheet.whole}
					name={sheet.name}
					onClose={() => arrange(undefined)}
					one={{ bot: sheet.bot, project: arranged! }}
				/>
			)}
		</>
	);
}

type RailKnown = Known & {
	readonly readingNeeds: boolean;
	/** The project of a session that asks isn't known yet. One that can't be read counts as known: nothing waits for it. */
	readonly findingAsks: boolean;
	readonly talks: readonly Talk[] | undefined;
};

/** Tells the tree's rows what they show of their bots, and answers it. `faces`: undefined while they are read. */
function useTree(
	known: RailKnown,
	workingIn: (project: WorkspaceId) => string | undefined,
	faces: readonly Face[] | undefined,
): ReadonlyMap<WorkspaceId, Shown> {
	const { t } = useMessages(messages);
	const shown = (faces ?? []).map((face): [WorkspaceId, Shown] => {
		const { project, bot, name, paused, role } = face;
		const { mood, line } = stateOf(botLines(project, known, { paused, role, session: workingIn(project) }, t));
		const { short: says, text: whole, needs = false } = line ?? { short: "", text: "" };
		return [project, { bot, name, look: lookOf(bot, face), says, whole, needs, mood }];
	});
	useTellTree(faces === undefined ? "loading" : Object.fromEntries(shown));
	return new Map(shown);
}

/** What waits for the reader over all projects. `isUnread`: some of it couldn't be read. */
type Waits = { readonly count: number; readonly isUnread: boolean };
const isWaited = (waits: Waits | undefined) => waits !== undefined && (waits.count > 0 || waits.isUnread);

function Coordinators({
	talks,
	known,
	model,
	waitsAt,
}: {
	readonly waitsAt: (coordinator: CoordinatorId) => Waits | undefined;
	readonly talks: readonly Talk[];
	readonly known: JobsKnown;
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
		known.running?.some(({ coordinator }) => coordinator === own[0]!.coordinator) === true;
	const few = rows.filter((own, at) => at < FEW_COORDINATORS || busy(own));
	return (
		<InGroup value={{ id: REST, shown: rows.map((own) => ({ coordinator: own[0]!.coordinator })) }}>
			<ul aria-label={t("coordinators")} className={styles.list}>
				{(all ? rows : few).map((own) => (
					<CoordinatorRow
						coordinator={own[0]!.coordinator}
						known={known}
						key={own[0]!.coordinator}
						model={model}
						talks={own}
						waits={waitsAt(own[0]!.coordinator)}
					/>
				))}
				{rows.length > few.length ? (
					<Fold all={all} label={t("more", String(rows.length - few.length))} setAll={setAll} />
				) : null}
			</ul>
		</InGroup>
	);
}

type JobsKnown = Omit<Known, "asking">;
type CoordinatorProps = {
	readonly waits: Waits | undefined;
	readonly coordinator: CoordinatorId;
	readonly talks: readonly Talk[];
	readonly known: JobsKnown;
	readonly model: Model;
};

/** `talks`: its sessions the reader may open; none where they don't see the coordinator, and then nothing is told of it. */
function CoordinatorRow(props: CoordinatorProps) {
	const [first] = props.talks;
	return first === undefined ? null : <SeenCoordinator {...props} first={first} />;
}

function SeenCoordinator({
	first: { coordinator, place, name },
	talks,
	known,
	model,
	waits,
}: CoordinatorProps & { readonly first: Talk }) {
	const links = useLinks();
	const hold = useThing(CoordinatorKind, place, coordinator, PROFILE);
	const pausedHere = useAllPaused(place);
	const data = hold.kind === "ready" ? hold.held.data : undefined;
	const about = { paused: data?.paused === true || pausedHere, role: data?.profile.role ?? "" };
	const { talk, asks, state } = useCoordinatorState({ coordinator, talks, known }, about);
	const opens = asks?.session ?? talk?.session ?? undefined;
	const isRead = state.mood === "needs" || (data !== undefined && known.running !== undefined);
	const { mood, line } = isRead ? state : NOTHING_SAID;
	const { start, error } = useMakeChat(place, coordinator, name, opens === undefined);
	const { t: c } = useMessages(chatMessages);
	const none = error ?? c(start === undefined ? "noChat" : "startChat");
	return (
		<Row
			chat={opens === undefined ? start : links.href({ kind: "workspace", workspace: opens }, TO_CODING)}
			large
			line={opens === undefined ? { text: none, short: "" } : line}
			look={data === undefined ? lookFrom(coordinator) : lookOf(coordinator, data.profile)}
			model={model}
			mood={opens === undefined ? "idle" : mood}
			name={name}
			one={{ coordinator }}
			openPage={() => links.open({ kind: "thing", workspace: place, thing: coordinator }, TO_BOTS)}
			waits={waits}
			shows={opens}
		/>
	);
}

/** Tells the name of a session at work in the project. */
function WorkingIn({
	project,
	onTold,
}: {
	readonly project: WorkspaceId;
	readonly onTold: (name: string | undefined) => void;
}) {
	const list = useSelection(WorkingSessions, { workspace: project, ...SCREEN });
	const name = list.kind === "ready" ? list.rows.find(({ parent }) => parent === project)?.name : undefined;
	const tell = useEffectEvent(onTold);
	useEffect(() => tell(name), [name]);
	return null;
}

/** Tells where a session is that asks something: its request names the session alone. Null where that can't be read. */
function PlaceOf({
	session,
	onTold,
}: {
	readonly session: SessionId;
	readonly onTold: (place: Asking | null) => void;
}) {
	const hold = useWorkspace(session, INFO);
	const { parent, name } = hold.kind === "ready" ? hold.held.data.info : { parent: null, name: "" };
	const isRead = hold.kind !== "loading";
	const tell = useEffectEvent(onTold);
	useEffect(() => {
		if (isRead) tell(parent === null ? null : { session, name, project: parent });
	}, [isRead, session, name, parent]);
	return null;
}

/** The bot of `project`, looked up by itself; nothing where the project has none, isn't below `root`, or its bot is arranged. */
function UntoldBot({ project, root, ...rest }: Omit<BotProps, "bot"> & { readonly root: WorkspaceId }) {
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
	readonly known: RailKnown;
	readonly model: Model;
};

/** A bot held by itself. Nothing where its reader can't see it below `root`. */
function ArrangedBotRow({ root, ...props }: BotProps & { readonly root: WorkspaceId }) {
	const hold = useThing(BotKind, props.project, props.bot, NAME);
	// The bot itself: its reader may not be let into its project.
	const at = useLocate({ kind: "thing", workspace: props.project, thing: props.bot });
	const name = hold.kind === "ready" ? hold.held.data.name : undefined;
	if (name === undefined || at.kind !== "ready" || !at.path.some(({ workspace }) => workspace === root)) return null;
	return <BotRow {...props} name={name} />;
}

/** Where a project's bot's chat is: the session that is about what it does now, else the last active one. */
function useLead(project: WorkspaceId, known: RailKnown) {
	const { t } = useMessages(messages);
	const list = useSelection(BotSessions, { workspace: project, ...SCREEN });
	const sessions = list.kind === "ready" ? list.rows : [];
	const last = sessions[0] && sessionOf(sessions[0].row);
	const working = sessions.find(({ attention }) => attention === "working");
	const isRead = !known.readingNeeds && known.running !== undefined && list.kind !== "loading";
	const need = needOf(project, known, t);
	const failed = failureOf(project, known, t);
	const job = jobOf(project, known, t, true) ?? jobOf(project, known, t);
	const from = (need ?? failed ?? (isRead ? job : undefined))?.from;
	const at = working && sessionOf(working.row);
	const inChat = (session: SessionId | undefined, beside = false): Lead =>
		session === undefined ? { workspace: project, to: TO_CODING } : { workspace: session, to: toChat(beside) };
	const leadOf = (from: NonNullable<Line["from"]>): Lead | undefined => {
		if ("request" in from) return { workspace: project, to: { ...TO_CODING, piece: ["~inbox", from.request] } };
		if ("session" in from) return inChat(from.session);
		const { job } = from;
		if (!job.hidden && job.session !== null) return inChat(job.session);
		// A job without a session its reader can open is in the view beside the bot's chat, else beside its coordinator's.
		if (list.kind === "loading" || (last === undefined && known.talks === undefined)) return undefined;
		const asker = known.talks?.find((one) => one.coordinator === job.coordinator && one.session !== null);
		return inChat(last ?? asker?.session ?? undefined, true);
	};
	// Before all that waits is known, where it waits isn't: what is known so far may be another job's.
	const isFinal = !known.readingNeeds && !known.findingAsks;
	const lead = !isFinal ? undefined : from !== undefined ? leadOf(from) : isRead ? inChat(at ?? last) : undefined;
	return {
		lead,
		isRead,
		/** What is known before all is read. */
		first: { needs: need, failed },
		session: working?.name,
		inInbox: from !== undefined && "request" in from,
	};
}

/** Finds a bot's chat for the menu of its project, which reads nothing by itself. */
function FindChat({
	project,
	known,
	onFound,
}: Pick<BotProps, "project" | "known"> & { readonly onFound: (lead: Lead) => void }) {
	const { lead } = useLead(project, known);
	const tell = useEffectEvent(onFound);
	useEffect(() => {
		if (lead !== undefined) tell(lead);
	}, [lead]);
	return null;
}

function BotRow({ bot, project, name, known, model }: BotProps & { readonly name: string }) {
	const { t } = useMessages(messages);
	const links = useLinks();
	const hold = useThing(BotKind, project, bot, PROFILE);
	const pausedHere = useAllPaused(project);
	const home = useWorkspace(project, INFO);
	const projectName = home.kind === "ready" ? home.held.data.info.name : name;
	const { first, lead, isRead, session, inInbox } = useLead(project, known);
	const data = hold.kind === "ready" ? hold.held.data : undefined;
	const paused = data?.paused === true || pausedHere;
	const about = { paused, session, role: data?.profile.role ?? "" };
	const { mood, line } = stateOf(data !== undefined && isRead ? botLines(project, known, about, t) : first);
	return (
		<Row
			chat={lead && links.href({ kind: "workspace", workspace: lead.workspace }, lead.to)}
			line={line}
			look={data === undefined ? lookFrom(bot) : lookOf(bot, data.profile)}
			model={model}
			mood={mood}
			name={name}
			one={{ bot, project }}
			openPage={() => links.open({ kind: "workspace", workspace: project }, TO_BOTS)}
			projectName={projectName === name ? undefined : projectName}
			shows={inInbox ? undefined : lead?.workspace}
		/>
	);
}

/** `beside`: with the view beside the chat open. */
const toChat = (beside: boolean): Destination => ({ ...TO_CODING, ...(beside && { piece: SIDE_PIECE }) });

/** `chat`: its address, or what starts one; undefined where there is none to open. `shows`: what it opens, for the mark of what is open now. */
function Row({
	one,
	name,
	projectName,
	look,
	line,
	chat,
	openPage,
	waits,
	shows,
	model,
	mood,
	large = false,
}: {
	readonly one: ArrangedBot;
	readonly name: string;
	/** Its project's, where that has another name. */
	readonly projectName?: string | undefined;
	readonly look: Look;
	readonly line: Line | undefined;
	readonly chat: string | (() => Promise<void>) | undefined;
	readonly openPage: () => void;
	readonly waits?: Waits | undefined;
	readonly shows: SessionId | WorkspaceId | undefined;
	readonly model: Model;
	readonly mood: Mood;
	readonly large?: boolean;
}) {
	const { t: c } = useMessages(chatMessages);
	const current = model.state.useSelected({ kind: "workspace", workspace: shows } as RailRow);
	const moves = useMoves(one, name, openPage);
	const at = useRef<HTMLLIElement>(null);
	useTellRail(at, waits !== undefined);
	useCounted();
	const count = waits?.count ?? 0;
	const number = count > MOST ? `${MOST}+` : String(count);
	const link = {
		...moves.link,
		// Not aria-current: the rail's own row of the session has that.
		"aria-description": current ? c("openNow") : undefined,
		className: styles.chat,
		"data-rail-chat": "",
	};
	const inside = (
		<>
			<Avatar look={look} mood={mood} size={large ? 44 : 28} />
			<span className={styles.words}>
				<span className={styles.name} title={projectName === undefined ? name : `${name} · ${projectName}`}>
					<span>{name}</span>
					{projectName === undefined ? null : <span className={styles.project}>{` · ${projectName}`}</span>}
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
		<li data-rail-bot={name} data-rail-thing={thingOf(one)} data-rail-passing={moves.passing} ref={at}>
			<div
				{...moves.row}
				className={styles.row}
				data-current={current ? "" : undefined}
				data-large={large ? "" : undefined}
			>
				{typeof chat === "string" || (chat === undefined && "bot" in one) ? (
					<a {...link} aria-disabled={chat === undefined || undefined} href={chat} tabIndex={0}>
						{inside}
					</a>
				) : (
					<button {...link} aria-disabled={chat === undefined} onClick={() => void chat?.()} type="button">
						{inside}
					</button>
				)}
				<span className={styles.ends}>{moves.menu}</span>
			</div>
		</li>
	);
}

/** `label`: what it opens. */
function Fold({
	all,
	label,
	setAll,
}: {
	readonly all: boolean;
	readonly label: string;
	readonly setAll: (all: boolean) => void;
}) {
	const { t } = useMessages(messages);
	return (
		<li className={styles.fold} data-rail-fold="">
			<Button aria-expanded={all} hierarchy="tertiary" onClick={() => setAll(!all)}>
				{all ? t("less") : label}
			</Button>
		</li>
	);
}
