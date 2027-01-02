// The Bots app. Left, everyone there: the coordinators and the projects' bots with what their sessions do. Right, the one
// the address names: a project, a session in one, or a coordinator. On a phone, one of the two.
import { Button, IconButton } from "@earendil-works/elanor-react";
import {
	idOf,
	PI_WORKSPACE,
	type SelectionRow,
	type SessionId,
	sessionOf,
	type ThingId,
	type ThingListRow,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { CodingApp, Project } from "@earendil-works/pi-roam/v1/coding";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	AppCannotShow,
	type AppProps,
	ArrowBackIcon,
	ErrorLine,
	ExpandLessIcon,
	ExpandMoreIcon,
	type RouteShape,
	useAction,
	useLinks,
	useMakeIn,
	useMessages,
	useSelection,
	useSheet,
	useThing,
	useThings,
	useWorkspace,
} from "@earendil-works/pi-roam/v1/web";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { type There, useMakeAt } from "../chat/make.ts";
import {
	BotKind,
	BotProjects,
	BotSessions,
	BotsApp,
	type CoordinatorId,
	CoordinatorKind,
	type Job,
	type Look,
	type SpecialRole,
} from "../contract.ts";
import { Avatar } from "./avatar.tsx";
import { BotPage, CoordinatorPage, Taken } from "./bot.tsx";
import { BOT_READ, COORDINATOR_READ, countLines, lookOf, useAllPaused } from "./data.ts";
import { BotForm } from "./editor.tsx";
import { Fact } from "./jobs.tsx";
import { ListedJobs } from "./listed.ts";
import { lookFrom, randomLook } from "./look.ts";
import { messages } from "./messages.ts";
import { NeedsYou } from "./needs.tsx";
import { SessionLink, Waiting } from "./parts.tsx";
import { stateOf } from "./state.ts";
import { useCoordinatorState, useKnown, useTalks, useToday } from "./states.tsx";
import styles from "./view.module.css";
import { useAsking, WaitingSessions } from "./waiting.tsx";

const TO_BOTS = { kind: "app", app: BotsApp } as const;
const TO_LIST = { ...TO_BOTS, piece: ["~list"] } as const;
const MAKES = ["makes"] as const;
const INFO = ["info"] as const;
const MAKES_NAME = ["makes", "info"] as const;
const BOT_ROW = ["name", "profile", "paused", "roles"] as const;
const COORDINATOR_ROW = ["profile", "paused", "sessions"] as const;

/**
 * What the app does with the focus: shows its bot, or gives the focused session a role. `list`: a phone, which shows one
 * of the two, shows the list, also where the focus is all the reader has.
 */
export type BotsRoute = "bot" | "role" | "list";
export const botsRoute: RouteShape<BotsRoute> = {
	parse: (segments) =>
		segments.length === 0
			? { value: "bot", inner: [] }
			: segments.length === 1 && segments[0] === "~role"
				? { value: "role", inner: [] }
				: segments.length === 1 && segments[0] === "~list"
					? { value: "list", inner: [] }
					: undefined,
	format: (value) => (value === "bot" ? [] : [`~${value}`]),
};

export function BotsAppView(props: AppProps<BotsRoute>) {
	return (
		<WaitingSessions>
			<Shown {...props} />
		</WaitingSessions>
	);
}

