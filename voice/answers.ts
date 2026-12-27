// Reads each answer that finishes while its view is open aloud, but not into an open microphone.
import type { EpochMs, SessionId } from "@earendil-works/pi-roam/v1";
import { useAction } from "@earendil-works/pi-roam/v1/web";
import { useCallback, useEffect, useRef, useState } from "react";
import type { VoiceHeld } from "./held.ts";
import { useSummary } from "./summary.ts";

/** `quiet`: the microphone is open. */
export function useAnswers({
	held,
	session,
	quiet,
}: {
	readonly held: VoiceHeld;
	readonly session: SessionId;
	readonly quiet: boolean;
}) {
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
	return { playing, error, play, stop };
}
