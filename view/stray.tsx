// The second click of a double click goes to whatever lies under the pointer by then. Where the first one moved the page or
// closed a sheet, that is a button nobody meant: it could accept a job or decline a question. One guard drops such a click.
import { type ComponentType, type ReactNode, useEffect } from "react";
import styles from "./stray.module.css";

const PRESSED =
	"a, button, input, label, summary, [role=button], [role=checkbox], [role=menuitem], [role=option], [role=radio], [role=switch], [role=tab]";
/** Between the two presses. Near each other they are a double click also where the system doesn't count them. */
export const DOUBLE_MS = 600;
const NEAR = { mouse: 6, touch: 24 };

/** The presses on a part of Bots. */
const onBots = new WeakSet<Event>();
/** Second presses on another button than the first, which was on none of Bots: dropped if this one is. */
const seconds = new WeakSet<Event>();
const dropped = new WeakSet<Event>();

/**
 * `Part` as a part of Bots: every component the plugin gives Pi goes through this. A press is told along React's tree, so
 * one in a sheet, a menu or a confirmation that `Part` opens counts too, wherever the page draws it.
 */
export function ofBots<P extends object>(Part: ComponentType<P>): (props: P) => ReactNode {
	return function OfBots(props: P) {
		return (
			<div
				className={styles.part}
				onPointerDownCapture={(event) => {
					onBots.add(event.nativeEvent);
					if (!seconds.has(event.nativeEvent)) return;
					dropped.add(event.nativeEvent);
					drop(event);
				}}
			>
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
			// Talk records and a menu opens on the way down, before there is a click to drop.
			if (meant === undefined || latest.on === null || latest.on === meant.on || !isSecond(meant, latest, event))
				return;
			if (!onBots.has(meant.down)) {
				seconds.add(event);
				return;
			}
			dropped.add(event);
			drop(event);
		};
		// Talk also ends a recording as it is let go.
		const release = (event: PointerEvent) => {
			if (event.isPrimary && latest !== undefined && dropped.has(latest.down)) drop(event);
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
			drop(event);
		};
		window.addEventListener("pointerdown", press, true);
		window.addEventListener("pointerup", release, true);
		window.addEventListener("pointercancel", release, true);
		window.addEventListener("click", click, true);
		return () => {
			window.removeEventListener("pointerdown", press, true);
			window.removeEventListener("pointerup", release, true);
			window.removeEventListener("pointercancel", release, true);
			window.removeEventListener("click", click, true);
		};
	}, []);
	return null;
}

/** Without its default a press on the way down gives no mousedown either. */
function drop(event: Pick<Event, "preventDefault" | "stopPropagation">) {
	event.preventDefault();
	event.stopPropagation();
}

function pressOf({ target, clientX: x, clientY: y }: MouseEvent, down: Event): Press {
	return { on: target instanceof Element ? target.closest(PRESSED) : null, down, x, y };
}

function isSecond(meant: Press, now: Press, event: MouseEvent): boolean {
	if (now.down.timeStamp - meant.down.timeStamp > DOUBLE_MS) return false;
	const isTouch = event instanceof PointerEvent && event.pointerType === "touch";
	return event.detail > 1 || Math.hypot(now.x - meant.x, now.y - meant.y) <= (isTouch ? NEAR.touch : NEAR.mouse);
}
