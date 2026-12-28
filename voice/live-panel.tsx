// What the live mode shows above the message box while it is on: that the microphone is open, the words, and what is next.
import { Button } from "@earendil-works/elanor-react";
import { useMessages } from "@earendil-works/pi-roam/v1/web";
import { useEffect, useRef } from "react";
import styles from "./live.module.css";
import { liveMessages } from "./live-messages.ts";
import type { LiveShown } from "./live-mode.ts";

type LivePanelProps = {
	readonly shown: LiveShown;
	readonly speaks: boolean;
	readonly onCancel: () => void;
	readonly onInterrupt: () => void;
	/** It can't be seen any more, as in a hidden tab of the session. */
	readonly onUnseen: () => void;
};

export function LivePanel({ shown, speaks, onCancel, onInterrupt, onUnseen }: LivePanelProps) {
	const { live, words, over, note } = shown;
	const { t } = useMessages(liveMessages);
	const panel = useRef<HTMLDivElement>(null);
	const unseen = useRef(onUnseen);
	unseen.current = onUnseen;
	useEffect(() => {
		const watch = new IntersectionObserver((seen) => {
			if (!seen.at(-1)!.isIntersecting) unseen.current();
		});
		watch.observe(panel.current!);
		return () => watch.disconnect();
	}, []);
	return (
		<div className={styles.panel} data-live={live} ref={panel}>
			<div className={styles.head}>
				{live === "starting" ? null : (
					<span className={styles.on}>
						<span aria-hidden="true" className={styles.dot} />
						{t("on")}
					</span>
				)}
				<output className={styles.state}>{t(live)}</output>
				{live === "sending" ? (
					<Button density="compact" hierarchy="secondary" onClick={onCancel}>
						{t("cancel")}
					</Button>
				) : live === "speaking" ? (
					<Button density="compact" hierarchy="secondary" onClick={onInterrupt}>
						{t("interrupt")}
					</Button>
				) : null}
			</div>
			{words === "" ? null : (
				<p className={styles.words} data-live-words="">
					{words}
				</p>
			)}
			{note === undefined ? null : <output>{t(note)}</output>}
			{live === "starting" ? (
				<p className={styles.quiet}>{t("notYet")}</p>
			) : speaks ? (
				<p className={styles.quiet}>{t(over ? "over" : "notOver")}</p>
			) : null}
		</div>
	);
}
