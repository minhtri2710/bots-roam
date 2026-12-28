// What happens once Talk is pressed: the recording and the way of what was said into the message box. The button only draws it.
import type { SessionId } from "@earendil-works/pi-roam/v1";
import { useAction } from "@earendil-works/pi-roam/v1/web";
import { type MouseEvent, type PointerEvent, useEffect, useRef, useState } from "react";
import type { VoiceHeld } from "./held.ts";
import { type Recording, record } from "./record.ts";
import { useSummary } from "./summary.ts";
import { RECORDING_SECONDS } from "./wav.ts";

/** A press longer than this is a hold: letting go ends the recording. */
const HOLD_MS = 400;

export type Phase = "idle" | "starting" | "recording" | "writing";
export type Note = "written" | "nothingHeard" | "noMicrophone" | "notWritten";

export type TalkingOf = {
	readonly held: VoiceHeld;
	readonly session: SessionId;
	/** Puts a transcript into the composer's draft, which only the person sends. */
	readonly onText: (text: string) => void;
	readonly onTalking: (talking: boolean) => void;
};

export function useTalking({ held, session, onText, onTalking }: TalkingOf) {
	const action = useAction(held);
	const [phase, setPhase] = useState<Phase>("idle");
	const [seconds, setSeconds] = useState(0);
	const [note, setNote] = useState<Note>();
	const [hexFailed, setHexFailed] = useState(false);
	const recording = useRef<Recording>(undefined);
	/** The request for the microphone that still counts: a stream that comes for any other is stopped at once. */
	const request = useRef<symbol>(undefined);
	/** `at`: when it was pressed, by the browser. A busy page hears of it, and of its end, later. */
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
	/** What the button does: a tap, a hold and the keyboard. */
	const button = {
		onClick: ({ detail }: MouseEvent) => {
			// A pointer's press began it already; a key's click has no detail.
			if (detail === 0 || press.current?.began !== true) toggle();
		},
		onContextMenu: (event: MouseEvent) => event.preventDefault(),
		onPointerCancel: () => {
			if (press.current?.began) discard();
		},
		onPointerDown: (event: PointerEvent<HTMLElement>) => {
			if (event.button !== 0) return;
			const began = phase === "idle";
			press.current = { at: event.nativeEvent.timeStamp, began };
			if (!began) return;
			try {
				event.currentTarget.setPointerCapture(event.pointerId);
			} catch {
				// The browser no longer knows this pointer: the press counts all the same.
			}
			void begin();
		},
		onPointerUp: ({ nativeEvent }: PointerEvent) => {
			// Let go while the browser still asks for the microphone: it goes on as after a tap.
			const { at, began } = press.current ?? { at: 0, began: false };
			if (began && phase === "recording" && nativeEvent.timeStamp - at >= HOLD_MS) void end();
		},
	};
	return { phase, seconds, note, hexFailed, error: action.error, button, discard };
}