function Shown({ path, focus, route }: AppProps<BotsRoute>) {
	const { t } = useMessages(messages);
	const links = useLinks();
	const listed = useState<readonly string[]>([]);
	const scope = path.find((row) => row.present);
	const home = useWorkspace(scope === undefined ? PI_WORKSPACE : undefined, INFO);
	const at = scope?.workspace ?? (home.kind === "ready" ? home.held.data.info.workspace : undefined);
	const last = path.at(-1);
	const project = path.findLast((row) => row.kind === Project.name);
	const session = last?.kind === SessionWorkspace.name ? sessionOf(last.workspace) : undefined;
	let shown: ReactNode = null;
	if (focus?.kind === "thing") shown = <ThingShown focus={focus} />;
	else if (focus !== null && focus.kind !== "workspace") shown = <AppCannotShow app={BotsApp} target={focus} />;
	else if (project !== undefined)
		shown = <ProjectShown asked={route.value === "role" ? session : undefined} project={project.workspace} />;
	else if (session !== undefined) shown = <p>{t("noProject")}</p>;
	if (at === undefined) return <Waiting hold={home as Exclude<typeof home, { kind: "ready" }>} />;
	return (
		<ListedJobs value={listed}>
			<div className={styles.app} data-picked={shown === null || route.value === "list" ? undefined : ""}>
				<nav aria-label={t("bots")} className={styles.side}>
					<NeedsYou />
					<Coordinators
						at={at}
						current={focus?.kind === "thing" ? focus.thing : undefined}
						only={scope?.kind === Project.name}
					/>
					<h2 className={styles.sideTitle}>{t("projects")}</h2>
					{scope?.kind === Project.name ? (
						<ul className={styles.list}>
							<ProjectRow current project={scope.workspace} projectName={scope.name} />
						</ul>
					) : (
						<Projects at={at} current={project?.workspace} />
					)}
				</nav>
				<main className={styles.main}>
					{shown === null ? (
						<p className={styles.quiet}>{t("pick")}</p>
					) : (
						<>
							<a className={styles.back} href={links.href({ kind: "workspace", workspace: at }, TO_LIST)}>
								<ArrowBackIcon />
								{t("allBots")}
							</a>
							{shown}
						</>
					)}
				</main>
			</div>
		</ListedJobs>
	);
}

export function ThingShown({
	focus,
	short,
}: {
	/** As `CoordinatorPage` has it. */
	readonly short?: boolean;
	readonly focus: { readonly workspace: WorkspaceId; readonly thing: ThingId };
}) {
	const { workspace, thing } = focus;
	const things = useThings(workspace);
	const row = things.kind === "ready" ? things.rows.find((one) => one.thing === thing) : undefined;
	const coordinator = row && idOf(CoordinatorKind, row);
	const bot = row && idOf(BotKind, row);
	const hold = useThing(CoordinatorKind, workspace, coordinator, COORDINATOR_READ);
	const botHold = useThing(BotKind, workspace, bot, BOT_READ);
	if (things.kind !== "ready") return <Waiting hold={things} />;
	if (bot !== undefined)
		return botHold.kind === "ready" ? (
			<BotPage held={botHold.held} key={bot} thing={bot} workspace={workspace} />
		) : (
			<Waiting hold={botHold} />
		);
	if (coordinator === undefined) return <AppCannotShow app={BotsApp} target={{ kind: "thing", workspace, thing }} />;
	return hold.kind === "ready" ? (
		<CoordinatorPage held={hold.held} key={coordinator} short={short} thing={coordinator} workspace={workspace} />
	) : (
		<Waiting hold={hold} />
	);
}

/** The bot in effect in a project: the nearest one, its own unless a place above it has one. */
export function useBotIn(project: WorkspaceId) {
	const things = useThings(project, { kind: BotKind });
	const row = things.kind === "ready" ? things.rows.at(-1) : undefined;
	return { things, thing: row && idOf(BotKind, row) };
}

/** `here`: the session it shows beside. */
export function ProjectShown({
	project,
	asked,
	here,
}: {
	readonly project: WorkspaceId;
	readonly asked?: SessionId | undefined;
	readonly here?: SessionId;
}) {
	const { things, thing } = useBotIn(project);
	const hold = useThing(BotKind, project, thing, BOT_READ);
	if (things.kind !== "ready") return <Waiting hold={things} />;
	if (thing === undefined) return <NoBot project={project} />;
	return hold.kind === "ready" ? (
		<BotPage asked={asked} here={here} held={hold.held} key={thing} thing={thing} workspace={project} />
	) : (
		<Waiting hold={hold} />
	);
}

