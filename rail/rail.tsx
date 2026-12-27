// The bots in the coding app's rail: the coordinators, under each who works for it now, then the projects' bots. All of it is
// what the door and the Bots app read too, each as its reader may see it.
import { Button } from "@earendil-works/elanor-react";
import {
	type EpochMs,
	idOf,
	type SelectionRow,
	type SessionId,
	sessionOf,
	type ThingId,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { CodingApp } from "@earendil-works/pi-roam/v1/coding";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	SmartToyIcon,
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
import { type ComponentProps, type ReactNode, useEffect, useEffectEvent, useState } from "react";
import { BotKind, BotSessions, BotsApp, CoordinatorKind, type Job, type Look, RailBots } from "../contract.ts";
import { Picked, type Talk, Talks, Today, talkKey } from "../door/contract.ts";
import { useDoneToday } from "../door/done.ts";
import { botsPlugin } from "../plugin.ts";
import { Avatar } from "../view/avatar.tsx";
import { isStopping, lookOf, useAllPaused } from "../view/data.ts";
import { lookFrom } from "../view/look.ts";
import { useNeeds } from "../view/needs.tsx";
import { useRequests, useWaiting, WaitingSessions } from "../view/waiting.tsx";
import { messages, type Words } from "./messages.ts";
import styles from "./rail.module.css";

type RailProps = ComponentProps<CodingRailSection["component"]>;
type Model = RailProps["model"];

/** The rail's own, so that a move in the app asks for no new list. */
const SCREEN = { screen: botsPlugin.id("rail") } as const;
const TALKS = ["talks"] as const;
const TODAY = ["running", "done"] as const;
const PROFILE = ["profile", "paused"] as const;
const FACE = ["name", "profile"] as const;
const ACTIVITY = ["activity"] as const;
const INFO = ["info"] as const;
const TO_BOTS = { kind: "app", app: BotsApp } as const;
const TO_CODING = { kind: "app", app: CodingApp } as const;
const FEW_COORDINATORS = 3;
const FEW_BOTS = 5;
const FEW_JOBS = 3;

export function BotsRail(props: RailProps) {
	return (
		<WaitingSessions>
			<Bots {...props} />
		</WaitingSessions>
	);
}

/** The jobs its reader may see: those that need them, those at work and those done today; undefined while they are read. */
type Jobs = { readonly needs: readonly Job[]; readonly running: readonly Job[]; readonly done: readonly Job[] };

function Bots({ root, model }: RailProps) {
	const told = useHeld(Talks, {}, TALKS);
	const today = useHeld(Today, {}, TODAY);
	const { jobs: needs } = useNeeds();
	const talks = told.kind === "ready" ? told.held.data.talks : [];
	const lists = today.kind === "ready" ? today.held.data : { running: [], done: [] };
	const done = useDoneToday(lists.done);
	const jobs = today.kind === "loading" ? undefined : { ...lists, done, needs };
	return (
		<>
			<Coordinators jobs={jobs} model={model} talks={talks} />
			<BotsBelow jobs={jobs} model={model} path={model.rootPath} workspace={root} />
		</>
	);
}

function Coordinators({
	talks,
	jobs,
	model,
}: {
	readonly talks: readonly Talk[];
	readonly jobs: Jobs | undefined;
	readonly model: Model;
}) {
	const { t } = useMessages(messages);
	const waiting = useWaiting();
	const [picked] = usePreference(Picked);
	const [all, setAll] = useState(false);
	const byId = Map.groupBy(talks, ({ coordinator }) => coordinator);
	if (byId.size === 0) return null;
	const rows = [...byId.values()];
	const busy = (own: readonly Talk[]) =>
		own.some(({ session }) => session !== null && waiting.has(session)) ||
		jobs?.running.some(({ coordinator }) => coordinator === own[0]!.coordinator) === true;
	const few = rows.filter((own, at) => at < FEW_COORDINATORS || busy(own));
	return (
		<ul aria-label={t("coordinators")} className={styles.list}>
			{(all ? rows : few).map((own) => (
				<CoordinatorRow
					jobs={jobs}
					key={own[0]!.coordinator}
					model={model}
					talk={own.find((one) => talkKey(one) === picked) ?? own[0]!}
					talks={own}
				/>
			))}
			<Fold all={all} left={rows.length - few.length} setAll={setAll} />
		</ul>
	);
}

/** `talks`: its sessions the reader may open. `talk`: the one of them the door shows. */
function CoordinatorRow({
	talk,
	talks,
	jobs,
	model,
}: {
	readonly talk: Talk;
	readonly talks: readonly Talk[];
	readonly jobs: Jobs | undefined;
	readonly model: Model;
}) {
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
	const page = links.href({ kind: "thing", workspace: place, thing: coordinator }, TO_BOTS);
	const line = (): Line | undefined => {
		if (asks !== undefined) return { text: t("needsFor", asks.sessionName) };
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
	return (
		<Row
			chat={opens === undefined ? page : chatOf(opens, links)}
			large
			line={line()}
			look={data === undefined ? lookFrom(coordinator) : lookOf(coordinator, data.profile)}
			model={model}
			name={name}
			page={page}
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
				<span className={styles.line} data-rail-line="">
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
};

/** The bots of the projects below a place; where the reader isn't in that place, those of the places in it that they are in. */
function BotsBelow({ workspace, path, jobs, model }: BelowProps) {
	const { t } = useMessages(messages);
	const requests = useRequests();
	const list = useSelection(RailBots, { workspace, ...SCREEN });
	const outside = list.kind === "unavailable";
	const level = model.source.useLevel(outside ? workspace : undefined, path);
	const [all, setAll] = useState(false);
	const [places, setPlaces] = useState<ReadonlyMap<SessionId, Asking>>(new Map());
	const action = useAction();
	if (outside)
		return level.kind !== "ready"
			? null
			: level.value.children
					?.filter(({ kind }) => kind !== SessionWorkspace.name)
					.map((child) => (
						<BotsBelow
							jobs={jobs}
							key={child.workspace}
							model={model}
							path={[...path, child.workspace]}
							workspace={child.workspace}
						/>
					));
	if (list.kind !== "ready" || list.rows.length === 0) return null;
	const { rows, moreAfter } = list;
	const asked = [...new Set(requests.flatMap(({ conversation }) => conversation?.session ?? []))];
	const asking = asked.flatMap((session) => places.get(session) ?? []);
	const busy = new Set<WorkspaceId>([
		...asking.map(({ project }) => project),
		...[...(jobs?.needs ?? []), ...(jobs?.running ?? [])].map(({ project }) => project),
		...requests.map((one) => one.workspace),
	]);
	const shown = all ? rows : rows.filter(({ parent }, at) => at < FEW_BOTS || busy.has(parent));
	// Jobs and requests come whole, and say which bots are busy: of those not read yet only these are looked up.
	const read = new Set(rows.map(({ parent }) => parent));
	const beyond = moreAfter ? [...busy].filter((project) => !read.has(project)) : [];
	const left = rows.length - rows.filter(({ parent }, at) => at < FEW_BOTS || busy.has(parent)).length;
	return (
		<ul aria-label={t("bots")} className={styles.list}>
			{asked.map((session) => (
				<PlaceOf
					key={session}
					onTold={(place) => setPlaces((now) => new Map(now).set(session, place))}
					session={session}
				/>
			))}
			{shown.map((row) => (
				<BotRow asking={asking} jobs={jobs} key={row.row} model={model} row={row} />
			))}
			{beyond.map((project) => (
				<BotBeyond asking={asking} jobs={jobs} key={project} model={model} project={project} root={workspace} />
			))}
			{all && moreAfter ? (
				<li className={styles.fold}>
					<Button hierarchy="tertiary" onClick={() => void action.run(list.more)} pending={action.pending}>
						{t("load")}
					</Button>
				</li>
			) : null}
			<Fold all={all} left={left} more={moreAfter} setAll={setAll} />
		</ul>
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

/** The bot of `project`, which the list hasn't read yet; nothing where the project has none or isn't below `root`. */
function BotBeyond({
	project,
	root,
	...rest
}: Omit<BotRowProps, "row"> & { readonly project: WorkspaceId; readonly root: WorkspaceId }) {
	const located = useLocate({ kind: "workspace", workspace: project });
	const things = useThings(project, { kind: BotKind, from: "here" });
	if (located.kind !== "ready" || !located.path.some(({ workspace }) => workspace === root)) return null;
	const bot = things.kind === "ready" ? things.rows[0] : undefined;
	return bot === undefined ? null : (
		<BotRow {...rest} row={{ row: bot.thing, kind: bot.kind, name: bot.name, parent: project }} />
	);
}

type BotRowProps = {
	readonly row: Pick<SelectionRow<ThingId>, "row" | "kind" | "name" | "parent">;
	readonly asking: readonly Asking[];
	readonly jobs: Jobs | undefined;
	readonly model: Model;
};

function BotRow({ row, asking, jobs, model }: BotRowProps) {
	const { t } = useMessages(messages);
	const links = useLinks();
	const requests = useRequests();
	const project = row.parent;
	const bot = idOf(BotKind, { kind: row.kind, thing: row.row });
	const hold = useThing(BotKind, project, bot, PROFILE);
	const pausedHere = useAllPaused(project);
	const list = useSelection(BotSessions, { workspace: project, ...SCREEN });
	const data = hold.kind === "ready" ? hold.held.data : undefined;
	const paused = data?.paused === true || pausedHere;
	const sessions = list.kind === "ready" ? list.rows : [];
	const page = links.href({ kind: "workspace", workspace: project }, TO_BOTS);
	const its = (job: Job) => job.project === project;
	/** Without a session of its own to open, what happened to a job is on the bot's page. */
	const whereIs = (job: Job) => (job.hidden || job.session === null ? { href: page } : { session: job.session });
	const working = sessions.find(({ attention }) => attention === "working");
	const running = jobs?.running.find(its);

	const line = (): Line | undefined => {
		const failed = jobs?.needs.find(its);
		if (failed !== undefined) return { text: t("needsFor", failed.title), ...whereIs(failed) };
		const asks = asking.find((one) => one.project === project);
		if (asks !== undefined) return { text: t("needsFor", asks.name), session: asks.session };
		// Of the project itself: it is answered in the Inbox, for it has no session that shows it.
		const request = requests.find((one) => one.workspace === project && one.conversation === undefined);
		if (request !== undefined) {
			const to = { ...TO_CODING, piece: ["~inbox", request.request] };
			return { text: t("needs"), href: links.href({ kind: "workspace", workspace: project }, to) };
		}
		if (data === undefined || jobs === undefined || list.kind === "loading") return undefined;
		if (running !== undefined) {
			return { text: t(saysOf(running), running.title), at: sinceOf(running), ...whereIs(running) };
		}
		if (working !== undefined) return { text: t("workingOn", working.name), session: sessionOf(working.row) };
		return restOf({ paused, done: jobs.done.find(isDone(its)), role: data.profile.role }, t);
	};
	const said = line();
	const last = sessions[0];
	const session = said?.session ?? (last && sessionOf(last.row));
	const start = list.kind === "unavailable" ? page : links.href({ kind: "workspace", workspace: project }, TO_CODING);
	return (
		<Row
			chat={said?.href ?? (session === undefined ? start : chatOf(session, links))}
			line={said}
			look={data === undefined ? lookFrom(row.row) : lookOf(row.row, data.profile)}
			model={model}
			name={row.name}
			page={page}
			shows={said?.href === undefined ? (session ?? project) : undefined}
			working={working !== undefined || running?.state === "running"}
		/>
	);
}

/** What a row says; `at`: since when. `session`, `href`: where that is. */
type Line = {
	readonly text: string;
	readonly at?: EpochMs;
	readonly session?: SessionId | undefined;
	readonly href?: string;
};

const chatOf = (session: SessionId, links: ReturnType<typeof useLinks>) =>
	links.href({ kind: "workspace", workspace: session }, TO_CODING);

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

/** `shows`: what its link opens, for the mark of what is open now. */
function Row({
	name,
	look,
	line,
	chat,
	page,
	shows,
	model,
	working,
	large = false,
	children,
}: {
	readonly name: string;
	readonly look: Look;
	readonly line: Line | undefined;
	readonly chat: string;
	readonly page: string;
	readonly shows: SessionId | WorkspaceId | undefined;
	readonly model: Model;
	readonly working: boolean;
	readonly large?: boolean;
	readonly children?: ReactNode;
}) {
	const { t } = useMessages(messages);
	const current = model.state.useSelected({ kind: "workspace", workspace: shows } as RailRow);
	return (
		<li data-rail-bot={name}>
			<div className={styles.row} data-current={current ? "" : undefined} data-large={large ? "" : undefined}>
				<a aria-current={current ? "page" : undefined} className={styles.chat} data-rail-chat="" href={chat}>
					<Avatar look={look} size={large ? 44 : 28} working={working} />
					<span className={styles.words}>
						<span className={styles.name} title={name}>
							{name}
						</span>
						{line === undefined ? null : (
							<span className={styles.line} data-rail-line="" title={line.text}>
								{line.text}
							</span>
						)}
					</span>
					{line?.at === undefined ? null : <TimeAgo at={line.at} className={styles.time} data-rail-time="" />}
				</a>
				<a aria-label={t("openPage", name)} className={styles.page} href={page} title={t("openPage", name)}>
					<SmartToyIcon />
				</a>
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
		<li className={styles.fold}>
			<Button aria-expanded={all} hierarchy="tertiary" onClick={() => setAll(!all)}>
				{all ? t("less") : t("more", more ? `${left}+` : String(left))}
			</Button>
		</li>
	);
}
