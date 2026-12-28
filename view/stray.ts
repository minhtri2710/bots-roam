// The second click of a double click goes to whatever lies under the pointer by then. Where the first one moved the page,
// that is a button nobody meant: it could accept a job or decline a question. One guard for the page drops such a click.
import { useEffect } from "react";

/** What is of Bots. A press that began or ends there is looked at; the rest of the page is Pi's. */
const OURS =
	"[data-bots], [data-bots-brief], [data-bot-page], [data-bot-reminder], [data-bot-side], [data-open-bot-side], [data-door], [data-door-sheet], [data-rail-bot], [data-rail-head], [data-rail-fold]";
const PRESSED =
	"a, button, input, label, summary, [role=button], [role=checkbox], [role=menuitem], [role=option], [role=radio], [role=switch], [role=tab]";
/** Between the two presses. Near each other they are a double click also where the system doesn't count them. */
const DOUBLE_MS = 600;
const NEAR = { mouse: 6, touch: 24 };

type Press = {
	readonly on: Element | null;
	readonly isOurs: boolean;
	readonly at: number;
	readonly x: number;
	readonly y: number;
};

export function StrayClicks() {
	useEffect(() => {
		/** What the reader meant: the first press of a row of quick ones. */
		let meant: Press | undefined;
		let latest: Press | undefined;
		const press = (event: PointerEvent) => {
			if (event.button !== 0 || !event.isPrimary) return;
			// Without a click of its own it still may have moved the page.
			meant = latest ?? meant;
			latest = pressOf(event);
		};
		const click = (event: MouseEvent) => {
			// A key's click, and one that a label passes on, had no press of its own.
			if (event.detail === 0 || latest === undefined) return;
			const now = { ...pressOf(event), at: latest.at };
			latest = undefined;
			const isSecond =
				meant !== undefined && now.at - meant.at <= DOUBLE_MS && (event.detail > 1 || isNear(meant, now, event));
			if (!isSecond || meant === undefined || now.on === meant.on) {
				meant = now;
				return;
			}
			if (now.on === null || !(meant.isOurs || now.isOurs)) return;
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

function pressOf({ target, timeStamp, clientX, clientY }: MouseEvent): Press {
	const on = target instanceof Element ? target : null;
	return {
		on: on?.closest(PRESSED) ?? null,
		isOurs: on !== null && on.closest(OURS) !== null,
		...{ at: timeStamp, x: clientX, y: clientY },
	};
}

function isNear(meant: Press, now: Press, event: MouseEvent): boolean {
	const isTouch = event instanceof PointerEvent && event.pointerType === "touch";
	const far = Math.hypot(now.x - meant.x, now.y - meant.y);
	return far <= (isTouch ? NEAR.touch : NEAR.mouse);
}
