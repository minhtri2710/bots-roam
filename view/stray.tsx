// The second click of a double click goes to whatever lies under the pointer by then. Where the first one moved the page or
// closed a sheet, that is a button nobody meant: it could accept a job or decline a question. One guard drops such a click.
import { type ComponentType, type ReactNode, useEffect } from "react";
import styles from "./stray.module.css";

const PRESSED =
	"a, button, input, label, summary, [role=button], [role=checkbox], [role=menuitem], [role=option], [role=radio], [role=switch], [role=tab]";
/** Between the two presses. Near each other they are a double click also where the system doesn't count them. */
const DOUBLE_MS = 600;
const NEAR = { mouse: 6, touch: 24 };

/** The presses on a part of Bots. */
const onBots = new WeakSet<Event>();

/**
 * `Part` as a part of Bots: every component the plugin gives Pi goes through this. A press is told along React's tree, so
 * one in a sheet, a menu or a confirmation that `Part` opens counts too, wherever the page draws it.
 */
export function ofBots<P extends object>(Part: ComponentType<P>): (props: P) => ReactNode {
	return function OfBots(props: P) {
		return (
			<div className={styles.part} onPointerDownCapture={({ nativeEvent }) => onBots.add(nativeEvent)}>
				<Part {...props} />
			</div>
		);
	};
}

type Press = { readonly on: Element | null; readonly down: Event; readonly x: number; readonly y: number };

/**
 * Drops the second click of a double click that lands on another button than the first, where either is on a part of Bots.
 * Two on the rest of the page are Pi's own.
 */
export function StrayClicks() {
	useEffect(() => {
		/** What the reader meant: the first press of a row of quick ones. */
		let meant: Press | undefined;
		let latest: Press | undefined;
		const press = (event: PointerEvent) => {
			if (event.button !== 0 || !event.isPrimary) return;
			// Without a click of its own it still may have moved the page.
			meant = latest ?? meant;
			latest = pressOf(event, event);
		};
		const click = (event: MouseEvent) => {
			// A key's click, and one that a label passes on, had no press of its own.
			if (event.detail === 0 || latest === undefined) return;
			const now = pressOf(event, latest.down);
			latest = undefined;
			if (meant === undefined || !isSecond(meant, now, event) || now.on === meant.on) {
				meant = now;
				return;
			}
			if (now.on === null || !(onBots.has(meant.down) || onBots.has(now.down))) return;
			event.preventDefault();
			event.stopImmediatePropagation();
		};
		window.addEventListener("pointerdown", press, true);
		window.addEventListener("click", click, true);
		return () => {
			window.removeEventListener("pointerdown", press, true);
			window.removeEventListener("click", click, true);
		};
	}, []);
	return null;
}

function pressOf({ target, clientX: x, clientY: y }: MouseEvent, down: Event): Press {
	return { on: target instanceof Element ? target.closest(PRESSED) : null, down, x, y };
}

function isSecond(meant: Press, now: Press, event: MouseEvent): boolean {
	if (now.down.timeStamp - meant.down.timeStamp > DOUBLE_MS) return false;
	const isTouch = event instanceof PointerEvent && event.pointerType === "touch";
	return event.detail > 1 || Math.hypot(now.x - meant.x, now.y - meant.y) <= (isTouch ? NEAR.touch : NEAR.mouse);
}
