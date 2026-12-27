// The microphone and the voice in the door's sheet. What was said goes into the message box, never further.
import { Button } from "@earendil-works/elanor-react";
import type { EpochMs, SessionId, WorkspaceId } from "@earendil-works/pi-roam/v1";
import type { SessionSummary } from "@earendil-works/pi-roam/v1/sessions";
import {
	ErrorLine,
	StopCircleIcon,
	useAction,
	useHeld,
	useMessages,
	useWorkspace,
} from "@earendil-works/pi-roam/v1/web";
import { useCallback, useEffect, useRef, useState } from "react";
import { useSettings } from "../view/data.ts";
import { Voice, type VoiceState } from "./contract.ts";
import { messages } from "./messages.ts";
import { hasMicrophone, type Recording, record } from "./record.ts";
import styles from "./voice.module.css";
import { RECORDING_SECONDS } from "./wav.ts";

/** `onText`: puts a transcript into the composer's draft, which only the person sends. */
export type VoiceProps = { readonly session: SessionId; readonly onText: (text: string) => void };

const HEX = ["hex"] as const;
const ACTIVITY = ["activity"] as const;
/** A press longer than this is a hold: letting go ends the recording. */
const HOLD_MS = 400;
const AGAIN_MS = 3_000;

function useVoice() {
	const hold = useHeld(Voice, {}, HEX);
	return hold.kind === "ready" ? hold.held : undefined;
}
type VoiceHeld = NonNullable<ReturnType<typeof useVoice>>;

export function useSummary(session: SessionId): SessionSummary | null | undefined {
	const hold = useWorkspace(session, ACTIVITY);
	return hold.kind === "ready"
		? ((hold.held.data.activity?.summary as SessionSummary | undefined) ?? null)
		: undefined;
}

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

type Phase = "idle" | "starting" | "recording" | "writing";
type Note = "written" | "nothingHeard" | "noMicrophone" | "notWritten";

function Talk({
	held,
	session,
	onText,
	onTalking,
	hex,
}: Part & Pick<VoiceProps, "onText"> & { readonly onTalking: (talking: boolean) => void; readonly hex: boolean }) {
	const { t } = useMessages(messages);
	const action = useAction(held);
	const [phase, setPhase] = useState<Phase>("idle");
	const [seconds, setSeconds] = useState(0);
	const [note, setNote] = useState<Note>();
	const [hexFailed, setHexFailed] = useState(false);
	const recording = useRef<Recording>(undefined);
	/** The request for the microphone that still counts: a stream that comes for any other is stopped at once. */
	const request = useRef<symbol>(undefined);
	const press = useRef<{ readonly at: number; readonly began: boolean }>(undefined);
	const gone = useRef(false);
	const go = (next: Phase) => {
		setPhase(next);
		onTalking(next !== "idle");
	};

	const begin = async () => {
		setNote(undefined);
		setHexFailed(false);
		setSeconds(0);
		go("starting");
		const mine = Symbol();
		request.current = mine;
		try {
			const now = await record();
			if (request.current !== mine) return now.discard();
			request.current = undefined;
			recording.current = now;
			void now.ended.then(() => {
				if (recording.current === now) void latest.current();
			});
			go("recording");
		} catch {
			if (request.current !== mine) return;
			request.current = undefined;
			setNote("noMicrophone");
			go("idle");
		}
	};
	const take = () => {
		const now = recording.current;
		recording.current = undefined;
		return now;
	};
	const discard = () => {
		// What is written down already goes on.
		if (request.current === undefined && recording.current === undefined) return;
		request.current = undefined;
		take()?.discard();
		go("idle");
	};
	const end = async () => {
		const now = take();
		if (now === undefined) return;
		go("writing");
		try {
			const audio = await now.end();
			const result = await action.run((ctx) => held.plain.transcribe({ session, audio }, ctx));
			if (gone.current) return;
			if (result.kind === "done") {
				if (result.value.text !== "") onText(result.value.text);
				setNote(result.value.text === "" ? "nothingHeard" : "written");
				setHexFailed(result.value.hexFailed);
			}
		} catch (error) {
			const { name, message } = error as Error;
			console.error(`bots: reading the recording: ${name}: ${message}`);
			setNote("notWritten");
		}
		go("idle");
	};
	// The composer doesn't tell when it sent: a run that starts or an answer that comes does.
	const summary = useSummary(session);
	const turn = `${summary?.run} ${summary?.answeredAt}`;
	const seen = useRef(turn);
	useEffect(() => {
		if (seen.current === turn) return;
		seen.current = turn;
		setNote((now) => (now === "written" ? undefined : now));
	}, [turn]);
	const latest = useRef(end);
	useEffect(() => {
		latest.current = end;
	});
	useEffect(() => {
		if (phase !== "recording") return;
		const started = Date.now();
		const timer = setInterval(() => {
			const now = Math.floor((Date.now() - started) / 1_000);
			setSeconds(now);
			if (now >= RECORDING_SECONDS) void latest.current();
		}, 250);
		return () => clearInterval(timer);
	}, [phase]);
	useEffect(() => {
		gone.current = false;
		return () => {
			gone.current = true;
			request.current = undefined;
			recording.current?.discard();
			recording.current = undefined;
			onTalking(false);
		};
	}, [onTalking]);

	const toggle = () => {
		if (phase === "idle") void begin();
		else if (phase === "recording") void end();
	};
	return (
		<>
			<div className={styles.row}>
				<Button
					className={styles.talk}
					data-talk={phase}
					hierarchy={phase === "recording" ? "primary" : "secondary"}
					iconStart={phase === "recording" ? <StopCircleIcon /> : <MicrophoneIcon />}
					onClick={({ detail }) => {
						// A pointer's press began it already; a key's click has no detail.
						if (detail === 0 || press.current?.began !== true) toggle();
					}}
					onContextMenu={(event) => event.preventDefault()}
					onPointerCancel={() => {
						if (press.current?.began) discard();
					}}
					onPointerDown={(event) => {
						if (event.button !== 0) return;
						const began = phase === "idle";
						press.current = { at: Date.now(), began };
						if (!began) return;
						try {
							event.currentTarget.setPointerCapture(event.pointerId);
						} catch {
							// The browser no longer knows this pointer: the press counts all the same.
						}
						void begin();
					}}
					onPointerUp={() => {
						// Let go while the browser still asks for the microphone: it goes on as after a tap.
						const { at, began } = press.current ?? { at: 0, began: false };
						if (began && phase === "recording" && Date.now() - at >= HOLD_MS) void end();
					}}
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
			{action.error === undefined || phase !== "idle" ? null : <ErrorLine text={action.error} />}
			{hexFailed && note !== undefined ? <output className={styles.quiet}>{t("hexFailed")}</output> : null}
			<p className={styles.quiet}>{t(hex ? "privacyHex" : "privacy")}</p>
		</>
	);
}

