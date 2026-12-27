// The microphone and the voice in the door's sheet. What was said goes into the message box, never further.
import { Button } from "@earendil-works/elanor-react";
import type { SessionId, WorkspaceId } from "@earendil-works/pi-roam/v1";
import { ErrorLine, StopCircleIcon, useAction, useMessages } from "@earendil-works/pi-roam/v1/web";
import { useCallback, useEffect, useRef, useState } from "react";
import { useSettings } from "../view/data.ts";
import { useAnswers } from "./answers.ts";
import type { VoiceState } from "./contract.ts";
import { useVoice, type VoiceHeld } from "./held.ts";
import { messages } from "./messages.ts";
import { hasMicrophone } from "./record.ts";
import { useTalking } from "./talking.ts";
import styles from "./voice.module.css";

/** `onText`: puts a transcript into the composer's draft, which only the person sends. */
export type VoiceProps = { readonly session: SessionId; readonly onText: (text: string) => void };

const AGAIN_MS = 3_000;

export function VoicePart(props: VoiceProps) {
	return <SessionVoice key={props.session} {...props} />;
}

function SessionVoice({ session, onText }: VoiceProps) {
	const { t } = useMessages(messages);
	const held = useVoice();
	const { overlap } = useAction(held);
	const [state, setState] = useState<VoiceState>();
	const [talking, setTalking] = useState(false);
	const looks = useRef(0);
	const look = useCallback(async () => {
		const mine = ++looks.current;
		const result = await overlap((ctx) => held!.plain.check({ session }, ctx));
		// Only the last one asked counts: another may take longer and tell of settings that were changed since.
		if (result.kind === "done" && looks.current === mine) setState(result.value);
	}, [held, overlap, session]);
	const set = useSettings(session as unknown as WorkspaceId)?.voice;
	const chosen = set && `${set.listen} ${set.speak} ${set.language} ${held?.data.hex}`;
	// biome-ignore lint/correctness/useExhaustiveDependencies: other settings ask for another look
	useEffect(() => {
		if (held !== undefined) void look();
	}, [held, look, chosen]);
	useEffect(() => {
		if (state?.listen !== "downloading") return;
		const timer = setTimeout(() => void look(), AGAIN_MS);
		return () => clearTimeout(timer);
	}, [state, look]);
	if (held === undefined || state === undefined || (state.listen === "off" && state.speak === "off")) return null;
	const { listen, speak } = state;
	return (
		<section aria-label={t("voice")} className={styles.voice} data-voice={listen}>
			{listen === "off" ? null : listen !== "ready" ? (
				<NoMicrophone held={held} onChange={look} session={session} state={state} />
			) : hasMicrophone() ? (
				<Talk held={held} hex={state.hex} onTalking={setTalking} onText={onText} session={session} />
			) : (
				<p>{t("insecure")}</p>
			)}
			{speak === "ready" ? (
				<Answers held={held} quiet={talking} session={session} />
			) : speak === "off" || speak === listen ? null : (
				<p className={styles.quiet}>{t(speak)}</p>
			)}
		</section>
	);
}

type Part = { readonly held: VoiceHeld; readonly session: SessionId };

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
				<div className={styles.row}>
					<Button hierarchy="secondary" onClick={() => void download()} pending={action.pending}>
						{t("download")}
					</Button>
					<span className={styles.quiet}>{t("downloadLine")}</span>
				</div>
			) : (
				<p className={styles.quiet}>{t("askAdmin")}</p>
			)}
			{detail === "" ? null : <ErrorLine text={detail} />}
			{action.error === undefined ? null : <ErrorLine text={action.error} />}
		</>
	);
}

function Talk({
	held,
	session,
	onText,
	onTalking,
	hex,
}: Part & Pick<VoiceProps, "onText"> & { readonly onTalking: (talking: boolean) => void; readonly hex: boolean }) {
	const { t } = useMessages(messages);
	const { phase, seconds, note, hexFailed, error, button, discard } = useTalking({ held, session, onText, onTalking });
	return (
		<>
			<div className={styles.row}>
				<Button
					className={styles.talk}
					data-talk={phase}
					hierarchy={phase === "recording" ? "primary" : "secondary"}
					iconStart={phase === "recording" ? <StopCircleIcon /> : <MicrophoneIcon />}
					{...button}
					pending={phase === "starting" || phase === "writing"}
				>
					{t(phase === "recording" ? "stopTalking" : "talk")}
				</Button>
				{phase === "recording" ? (
					<>
						<Button hierarchy="tertiary" onClick={discard}>
							{t("discard")}
						</Button>
						<span className={styles.quiet} role="timer">
							{t("recording", seconds)}
						</span>
					</>
				) : null}
				<output className={styles.quiet}>
					{phase === "starting" || phase === "writing"
						? t(phase)
						: phase === "idle"
							? t(note ?? "talkHint")
							: null}
				</output>
			</div>
			{error === undefined || phase !== "idle" ? null : <ErrorLine text={error} />}
			{hexFailed && note !== undefined ? <output className={styles.quiet}>{t("hexFailed")}</output> : null}
			<p className={styles.quiet}>{t(hex ? "privacyHex" : "privacy")}</p>
		</>
	);
}

/** Speaks each answer that finishes while the sheet is open, but not into an open microphone. */
function Answers({ held, session, quiet }: Part & { readonly quiet: boolean }) {
	const { t } = useMessages(messages);
	const { playing, error, play, stop } = useAnswers({ held, session, quiet });
	if (playing === undefined) return error === undefined ? null : <ErrorLine text={error} />;
	return (
		<div className={styles.row} data-speaking={playing}>
			{playing === "playing" ? (
				<output className={styles.quiet}>{t("speaking")}</output>
			) : (
				<Button hierarchy="secondary" onClick={play}>
					{t("play")}
				</Button>
			)}
			<Button hierarchy="secondary" iconStart={<StopCircleIcon />} onClick={stop}>
				{t("stopSpeaking")}
			</Button>
		</div>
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
