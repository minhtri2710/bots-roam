// What the live mode shows above the message box while it is on: that the microphone is open, the words, and what is next.
import { Button } from "@earendil-works/elanor-react";
import { useMessages } from "@earendil-works/pi-roam/v1/web";
import styles from "./live.module.css";
import { liveMessages } from "./live-messages.ts";
import type { LiveShown } from "./live-mode.ts";

type LivePanelProps = {
	readonly shown: LiveShown;
	readonly speaks: boolean;
	readonly onCancel: () => void;
	readonly onInterrupt: () => void;
};

export function LivePanel({ shown: { live, words, over, note }, speaks, onCancel, onInterrupt }: LivePanelProps) {
	const { t } = useMessages(liveMessages);
	return (
		<div className={styles.panel} data-live={live}>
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