/** Speaks each answer that finishes while the sheet is open, but not into an open microphone. */
function Answers({ held, session, quiet }: Part & { readonly quiet: boolean }) {
	const { t } = useMessages(messages);
	const { overlap, error } = useAction(held);
	const summary = useSummary(session);
	const answeredAt = summary === undefined ? undefined : (summary?.answeredAt ?? 0);
	const told = useRef<number>(undefined);
	const audio = useRef<HTMLAudioElement>(undefined);
	const [playing, setPlaying] = useState<"playing" | "waiting">();
	const silent = useRef(quiet);
	silent.current = quiet;

	const stop = useCallback(() => {
		const now = audio.current;
		audio.current = undefined;
		if (now !== undefined) {
			now.pause();
			URL.revokeObjectURL(now.src);
		}
		setPlaying(undefined);
	}, []);
	const play = useCallback(() => {
		const now = audio.current;
		now?.play().then(
			() => audio.current === now && setPlaying("playing"),
			// Browsers play nothing on a page nobody pressed anything on yet.
			() => audio.current === now && setPlaying("waiting"),
		);
	}, []);
	useEffect(() => {
		if (quiet) stop();
	}, [quiet, stop]);
	useEffect(
		() => () => {
			// Sound still being made on the server is for a view that is gone.
			told.current = undefined;
			stop();
		},
		[stop],
	);
	useEffect(() => {
		if (answeredAt === undefined) return;
		const after = told.current;
		told.current = answeredAt;
		if (after === undefined || answeredAt <= after || silent.current) return;
		void overlap((ctx) => held.plain.speak({ session, after: after as EpochMs }, ctx)).then((result) => {
			if (result.kind !== "done" || result.value === null || silent.current || told.current !== answeredAt) return;
			stop();
			const made = new Audio(
				URL.createObjectURL(new Blob([result.value as Uint8Array<ArrayBuffer>], { type: "audio/mp4" })),
			);
			made.addEventListener("ended", () => audio.current === made && stop());
			audio.current = made;
			play();
		});
	}, [answeredAt, held, overlap, play, session, stop]);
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
