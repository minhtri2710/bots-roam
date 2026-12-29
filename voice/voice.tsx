// The microphone and the voice in the message box. What was said goes into its text, never further.
import { Button, IconButton } from "@earendil-works/elanor-react";
import { type SessionId, str, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import {
	CloseIcon,
	ErrorLine,
	Popover,
	type Popup,
	plugin,
	StopCircleIcon,
	useAction,
	useMessages,
	usePageSlot,
	usePopup,
} from "@earendil-works/pi-roam/v1/web";
import {
	type KeyboardEvent,
	type MouseEvent,
	type PointerEvent,
	type ReactNode,
	type RefObject,
	useCallback,
	useEffect,
	useRef,
	useState,
} from "react";
import { messages as chatMessages } from "../chat/messages.ts";
import { botsPlugin } from "../plugin.ts";
import { useSettings } from "../view/data.ts";
import { DOUBLE_MS } from "../view/stray.tsx";
import { useAnswers } from "./answers.ts";
import type { VoiceState } from "./contract.ts";
import { useVoice, type VoiceHeld } from "./held.ts";
import { SpokenLanguage } from "./language.tsx";
import { type Live, type LiveEnd, useLive, useNames } from "./live.ts";
import { liveMessages } from "./live-messages.ts";
import { LivePanel, stateOf, TOLD_MS } from "./live-panel.tsx";
import { messages } from "./messages.ts";
import { hasMicrophone } from "./record.ts";
import { useTalking } from "./talking.ts";
import styles from "./voice.module.css";
import { Wave } from "./wave.tsx";

/** `onText`: puts a transcript into the composer's draft, which only the person sends. */
export type VoiceProps = { readonly session: SessionId; readonly onText: (text: string) => void };

const AGAIN_MS = 3_000;
/** Who hears the reader, as they were last told on this device. */
export const Told = plugin(botsPlugin.name).pageSlot<string>("voice-told", {
	initial: "",
	stored: { version: 1, schema: str({ max: 20 }) },
});

/** Why talking live ended, by session: told also once voice is off altogether, or back on the page after it was gone. */
const Ended = plugin(botsPlugin.name).pageSlot<LiveEnd | undefined>("voice-ended", { initial: undefined });

/** Why it ended goes by itself, once the reader had it before him for a while. */
function useGone(ended: LiveEnd | undefined, onEnded: (why: undefined) => void, isRead = false) {
	useEffect(() => {
		if (ended === undefined || isRead) return;
		let timer: ReturnType<typeof setTimeout> | undefined;
		const look = () => {
			clearTimeout(timer);
			if (document.visibilityState === "visible") timer = setTimeout(() => onEnded(undefined), TOLD_MS);
		};
		look();
		document.addEventListener("visibilitychange", look);
		return () => {
			clearTimeout(timer);
			document.removeEventListener("visibilitychange", look);
		};
	}, [ended, onEnded, isRead]);
}

export function VoicePart(props: VoiceProps) {
	return <SessionVoice key={props.session} {...props} />;
}

function SessionVoice({ session, onText }: VoiceProps) {
	const held = useVoice();
	const { overlap } = useAction(held);
	const { t } = useMessages(messages);
	const { t: l } = useMessages(liveMessages);
	const [state, setState] = useState<VoiceState>();
	const [ended, setEnded] = usePageSlot(Ended, session);
	const looks = useRef(0);
	const look = useCallback(async () => {
		const mine = ++looks.current;
		const result = await overlap((ctx) => held!.plain.check({ session }, ctx));
		// Only the last one asked counts: another may take longer and tell of settings that were changed since.
		if (result.kind === "done" && looks.current === mine) setState(result.value);
	}, [held, overlap, session]);
	const set = useSettings(session as unknown as WorkspaceId)?.voice;
	// Read before the settings are there too: Pi warns of what a page holds and never reads.
	const hex = held?.data.hex;
	const chosen = set && `${set.listen} ${set.speak} ${set.language} ${hex}`;
	// biome-ignore lint/correctness/useExhaustiveDependencies: other settings ask for another look
	useEffect(() => {
		if (held !== undefined) void look();
	}, [held, look, chosen]);
	useEffect(() => {
		if (state?.listen !== "downloading") return;
		const timer = setTimeout(() => void look(), AGAIN_MS);
		return () => clearTimeout(timer);
	}, [state, look]);
	const isOff = state?.listen === "off" && state.speak === "off";
	useGone(isOff ? ended : undefined, setEnded);
	// Nothing there could clear it: it goes with the chat, and doesn't come back.
	useEffect(() => (isOff ? () => setEnded(undefined) : undefined), [isOff, setEnded]);
	if (held === undefined || state === undefined) return null;
	if (isOff)
		return ended === undefined ? null : (
			<section aria-label={t("voice")} className={styles.voice} data-voice="off">
				<output className={styles.quiet}>{l(ended)}</output>
			</section>
		);
	return (
		<Shown
			ended={ended}
			held={held}
			onChange={look}
			onEnded={setEnded}
			onText={onText}
			session={session}
			state={state}
		/>
	);
}

type ShownProps = VoiceProps & {
	readonly held: VoiceHeld;
	readonly state: VoiceState;
	readonly onChange: () => Promise<void>;
	readonly ended: LiveEnd | undefined;
	readonly onEnded: (why: LiveEnd | undefined) => void;
};

/** One line high in the message box: what happens now in a few words, and the button. The rest is in its details. */
function Shown({ held, state, session, ended, onEnded, onText, onChange }: ShownProps) {
	const { t } = useMessages(messages);
	const { t: l } = useMessages(liveMessages);
	const { t: c } = useMessages(chatMessages);
	const [talking, setTalking] = useState(false);
	const { listen, speak, hex, language } = state;
	const canTalk = listen === "ready" && hasMicrophone();
	const speaks = speak === "ready";
	const live = useLive({ session, language, speaks, hex, canTalk, ended, onEnded, onText, onLive: setTalking });
	const { forget } = live;
	const onTalking = useCallback(
		(on: boolean) => {
			setTalking(on);
			if (on) forget();
		},
		[forget],
	);
	const popup = usePopup();
	useGone(ended, onEnded, popup.open);
	const row = useRef<HTMLElement>(null);
	const open = () => popup.onOpenChange(true);
	const line = (text: string) => <Line onOpen={open}>{text}</Line>;
	const over = ended === undefined ? null : line(l(ended));
	const noVoice = (
		<>
			{speak === "ready" || speak === "off" || speak === listen ? null : <p className={styles.quiet}>{t(speak)}</p>}
			<SpokenLanguage at={session as unknown as WorkspaceId} />
		</>
	);
	return (
		<section aria-label={t("voice")} className={styles.voice} data-voice={listen} ref={row}>
			{speak === "ready" ? (
				<Answers held={held} line={line} quiet={talking || live.talking} session={session} />
			) : listen === "off" ? (
				line(c("notSpoken"))
			) : null}
			{canTalk && live.isAvailable === undefined ? (
				over
			) : canTalk && live.isAvailable ? (
				<TalkLive hex={hex} line={line} live={live} noVoice={noVoice} popup={popup} row={row} />
			) : canTalk ? (
				<Talk
					held={held}
					hex={hex}
					line={line}
					noVoice={noVoice}
					live={live}
					onTalking={onTalking}
					onText={onText}
					popup={popup}
					row={row}
					session={session}
				/>
			) : (
				<>
					{over}
					{listen === "off" ? null : (
						<IconButton
							aria-haspopup="dialog"
							aria-label={t("talk")}
							className={styles.off}
							data-talk="off"
							hierarchy="tertiary"
							onClick={open}
							title={t("talk")}
						>
							<MicrophoneIcon />
						</IconButton>
					)}
					<Details popup={popup} row={row}>
						{listen === "off" ? null : listen === "ready" ? (
							<p>{t("insecure")}</p>
						) : (
							<NoMicrophone held={held} onChange={onChange} session={session} state={state} />
						)}
						{noVoice}
					</Details>
				</>
			)}
		</section>
	);
}

type Part = { readonly held: VoiceHeld; readonly session: SessionId };
type Drawn = { readonly line: (text: string) => ReactNode };
type Place = { readonly popup: Popup; readonly row: RefObject<HTMLElement | null> };

/** The few words beside the button; a press shows all there is to say. */
function Line({ onOpen, children }: { readonly onOpen: () => void; readonly children: ReactNode }) {
	return (
		<button aria-haspopup="dialog" className={styles.line} onClick={onOpen} type="button">
			<output>{children}</output>
		</button>
	);
}

function Details({ popup, row, children }: Place & { readonly children: ReactNode }) {
	const { t } = useMessages(chatMessages);
	return (
		<Popover.Root popup={popup}>
			<Popover.Portal>
				<Popover.Positioner align="end" anchor={row} side="top" sideOffset={8}>
					<Popover.Popup aria-label={t("details")} className={styles.details} data-voice-details="">
						{children}
					</Popover.Popup>
				</Popover.Positioner>
			</Popover.Portal>
		</Popover.Root>
	);
}

function NoMicrophone({ held, session, state, onChange }: Part & { state: VoiceState; onChange: () => Promise<void> }) {
	const { t } = useMessages(messages);
	const action = useAction(held);
	const { listen, detail, canDownload } = state;
	const download = async () => {
		if ((await action.run((ctx) => held.plain.download({ session }, ctx))).kind === "done") await onChange();
	};
	return (
		<>
			<output>{listen === "off" ? t("voiceOff") : listen === "ready" ? null : t(listen)}</output>
			{listen !== "no-model" ? null : canDownload ? (
				<>
					<p className={styles.quiet}>{t("downloadLine")}</p>
					<Button hierarchy="secondary" onClick={() => void download()} pending={action.pending}>
						{t("download")}
					</Button>
				</>
			) : (
				<p className={styles.quiet}>{t("askAdmin")}</p>
			)}
			{detail === "" ? null : <ErrorLine text={detail} />}
			{action.error === undefined ? null : <ErrorLine text={action.error} />}
		</>
	);
}

type TalkProps = Part &
	Drawn &
	Place & {
		readonly live: Live;
		readonly hex: boolean;
		readonly noVoice: ReactNode;
		readonly onText: VoiceProps["onText"];
		readonly onTalking: (talking: boolean) => void;
	};

type TalkLiveProps = Drawn & Place & { readonly live: Live; readonly hex: boolean; readonly noVoice: ReactNode };

function Talk({ held, live, session, onText, onTalking, hex, line, noVoice, popup, row }: TalkProps) {
	const { t } = useMessages(messages);
	const { t: c } = useMessages(chatMessages);
	const { t: l } = useMessages(liveMessages);
	const { phase, seconds, note, hexFailed, error, button, discard } = useTalking({ held, session, onText, onTalking });
	const [told, setTold] = usePageSlot(Told);
	/** A recording clears the reason, but the button goes on recording. */
	const failed = useRef(false);
	if (live.ended === "failed") failed.current = true;
	const hears = hex ? "hex" : "macos";
	/**
	 * Nothing is recorded before the reader was told where it goes, and again when another program hears them; a recording
	 * that runs keeps its button.
	 */
	const isFirst = told !== hears && told !== `live-${hears}` && phase === "idle";
	const name = t(phase === "recording" ? "stopTalking" : "talk");
	const openDetails = () => popup.onOpenChange(true);
	const said = () => {
		if (phase === "starting" || phase === "writing") return t(phase);
		if (error !== undefined) return c("failed");
		// Only here does the button record: the reason is also shown beside one that talks live again.
		if (note === undefined && live.ended === "failed") return `${l("failed")} ${l("records")}`;
		if (note === undefined && live.ended !== undefined) return l(live.ended);
		return note === undefined ? undefined : c(hexFailed ? "hexFailed" : note);
	};
	const words = said();
	return (
		<>
			{phase === "recording" ? (
				<>
					<span className={styles.time} role="timer">
						{t("recording", seconds)}
					</span>
					<IconButton aria-label={t("discard")} hierarchy="tertiary" onClick={discard} title={t("discard")}>
						<CloseIcon />
					</IconButton>
				</>
			) : words === undefined ? null : (
				line(words)
			)}
			<IconButton
				aria-label={name}
				className={styles.talk}
				data-talk={phase}
				hierarchy={phase === "recording" ? "primary" : "tertiary"}
				aria-description={l("more")}
				title={phase === "idle" ? `${name}\n${l("more")}` : name}
				{...(isFirst ? { "aria-haspopup": "dialog", onClick: openDetails } : button)}
				onContextMenu={(event) => {
					event.preventDefault();
					// A finger held on it talks.
					if (phase === "idle") openDetails();
				}}
				onKeyDown={onUp(() => {
					if (phase === "idle") openDetails();
				})}
				aria-busy={phase === "starting" || phase === "writing"}
			>
				{phase === "recording" ? <StopCircleIcon /> : <MicrophoneIcon />}
			</IconButton>
			<Details popup={popup} row={row}>
				{isFirst ? (
					<>
						<p>{c("first")}</p>
						<Button
							onClick={() => {
								setTold(hears);
								popup.onOpenChange(false);
								// As a key does it: an earlier press of the button itself doesn't count here.
								button.onClick({ detail: 0 } as MouseEvent);
							}}
						>
							{c("start")}
						</Button>
					</>
				) : (
					<>
						{error === undefined || phase !== "idle" ? null : <ErrorLine text={error} />}
						{note === undefined ? null : <p>{t(note)}</p>}
						{hexFailed && note !== undefined ? <p>{t("hexFailed")}</p> : null}
						{failed.current ? <p>{l("recordsForNow")}</p> : null}
						<p>{l("recordHint")}</p>
						<p className={styles.quiet}>{l(hex ? "recordPrivacyHex" : "recordPrivacy")}</p>
					</>
				)}
				{noVoice}
			</Details>
		</>
	);
}

const onUp = (open: () => void) => (event: KeyboardEvent) => {
	if (event.key !== "ArrowUp") return;
	event.preventDefault();
	open();
};

const HOLD_MS = 500;
/** A finger held on a button calls `open`: Safari on a phone tells a page of no such press. */
function useHold(open: (() => void) | undefined) {
	const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
	const held = useRef(false);
	const stop = useCallback(() => clearTimeout(timer.current), []);
	useEffect(() => stop, [stop]);
	return {
		/** Whether the press that ends was such a one. */
		isHeld: () => held.current,
		onPointerDown: ({ pointerType }: PointerEvent) => {
			stop();
			held.current = false;
			if (pointerType !== "touch" || open === undefined) return;
			timer.current = setTimeout(() => {
				held.current = true;
				open();
			}, HOLD_MS);
		},
		onPointerUp: stop,
		onPointerCancel: stop,
	};
}

/** One press talks freely until the next: what was said is sent after a pause, and the answer is read as it comes. */
function TalkLive({ live, hex, line, noVoice, popup, row }: TalkLiveProps) {
	const { t } = useMessages(liveMessages);
	const { t: c } = useMessages(chatMessages);
	const [told, setTold] = usePageSlot(Told);
	const names = useNames();
	const hears = hex ? "live-hex" : "live-macos";
	const isOn = live.shown !== undefined;
	const isFirst = told !== hears && !isOn;
	/** Hex hears only a talk that began with it. */
	const began = useRef(hex);
	if (!isOn) began.current = hex;
	const privacy = t(hex && began.current ? "privacyHex" : "privacy");
	const name = live.shown === undefined ? t("talk") : `${t("end")}. ${t(stateOf(live.shown))}`;
	const openDetails = () => popup.onOpenChange(true);
	const { isHeld, ...hold } = useHold(isOn ? undefined : openDetails);
	const endedAt = useRef(Number.NEGATIVE_INFINITY);
	const end = () => {
		endedAt.current = performance.now();
		live.end();
	};
	const start = () => {
		// The second click of a double click that ended it opens no microphone.
		if (performance.now() - endedAt.current > DOUBLE_MS) void live.start(names);
	};
	const press = isOn ? end : isFirst ? openDetails : start;
	return (
		<>
			{live.shown === undefined ? (
				live.ended === undefined ? null : (
					line(t(live.ended))
				)
			) : (
				<LivePanel line={line} onEnd={live.end} onUnseen={live.unseen} row={row} shown={live.shown} />
			)}
			<IconButton
				aria-label={name}
				aria-description={t("more")}
				aria-pressed={isOn}
				className={styles.talk}
				data-talk={isOn ? "live" : "idle"}
				hierarchy="tertiary"
				{...hold}
				onClick={({ detail }) => {
					// The finger that opened the details lets go; a key is no finger.
					if (detail === 0 || !isHeld()) press();
				}}
				onContextMenu={(event) => {
					event.preventDefault();
					// A finger held on it while it is on asks nothing.
					const { pointerType } = event.nativeEvent as unknown as { pointerType?: string };
					if (!isOn || pointerType !== "touch") openDetails();
				}}
				onKeyDown={onUp(openDetails)}
				title={`${name}\n${t("more")}`}
			>
				{live.shown === undefined ? <MicrophoneIcon /> : <Wave live={live.shown.live} loudness={live.loudness} />}
			</IconButton>
			<Details popup={popup} row={row}>
				{isFirst ? (
					<>
						<p>{t("first")}</p>
						<p className={styles.quiet}>{privacy}</p>
						<Button
							onClick={() => {
								setTold(hears);
								popup.onOpenChange(false);
								void live.start(names);
							}}
						>
							{c("start")}
						</Button>
					</>
				) : (
					<>
						{live.ended === undefined ? null : <p>{t(live.ended === "off" ? "offMore" : live.ended)}</p>}
						{live.shown?.note === undefined ? null : <p>{t(live.shown.note)}</p>}
						<p>{t("hint")}</p>
						<p className={styles.quiet}>{privacy}</p>
					</>
				)}
				{noVoice}
			</Details>
		</>
	);
}

/** Speaks each answer that finishes while the chat is open, but not into an open microphone. */
function Answers({ held, session, quiet, line }: Part & Drawn & { readonly quiet: boolean }) {
	const { t } = useMessages(messages);
	const { t: c } = useMessages(chatMessages);
	const { playing, error, play, stop } = useAnswers({ held, session, quiet });
	if (playing === undefined) return error === undefined ? null : line(c("notSpoken"));
	return (
		<span className={styles.speaking} data-speaking={playing}>
			{playing === "playing" ? (
				<output className={styles.time}>{t("speaking")}</output>
			) : (
				<Button density="compact" hierarchy="secondary" onClick={play}>
					{t("play")}
				</Button>
			)}
			<IconButton aria-label={t("stopSpeaking")} hierarchy="tertiary" onClick={stop} title={t("stopSpeaking")}>
				<StopCircleIcon />
			</IconButton>
		</span>
	);
}

/** Lucide's microphone, see ../THIRD_PARTY_NOTICES.md. */
function MicrophoneIcon() {
	return (
		<svg
			aria-hidden="true"
			fill="none"
			height="1em"
			stroke="currentColor"
			strokeWidth="2"
			viewBox="0 0 24 24"
			width="1em"
		>
			<path d="M12 19v3M19 10v2a7 7 0 0 1-14 0v-2" strokeLinecap="round" />
			<rect height="13" rx="3" width="6" x="9" y="2" />
		</svg>
	);
}