function NoBot({ project }: { readonly project: WorkspaceId }) {
	const { t } = useMessages(messages);
	const makeIn = useMakeIn();
	const action = useAction();
	const here = useWorkspace(project, MAKES_NAME);
	const data = here.kind === "ready" ? here.held.data : undefined;
	const name = data?.info.name;
	return (
		<div className={styles.part}>
			<p>{t("noBot")}</p>
			{name !== undefined && data?.makes.includes(BotKind.name) ? (
				<Button
					hierarchy="primary"
					onClick={() =>
						void action.run((ctx) => makeIn(project, BotKind, { name, input: { look: randomLook() } }, ctx))
					}
					pending={action.pending}
				>
					{t("makeBot")}
				</Button>
			) : null}
			{action.error === undefined ? null : <ErrorLine text={action.error} />}
		</div>
	);
}

/** `only`: the reader sees nothing above `at`, so the coordinators there aren't named. */
function Coordinators({
	at,
	current,
	only,
}: {
	readonly at: WorkspaceId;
	readonly current: ThingId | undefined;
	readonly only: boolean;
}) {
	const { t } = useMessages(messages);
	const sheet = useSheet();
	const things = useThings(at, { kind: CoordinatorKind });
	const rows = things.kind === "ready" ? things.rows.filter(({ from }) => !only || from === at) : [];
	const here = useWorkspace(at, MAKES);
	const [first, setFirst] = useState(randomLook);
	const may = here.kind === "ready" && here.held.data.makes.includes(CoordinatorKind.name);
	return (
		<>
			<div className={styles.partHead}>
				<h2 className={styles.sideTitle}>{t("coordinators")}</h2>
				{may ? (
					<Button
						hierarchy="tertiary"
						onClick={() => {
							setFirst(randomLook());
							sheet.open("new");
						}}
					>
						{t("newCoordinator")}
					</Button>
				) : null}
			</div>
			{things.kind !== "ready" ? (
				<Waiting hold={things} />
			) : rows.length === 0 ? (
				<p className={styles.quiet}>{t("coordinatorsLine")}</p>
			) : (
				<ul className={styles.list}>
					{rows.map((row) => (
						<CoordinatorRow at={at} current={row.thing === current} key={row.thing} row={row} />
					))}
				</ul>
			)}
			{sheet.isOpen("new") ? <NewCoordinator at={at} look={first} onClose={sheet.close} /> : null}
		</>
	);
}

function NewCoordinator({
	at,
	look,
	onClose,
}: {
	readonly at: WorkspaceId;
	readonly look: Look;
	readonly onClose: () => void;
}) {
	const { t } = useMessages(messages);
	const links = useLinks();
	const { made, start, chats, isLoading, pending, error } = useMakeAt(at);
	/** As the last Save left it. It stays while the next one runs: a form that shrinks moves Save from under a double click. */
	const [left, setLeft] = useState(made);
	if (!pending && !made.isDone && left !== made) setLeft(made);
	/** Whether this form is still open: a Save that ends later leaves the reader where they are. */
	const isOpen = useRef(false);
	useEffect(() => {
		isOpen.current = true;
		return () => {
			isOpen.current = false;
		};
	}, []);
	const leave = (coordinator: CoordinatorId) => {
		onClose();
		links.open({ kind: "thing", workspace: at, thing: coordinator }, TO_BOTS);
	};
	return (
		<BotForm
			action={{ pending: pending || isLoading, error: made.gone === undefined ? error : undefined }}
			first={{ name: "", role: "", soul: "", look }}
			onClose={onClose}
			folds
			note={
				left.gone !== undefined ? (
					<output>{t("halfGone", left.gone.name)}</output>
				) : left.coordinator === undefined ? null : (
					<>
						{left.theirs && <Theirs there={left.theirs} />}
						{chats && <output>{t("halfMade", left.known!.name)}</output>}
						<Button
							className={styles.openIt}
							disabled={pending}
							hierarchy="secondary"
							onClick={() => leave(left.coordinator!)}
						>
							{t("openIt", left.known!.name)}
						</Button>
					</>
				)
			}
			notice={left.theirs ?? left.gone}
			onSave={async (draft) => {
				// The sheet may still be there for a moment.
				if (made.isDone) return;
				const done = await start(at, draft);
				if (done.kind !== "done" || done.value === null || !isOpen.current) return;
				const { coordinator, session } = done.value;
				if (session === null) return leave(coordinator);
				onClose();
				links.open({ kind: "workspace", workspace: session }, { kind: "app", app: CodingApp });
			}}
			title={t("newCoordinator")}
		/>
	);
}

