// Beside a session's chat: its coordinator, or its project's bot, as the Bots app and the door's sheet show them, and a
// button in the session that opens it.
import { Button } from "@earendil-works/elanor-react";
import { PI_WORKSPACE, type SessionId, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import {
	plugin,
	type RouteShape,
	useHeld,
	useLinks,
	useLocate,
	useMessages,
	usePageSlot,
	useThing,
	useWorkspace,
} from "@earendil-works/pi-roam/v1/web";
import { TitleBarItem } from "@earendil-works/pi-roam/v1/web/chrome";
import {
	type ComposerButtonProps,
	type SessionPartProps,
	type SideCommandsProps,
	type SidePartProps,
	type SideTabNameProps,
	useSessionSide,
} from "@earendil-works/pi-roam/v1/web/transcript";
import { useEffect, useMemo } from "react";
import { AboutPart } from "../about/about.tsx";
import { BotKind, BotsApp, CoordinatorKind, type Profile } from "../contract.ts";
import { type Talk, Talks } from "../door/contract.ts";
import { Beside, Fold } from "../door/fold.tsx";
import { LooksPart } from "../door/looks.tsx";
import { messages as doorMessages } from "../door/messages.ts";
import { Now } from "../door/sheet.tsx";
import { DoorShown } from "../door/shown.ts";
import { botsPlugin } from "../plugin.ts";
import { ProjectShown, ThingShown, useBotIn } from "../view/app.tsx";
import { Avatar } from "../view/avatar.tsx";
import { lookOf } from "../view/data.ts";
import { type Unready, Waiting } from "../view/parts.tsx";
import view from "../view/view.module.css";
import { WaitingSessions } from "../view/waiting.tsx";
import { useSummary } from "../voice/summary.ts";
import { VoicePart } from "../voice/voice.tsx";
import { messages } from "./messages.ts";
import styles from "./side.module.css";

const botsWeb = plugin(botsPlugin.name);
export const BotSide = botsWeb.sidePart<undefined>("side");
/** It has one place; a shape is what lets its tab take the bot's name. */
export const sideRoute: RouteShape<undefined> = {
	parse: (segments) => (segments.length === 0 ? { value: undefined, inner: [] } : undefined),
	format: () => [],
};
/** The session areas whose header shows the button, so that the title bar doesn't show it too. */
const InHeader = botsWeb.pageSlot<boolean>("side-in-header", { initial: false });

const TALKS = ["talks"] as const;
const INFO = ["info"] as const;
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
	const { t } = useMessages(messages);
	const whose = useWhose(session);
	if (whose.kind !== "ready")
		return (
			<div className={styles.side}>
				<Waiting hold={whose} />
			</div>
		);
	const { talk, project } = whose;
	const bot = project === undefined ? null : <ProjectShown here={session} project={project} />;
	return (
		<WaitingSessions>
			<div className={styles.side} data-bot-side="">
				{talk === undefined ? (
					<Beside value="open">{bot ?? <Nobody />}</Beside>
				) : (
					<Beside value="folded">
						<Now coordinator={talk.coordinator} />
						<LooksPart key={talk.coordinator} talk={talk} />
						<AboutPart />
						<ThingShown focus={{ workspace: talk.place, thing: talk.coordinator }} />
						{bot === null ? null : (
							<Fold title={t("projectBot")}>
								<Beside value="open">{bot}</Beside>
							</Fold>
						)}
					</Beside>
				)}
			</div>
		</WaitingSessions>
	);
}

/** Only where the view was open already as its coordinator let the session go: nothing offers it there. */
function Nobody() {
	const { t } = useMessages(messages);
	const { t: d } = useMessages(doorMessages);
	const links = useLinks();
	const home = useWorkspace(PI_WORKSPACE, INFO);
	const at = home.kind === "ready" ? home.held.data.info.workspace : undefined;
	return (
		<p>
			{t("nobody")}{" "}
			{at === undefined ? null : (
				<a
					className={view.link}
					href={links.href({ kind: "workspace", workspace: at }, { kind: "app", app: BotsApp })}
				>
					{d("openBots")}
				</a>
			)}
		</p>
	);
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

function OpenButton({ session, open }: { readonly session: SessionId; readonly open: () => void }) {
	const { t } = useMessages(messages);
	const face = useFace(session);
	if (face === undefined) return null;
	return (
		<Button
			aria-label={t("open", face.name)}
			data-open-bot-side=""
			hierarchy="tertiary"
			iconStart={<Avatar look={lookOf(face.id, face.profile)} size={20} />}
			onClick={open}
			title={t("open", face.name)}
		>
			<span className={styles.name}>{face.name}</span>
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
	return side === undefined ? null : <OpenButton open={() => side.open(BotSide)} session={session} />;
}

/** The coding app's own session has no header: there it stands in the title bar. Mounted with the session's area. */
export function TitleButton({ session, open }: SideCommandsProps<undefined>) {
	const area = useSessionSide()?.area ?? "";
	const [inHeader] = usePageSlot(InHeader, area);
	return inHeader ? null : (
		<TitleBarItem id={botsPlugin.id("open-side")}>
			<OpenButton open={() => open()} session={session} />
		</TitleBarItem>
	);
}

export function SideName({ session, onName }: SideTabNameProps<undefined>) {
	const name = useFace(session)?.name;
	useEffect(() => onName(name), [name, onName]);
	return null;
}

/** Voice at the composer of a session that a coordinator has: quiet while the door's sheet, which has its own, is open. */
export function ComposerVoice({ where: { session, conversation }, insert }: ComposerButtonProps) {
	const [doorShown] = usePageSlot(DoorShown);
	const { talk } = useTalk(session);
	if (doorShown || session === undefined || talk === undefined) return null;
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
	return main === undefined || main !== conversation ? null : (
		<div className={styles.voice}>
			<VoicePart onText={insert} session={session} />
		</div>
	);
}
