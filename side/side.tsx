// Beside a session's chat: its coordinator, or its project's bot, as the Bots app and the door's sheet show them, and a
// button in the session that opens it.
import { Button } from "@earendil-works/elanor-react";
import { PI_WORKSPACE, type SessionId, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import {
	plugin,
	type RouteShape,
	useHeld,
	useLocate,
	useMessages,
	usePageSlot,
	useRegistry,
	useThing,
} from "@earendil-works/pi-roam/v1/web";
import { TitleBarItem } from "@earendil-works/pi-roam/v1/web/chrome";
import { usePreference } from "@earendil-works/pi-roam/v1/web/preferences";
import {
	type ComposerButtonProps,
	type SessionPartProps,
	type SideCommandsProps,
	type SidePartProps,
	type SideTabNameProps,
	useSessionSide,
} from "@earendil-works/pi-roam/v1/web/transcript";
import { useContext, useEffect, useLayoutEffect, useMemo, useRef } from "react";
import { AboutPart } from "../about/about.tsx";
import { messages as chatMessages } from "../chat/messages.ts";
import { FaceCounts, InDoor, RailShown } from "../chat/shown.ts";
import { BotKind, CoordinatorKind, type Profile } from "../contract.ts";
import { chiefOf, Picked, type Talk, Talks, Today } from "../door/contract.ts";
import { useDoneToday } from "../door/done.ts";
import door from "../door/door.module.css";
import { Beside, Fold } from "../door/fold.tsx";
import { LooksPart } from "../door/looks.tsx";
import { Now } from "../door/sheet.tsx";
import { DoorShown } from "../door/shown.ts";
import { botsPlugin } from "../plugin.ts";
import { ReminderPart } from "../remind/remind.tsx";
import { StoppedPart } from "../stopall/stop.tsx";
import { ProjectShown, ThingShown, useBotIn } from "../view/app.tsx";
import { Avatar } from "../view/avatar.tsx";
import { CoordinatorMemory } from "../view/bot.tsx";
import { lookOf } from "../view/data.ts";
import { JobsPart } from "../view/jobs.tsx";
import { useNeeds } from "../view/needs.tsx";
import { type Unready, Waiting } from "../view/parts.tsx";
import { WaitingSessions } from "../view/waiting.tsx";
import { VoiceElsewhere } from "../voice/aside.ts";
import { useSummary } from "../voice/summary.ts";
import { VoicePart } from "../voice/voice.tsx";
import { messages } from "./messages.ts";
import styles from "./side.module.css";

const botsWeb = plugin(botsPlugin.name);
export const BotSide = botsWeb.sidePart<undefined>("side");
/** In the address of a session: the chat with this view beside it. */
export const SIDE_PIECE = ["~side", BotSide.part] as const;
/** It has one place; a shape is what lets its tab take the bot's name. */
export const sideRoute: RouteShape<undefined> = {
	parse: (segments) => (segments.length === 0 ? { value: undefined, inner: [] } : undefined),
	format: () => [],
};
/** The session areas whose header shows the button, so that the title bar doesn't show it too. */
const InHeader = botsWeb.pageSlot<boolean>("side-in-header", { initial: false });

/** The session areas in which the view is in sight. */
const InSight = botsWeb.pageSlot<boolean>("side-in-sight", { initial: false });

const MOST = 99;
const TALKS = ["talks"] as const;
const TODAY = ["running", "done"] as const;
const JOBS_READ = ["jobs"] as const;
const FACE = ["name", "profile"] as const;

/** The coordinator the session took on, as the reader sees it. */
function useTalk(session: SessionId | undefined) {
	const told = useHeld(Talks, session === undefined ? undefined : {}, TALKS);
	const talk = told.kind === "ready" ? told.held.data.talks.find((one) => one.session === session) : undefined;
	return { told, talk };
}

type Whose =
	| { readonly kind: "ready"; readonly talk: Talk | undefined; readonly project: WorkspaceId | undefined }
	| Unready;

/** Whose session it is: a coordinator's, a project's, both or nobody's. */
function useWhose(session: SessionId): Whose {
	const { told, talk } = useTalk(session);
	const target = useMemo(
		() => ({ kind: "workspace", workspace: session as unknown as WorkspaceId }) as const,
		[session],
	);
	const located = useLocate(target);
	if (told.kind !== "ready") return told;
	if (located.kind !== "ready") return located;
	return { kind: "ready", talk, project: located.path.findLast(({ kind }) => kind === Project.name)?.workspace };
}

export function BotSideView({ session }: Pick<SidePartProps<undefined>, "session">) {
	const whose = useWhose(session);
	const [, setInSight] = usePageSlot(InSight, useSessionSide()?.area ?? "");
	const view = useRef<HTMLDivElement>(null);
	// The button that opened it goes: the focus comes here, not to the page's start.
	useLayoutEffect(() => {
		if (document.activeElement?.matches("[data-open-bot-side]")) view.current?.focus({ preventScroll: true });
	}, []);
	useEffect(() => {
		setInSight(true);
		return () => setInSight(false);
	}, [setInSight]);
	return (
		<div className={styles.side} data-bot-side={whose.kind === "ready" ? "" : undefined} ref={view} tabIndex={-1}>
			{whose.kind === "ready" ? <SideOf session={session} whose={whose} /> : <Waiting hold={whose} />}
		</div>
	);
}

function SideOf({
	session,
	whose: { talk, project },
}: {
	readonly session: SessionId;
	readonly whose: Extract<Whose, { kind: "ready" }>;
}) {
	const { t } = useMessages(messages);
	const bot = project === undefined ? null : <ProjectShown here={session} project={project} />;
	return (
		<WaitingSessions>
			{talk === undefined ? (
				<Beside value="open">{bot ?? <Nobody />}</Beside>
			) : (
				<Beside value="folded">
					<StoppedPart />
					<Now coordinator={talk.coordinator} />
					<CoordinatorMemory thing={talk.coordinator} workspace={talk.place} />
					<AboutPart />
					<ThingShown focus={{ workspace: talk.place, thing: talk.coordinator }} short />
					<OtherJobs talk={talk} />
					<LooksPart key={talk.coordinator} talk={talk} />
					<ReminderPart />
					{bot === null ? null : (
						<Fold title={t("projectBot")}>
							<Beside value="open">{bot}</Beside>
						</Fold>
					)}
				</Beside>
			)}
		</WaitingSessions>
	);
}

/** Its jobs that `Now` doesn't list: closed before today, or for another person to decide. */
function OtherJobs({ talk }: { readonly talk: Talk }) {
	const { t } = useMessages(chatMessages);
	const follow = useThing(CoordinatorKind, talk.place, talk.coordinator, JOBS_READ);
	const today = useHeld(Today, {}, TODAY);
	const needs = useNeeds();
	const lists = today.kind === "ready" ? today.held.data : { running: [], done: [] };
	const done = useDoneToday(lists.done);
	if (follow.kind !== "ready" || today.kind === "loading") return null;
	const listed = new Set([...needs.jobs, ...lists.running, ...done].map(({ id }) => id));
	const jobs = follow.held.data.jobs.filter(({ id }) => !listed.has(id));
	if (jobs.length === 0) return null;
	return <JobsPart hold={{ kind: "ready", held: { data: { jobs } } }} names="project" title={t("otherJobs")} />;
}

/** Only where the view was open already as its coordinator let the session go: nothing offers it there. */
function Nobody() {
	const { t } = useMessages(messages);
	return <p>{t("nobody")}</p>;
}

type Face = { readonly id: string; readonly name: string; readonly profile: Profile };

/** The coordinator's face, else the project's bot's; none where the reader sees neither. */
function useFace(session: SessionId): Face | undefined {
	const whose = useWhose(session);
	const { talk, project } = whose.kind === "ready" ? whose : { talk: undefined, project: undefined };
	const coordinator = useThing(CoordinatorKind, talk?.place ?? PI_WORKSPACE, talk?.coordinator, FACE);
	const { thing } = useBotIn(project ?? (session as unknown as WorkspaceId));
	const own = talk === undefined && project !== undefined ? thing : undefined;
	const bot = useThing(BotKind, project ?? PI_WORKSPACE, own, FACE);
	if (talk !== undefined)
		return coordinator.kind === "ready" ? { id: talk.coordinator, ...coordinator.held.data } : undefined;
	return own !== undefined && bot.kind === "ready" ? { id: own, ...bot.held.data } : undefined;
}

type OpenProps = { readonly session: SessionId; readonly open: () => void; readonly counts?: boolean };

/** `counts`: with the number of what waits for the reader. */
function OpenButton({ session, open, counts = false }: OpenProps) {
	const { t } = useMessages(messages);
	const { t: c } = useMessages(chatMessages);
	const { error, jobs, requests } = useNeeds();
	const count = jobs.length + requests.length;
	const number = count > MOST ? `${MOST}+` : String(count);
	const face = useFace(session);
	const [inSight] = usePageSlot(InSight, useSessionSide()?.area ?? "");
	const [, setFaces] = usePageSlot(FaceCounts);
	const isShown = counts && face !== undefined;
	useEffect(() => {
		if (!isShown) return;
		setFaces((now) => now + 1);
		return () => setFaces((now) => now - 1);
	}, [isShown, setFaces]);
	// Its view has what the number counts, so the door's button isn't needed then either.
	if (face === undefined || inSight) return null;
	const label = [
		t("open", face.name),
		counts && count > 0 && c("waits", number),
		counts && error !== undefined && c("unread"),
	]
		.filter(Boolean)
		.join(". ");
	return (
		<Button
			aria-label={label}
			data-open-bot-side=""
			hierarchy="tertiary"
			iconStart={<Avatar look={lookOf(face.id, face.profile)} size={20} />}
			onClick={open}
			title={label}
		>
			<span className={styles.name}>{face.name}</span>
			{counts && (count > 0 || error !== undefined) ? (
				<span className={door.badge} data-face-badge="">
					{count > 0 ? number : ""}
					{error === undefined ? "" : "?"}
				</span>
			) : null}
		</Button>
	);
}

/** In the header of a session that another app places. */
export function HeaderButton({ session }: SessionPartProps) {
	const side = useSessionSide();
	const [, setShown] = usePageSlot(InHeader, side?.area ?? "");
	useEffect(() => {
		setShown(true);
		return () => setShown(false);
	}, [setShown]);
	return side === undefined ? null : (
		<WaitingSessions>
			<OpenButton open={() => side.open(BotSide)} session={session} />
		</WaitingSessions>
	);
}

/** The coding app's own session has no header: there it stands in the title bar. Mounted with the session's area. */
export function TitleButton({ session, open }: SideCommandsProps<undefined>) {
	const area = useSessionSide()?.area ?? "";
	const [inHeader] = usePageSlot(InHeader, area);
	const [hasRail] = usePageSlot(RailShown);
	const { told, talk } = useTalk(session);
	const [picked] = usePreference(Picked);
	const chief = told.kind === "ready" ? chiefOf(told.held.data.talks, picked) : undefined;
	const counts = !inHeader && !hasRail && talk !== undefined && talk.coordinator === chief;
	return inHeader ? null : (
		<TitleBarItem id={botsPlugin.id("open-side")}>
			<WaitingSessions>
				<OpenButton counts={counts} open={() => open()} session={session} />
			</WaitingSessions>
		</TitleBarItem>
	);
}

export function SideName({ session, onName }: SideTabNameProps<undefined>) {
	const name = useFace(session)?.name;
	useEffect(() => onName(name), [name, onName]);
	return null;
}

/** Voice in the message box of a session that a coordinator has: while the door's sheet is open, only in the sheet's. */
export function ComposerVoice({ where: { session, conversation }, insert }: ComposerButtonProps) {
	const [doorShown] = usePageSlot(DoorShown);
	const inDoor = useContext(InDoor);
	const { talk } = useTalk(session);
	const elsewhere = useRegistry(VoiceElsewhere);
	if (elsewhere !== "no" || doorShown !== inDoor || session === undefined || talk === undefined) return null;
	return <MainVoice conversation={conversation} insert={insert} session={session} />;
}

/** A subagent's composer has none: what is read aloud is what the session itself answers. */
function MainVoice({
	session,
	conversation,
	insert,
}: Pick<ComposerButtonProps, "insert"> & {
	readonly session: SessionId;
	readonly conversation: ComposerButtonProps["where"]["conversation"];
}) {
	const main = useSummary(session)?.main;
	return main === undefined || main !== conversation ? null : <VoicePart onText={insert} session={session} />;
}
