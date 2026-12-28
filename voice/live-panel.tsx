// What the live mode shows above the message box while it is on: that the microphone is open, the words, and what is next.
import { Button } from "@earendil-works/elanor-react";
import { useMessages } from "@earendil-works/pi-roam/v1/web";
import { type RefObject, useEffect, useRef, useState } from "react";
import styles from "./live.module.css";
import { liveMessages } from "./live-messages.ts";
import type { LiveShown } from "./live-mode.ts";

type LivePanelProps = {
	readonly shown: LiveShown;
	readonly speaks: boolean;
	readonly onCancel: () => void;
	readonly onInterrupt: () => void;
	readonly onEnd: () => void;
	/** Nothing that shows and ends it can be reached any more, as in a hidden tab of the session or behind a dialog. */
	readonly onUnseen: () => void;
	/** Has the button that ends it. */
	readonly row: RefObject<HTMLElement | null>;
};

const LOOK_MS = 200;
/** Whether its middle can be seen and pressed: not scrolled away, cut off, covered, hidden or behind a phone's keyboard. */
function isReachable(of: Element | null | undefined): boolean {
	if (!of) return false;
	const { left, top, width, height } = of.getBoundingClientRect();
	const [x, y] = [left + width / 2, top + height / 2];
	const seen = window.visualViewport;
	if (seen && (x < seen.offsetLeft || x > seen.offsetLeft + seen.width)) return false;
	if (seen && (y < seen.offsetTop || y > seen.offsetTop + seen.height)) return false;
	const at = width > 0 && height > 0 ? document.elementFromPoint(x, y) : null;
	return at !== null && of.contains(at);
}

export function LivePanel({ shown, speaks, onCancel, onInterrupt, onEnd, onUnseen, row }: LivePanelProps) {
	const { live, words, over, note } = shown;
	const { t } = useMessages(liveMessages);
	const head = useRef<HTMLDivElement>(null);
	const bar = useRef<HTMLDivElement>(null);
	const [isAway, setIsAway] = useState(false);
	const unseen = useRef(onUnseen);
	unseen.current = onUnseen;
	useEffect(() => {
		const timer = setInterval(() => {
			const isHere = isReachable(head.current) && isReachable(row.current?.querySelector("[data-talk]"));
			setIsAway(!isHere);
			const seen = window.visualViewport;
			if (seen && bar.current !== null) {
				bar.current.style.left = `${seen.offsetLeft + seen.width / 2}px`;
				bar.current.style.marginTop = `${seen.offsetTop}px`;
			}
			if (!isHere && bar.current !== null && !isReachable(bar.current)) unseen.current();
		}, LOOK_MS);
		return () => clearInterval(timer);
	}, [row]);
	useEffect(() => {
		// Above everything, wherever the message box is.
		if (isAway) bar.current?.showPopover();
	}, [isAway]);
	return (
		<div className={styles.panel} data-live={live}>
			{isAway ? (
				<div className={styles.bar} data-live-bar="" popover="manual" ref={bar}>
					{live === "starting" ? null : <span aria-hidden="true" className={styles.dot} />}
					<span>{t(live === "starting" ? "starting" : "on")}</span>
					<Button density="compact" hierarchy="secondary" onClick={onEnd}>
						{t("end")}
					</Button>
				</div>
			) : null}
			<div className={styles.head} ref={head}>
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
