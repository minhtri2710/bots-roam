// What stands beside the live mode's button while it is on: the state for a screen reader, what he must know, and the bar that
// ends it while the button is out of reach.
import { Button } from "@earendil-works/elanor-react";
import { useMessages } from "@earendil-works/pi-roam/v1/web";
import { type ReactNode, type RefObject, useEffect, useRef, useState } from "react";
import styles from "./live.module.css";
import { liveMessages } from "./live-messages.ts";
import type { LiveShown } from "./live-mode.ts";

type LivePanelProps = {
	readonly shown: LiveShown;
	readonly line: (text: string) => ReactNode;
	readonly onEnd: () => void;
	/** Nothing that shows and ends it can be reached any more, as in a hidden tab of the session or behind a dialog. */
	readonly onUnseen: () => void;
	/** Has the button that ends it. */
	readonly row: RefObject<HTMLElement | null>;
};

const LOOK_MS = 200;
/** How long a line stays that tells him something. */
export const TOLD_MS = 8_000;

/** What it does now, in words. */
export const stateOf = ({ live, over }: LiveShown) => (live === "speaking" && over ? "over" : live);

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

export function LivePanel({ shown, line, onEnd, onUnseen, row }: LivePanelProps) {
	const { live, note } = shown;
	const { t } = useMessages(liveMessages);
	const bar = useRef<HTMLDivElement>(null);
	const [isAway, setIsAway] = useState(false);
	const unseen = useRef(onUnseen);
	unseen.current = onUnseen;
	useEffect(() => {
		const timer = setInterval(() => {
			const isHere = isReachable(row.current?.querySelector("[data-talk]"));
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
	const [isTold, setIsTold] = useState(false);
	useEffect(() => {
		setIsTold(false);
		if (note === undefined) return;
		const timer = setTimeout(() => setIsTold(true), TOLD_MS);
		return () => clearTimeout(timer);
	}, [note]);
	const isStarting = live === "starting";
	return (
		<>
			{isAway ? (
				<div className={styles.bar} data-live-bar="" popover="manual" ref={bar}>
					{isStarting ? null : <span aria-hidden="true" className={styles.dot} />}
					<span>{t(isStarting ? "ready" : "on")}</span>
					<Button density="compact" hierarchy="secondary" onClick={onEnd}>
						{t("end")}
					</Button>
				</div>
			) : null}
			{note === undefined || isTold ? null : line(t("kept"))}
			<output className={styles.heard} data-live={live}>
				{t(stateOf(shown))}
			</output>
		</>
	);
}