/** What someone else made of a coordinator whose form is still open. */
function Theirs({ there: { name, role, soul, look } }: { readonly there: There }) {
	const { t } = useMessages(messages);
	return (
		<section aria-label={t("thereNow")} className={styles.form}>
			<output>{t("theirs", name)}</output>
			<div className={styles.lookHead}>
				<Avatar look={look} size={32} />
				<span>{name}</span>
			</div>
			<div className={styles.compare}>
				<Fact name={t("fieldNow", t("role"))} text={role || t("empty")} />
				<Fact name={t("fieldNow", t("soul"))} text={soul || t("empty")} />
			</div>
		</section>
	);
}

function CoordinatorRow({
	at,
	row,
	current,
}: {
	readonly at: WorkspaceId;
	readonly row: Pick<ThingListRow, "thing" | "kind" | "name">;
	readonly current: boolean;
}) {
	const { t } = useMessages(messages);
	const links = useLinks();
	const thing = idOf(CoordinatorKind, row);
	const hold = useThing(CoordinatorKind, at, thing, COORDINATOR_ROW);
	const allPaused = useAllPaused(at);
	const data = hold.kind === "ready" ? hold.held.data : undefined;
	const sessions = data?.sessions ?? [];
	const known = useKnown(useToday());
	const coordinator = {
		coordinator: row.thing as CoordinatorId,
		talks: useTalks(row.thing as CoordinatorId),
		...known,
	};
	// Its role stands on its page.
	const paused = data?.paused === true || allPaused;
	const now = useCoordinatorState(coordinator, { paused, role: "" }).state;
	const count = sessions.length === 0 ? t("noSessions") : t("countSessions", sessions.length);
	const state =
		data === undefined
			? t("loading")
			: [
					now.mood === "idle" ? undefined : now.line?.text,
					paused && now.mood !== "paused" ? t("paused") : undefined,
					count,
				]
					.filter(Boolean)
					.join(" · ");
	return (
		<Row
			avatar={
				data === undefined ? (
					<Avatar look={lookFrom(row.thing)} />
				) : (
					<Avatar look={lookOf(row.thing, data.profile)} mood={now.mood} />
				)
			}
			current={current}
			href={links.href({ kind: "thing", workspace: at, thing: row.thing }, TO_BOTS)}
			name={row.name}
			state={state}
		>
			{sessions.length === 0
				? null
				: sessions.map((session) => (
						<li key={session}>
							<Taken session={session} />
						</li>
					))}
		</Row>
	);
}

function Projects({ at, current }: { readonly at: WorkspaceId; readonly current: WorkspaceId | undefined }) {
	const { t } = useMessages(messages);
	const list = useSelection(BotProjects, { workspace: at });
	const action = useAction();
	if (list.kind !== "ready") return <Waiting hold={list} />;
	return (
		<>
			{list.rows.length === 0 ? <p className={styles.quiet}>{t("noProjects")}</p> : null}
			<ul className={styles.list}>
				{list.rows.map(({ row, name }) => (
					<ProjectRow current={row === current} key={row} project={row} projectName={name} />
				))}
			</ul>
			{list.moreAfter ? (
				<Button hierarchy="tertiary" onClick={() => void action.run(list.more)} pending={action.pending}>
					{t("more")}
				</Button>
			) : null}
		</>
	);
}

/**
 * A project's bot. Its look and what its sessions do come from its own holds, one of each a row: no shared list has
 * them, and the project list comes in pages.
 */
function ProjectRow({
	project,
	projectName,
	current,
}: {
	readonly project: WorkspaceId;
	readonly projectName: string;
	readonly current: boolean;
}) {
	const { t } = useMessages(messages);
	const links = useLinks();
	const { things, thing } = useBotIn(project);
	const hold = useThing(BotKind, project, thing, BOT_ROW);
	const { asking } = useAsking();
	const waiting = new Set<string>(asking.flatMap((one) => (one.project === project ? one.session : [])));
	const { needs, known, isPending } = useKnown(useToday());
	const list = useSelection(BotSessions, { workspace: project });
	const allPaused = useAllPaused(project);
	const data = hold.kind === "ready" ? hold.held.data : undefined;
	const rows = list.kind === "ready" ? list.rows : [];
	const roles = data?.roles ?? [];
	const isIts = (job: Job) => job.project === project;
	const lines = countLines(
		{
			...{ rows, waiting, paused: data?.paused === true || allPaused, isDone: known.finished.some(isIts) },
			...{ needs: known.needs.filter(isIts), broken: known.broken.filter(isIts) },
			running: known.running?.filter(isIts) ?? [],
			asks: needs.requests.filter((one) => one.workspace === project && one.session === null).length,
		},
		t,
	);
	const now = stateOf(
		isPending
			? { needs: lines.needs, idle: t("loading") }
			: known.running === undefined
				? { needs: lines.needs, failed: lines.failed, idle: t("loading") }
				: lines,
	);
	const failing = new Set<string | null>([...known.needs, ...known.broken].map(({ session }) => session));
	const failed = rows.filter(({ row, attention }) => attention === "failed" && !failing.has(row)).length;
	const state = [
		data?.name === undefined || data.name === projectName ? undefined : projectName,
		things.kind === "ready" && thing === undefined ? t("noBotShort") : undefined,
		...(now.mood === "idle" && list.kind === "ready" ? [now.line] : now.all),
		failed > 0 ? t("sessionsFailed", failed) : undefined,
		list.kind !== "ready"
			? t(list.kind === "loading" ? "loading" : "notHere")
			: rows.length === 0
				? t("noSessions")
				: undefined,
	];
	return (
		<Row
			avatar={
				<Avatar
					look={data === undefined ? lookFrom(thing ?? project) : lookOf(thing!, data.profile)}
					mood={now.mood}
				/>
			}
			current={current}
			href={links.href({ kind: "workspace", workspace: project }, TO_BOTS)}
			name={data?.name ?? projectName}
			state={state.filter(Boolean).join(" · ")}
		>
			{rows.length === 0 ? null : <Sessions roles={roles} rows={rows} />}
		</Row>
	);
}

const FEW = 8;

function Sessions({
	rows,
	roles,
}: {
	readonly rows: readonly SelectionRow<WorkspaceId>[];
	readonly roles: readonly SpecialRole[];
}) {
	const { t } = useMessages(messages);
	const [all, setAll] = useState(false);
	const roleOf = new Map(roles.map((role) => [role.session as string, role]));
	const sorted = [...rows.filter(({ row }) => roleOf.has(row)), ...rows.filter(({ row }) => !roleOf.has(row))];
	return (
		<>
			{(all ? sorted : sorted.slice(0, FEW)).map((row) => (
				<li key={row.row}>
					<SessionLink name={row.name} role={roleOf.get(row.row)} session={sessionOf(row.row)} status={row} />
				</li>
			))}
			{sorted.length > FEW ? (
				<li>
					<Button hierarchy="tertiary" onClick={() => setAll(!all)}>
						{t(all ? "less" : "more")}
					</Button>
				</li>
			) : null}
		</>
	);
}

function Row({
	avatar,
	name,
	state,
	href,
	current,
	children,
}: {
	readonly avatar: ReactNode;
	readonly name: string;
	readonly state: string;
	readonly href: string;
	readonly current: boolean;
	readonly children: ReactNode;
}) {
	const { t } = useMessages(messages);
	const [open, setOpen] = useState(current);
	return (
		<li data-bot-row={name}>
			<div className={styles.row} data-current={current ? "" : undefined}>
				<a aria-current={current ? "page" : undefined} className={styles.bot} href={href}>
					{avatar}
					<span className={styles.words}>
						<span className={styles.name}>{name}</span>
						<span className={styles.quiet} data-bot-state="">
							{state}
						</span>
					</span>
				</a>
				{children === null ? null : (
					<IconButton aria-expanded={open} aria-label={t("showSessions", name)} onClick={() => setOpen(!open)}>
						{open ? <ExpandLessIcon /> : <ExpandMoreIcon />}
					</IconButton>
				)}
			</div>
			{open && children !== null ? <ul className={styles.sessions}>{children}</ul> : null}
		</li>
	);
}
