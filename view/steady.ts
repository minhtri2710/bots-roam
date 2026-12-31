// A list whose rows change their places by themselves: a press there must not land on another row than the reader meant.
import { type SyntheticEvent, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { DOUBLE_MS } from "./stray.tsx";

/** What it takes to notice that something moved, and to hold back a press that was on its way. */
const NOTICE_MS = 350;
/** From one press to the next of who works through a list. */
const STILL_MS = 3_000;
const LOOK_MS = 50;

/**
 * The order of `ids`. From `hold` until `STILL_MS` after the pointer was let go, or a mouse last moved there, it is the one
 * from before: what comes meanwhile waits, and what goes stays in it, so that its place can be kept.
 */
export function useOrder(ids: readonly string[]) {
	const [held, setHeld] = useState<readonly string[]>();
	const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
	const letGo = useCallback(() => {
		clearTimeout(timer.current);
		timer.current = setTimeout(() => setHeld(undefined), STILL_MS);
	}, []);
	useEffect(() => {
		if (held === undefined) return;
		const end = ({ type, target }: Event) => {
			// Not each button that loses the focus.
			if (type !== "blur" || target === window) letGo();
		};
		// A menu takes the release, another window or page may.
		const ends = ["pointerup", "pointercancel", "contextmenu", "blur", "visibilitychange"];
		for (const one of ends) window.addEventListener(one, end, true);
		return () => {
			clearTimeout(timer.current);
			for (const one of ends) window.removeEventListener(one, end, true);
		};
	}, [held, letGo]);
	return {
		order: held ?? ids,
		hold: () => {
			clearTimeout(timer.current);
			setHeld((before) => before ?? ids);
		},
		/** The pointer moves there; `isDown`: with a button held. */
		stay: (isDown: boolean) => {
			if (held !== undefined && !isDown) letGo();
		},
	};
}

type Button = {
	readonly is: string;
	readonly box: DOMRect;
	/** Where it lies in the page, wherever the reader scrolled to. */
	readonly x: number;
	readonly y: number;
};
type Seen = { readonly at: number; readonly buttons: readonly Button[] };
type Point = { readonly x: number; readonly y: number };

/** Whether nothing moved but by the reader's scrolling, which leaves parts of a pixel. */
const isSame = (one: Seen, other: Seen) =>
	one.buttons.length === other.buttons.length &&
	one.buttons.every(({ is, x, y }, i) => {
		const now = other.buttons[i]!;
		return is === now.is && Math.abs(x - now.x) <= 1 && Math.abs(y - now.y) <= 1;
	});

/**
 * Looks where the buttons really lie, as they move for many reasons: rows come, grow and go, and so does what is above them,
 * and the browser may scroll along. A press does nothing on a button that wasn't there all the last `NOTICE_MS`; it is dim
 * that long. Neither does one that ends on another button than it began on.
 * `ids`: the rows in the list `rows`. `on` goes to what holds the list and the buttons around it.
 */
export function useSteady(ids: readonly string[], { hold, stay }: Pick<ReturnType<typeof useOrder>, "hold" | "stay">) {
	const all = useRef<HTMLDivElement>(null);
	const rows = useRef<HTMLUListElement>(null);
	const drawn = useRef(ids);
	const past = useRef<readonly Seen[]>([]);
	const heights = useRef(new Map<string, number>());

	const rowOf = (target: Element) => {
		const row = [...(rows.current?.children ?? [])].findIndex((one) => one.contains(target));
		return drawn.current[row] ?? "";
	};
	// One button may become another in its place.
	const nameOf = (button: HTMLElement) => [rowOf(button), button.textContent, button.dataset.ask].join("\n");
	const see = (): Seen => {
		heights.current = new Map(
			[...(rows.current?.children ?? [])].map((one, i) => [
				drawn.current[i] ?? "",
				one.getBoundingClientRect().height,
			]),
		);
		let [left, top] = [0, 0];
		for (let one: Element | null = all.current; one !== null; one = one.parentElement) {
			left += one.scrollLeft;
			top += one.scrollTop;
		}
		const buttons = [...(all.current?.querySelectorAll<HTMLElement>("a, button") ?? [])].map((one) => {
			const box = one.getBoundingClientRect();
			return { is: nameOf(one), box, x: box.x + left, y: box.y + top };
		});
		return { at: performance.now(), buttons };
	};
	const isNew = (now: Seen, button: string, { x, y }: Point) =>
		past.current.some(
			(was) =>
				!isSame(was, now) &&
				!was.buttons.some(
					({ is, box }) => is === button && x >= box.left && x < box.right && y >= box.top && y < box.bottom,
				),
		);
	const look = () => {
		const now = see();
		const last = past.current.at(-1);
		const hasMoved = last !== undefined && !isSame(last, now);
		// It counts as there until the move was seen, so that a button is dim exactly as long as it takes no press.
		const before = hasMoved ? [...past.current.slice(0, -1), { ...last, at: now.at }] : past.current;
		past.current = before.filter(({ at }) => now.at - at < NOTICE_MS);
		if (hasMoved) {
			for (const one of all.current?.querySelectorAll<HTMLElement>("a, button") ?? []) {
				const { x, y, width, height } = one.getBoundingClientRect();
				if (isNew(now, nameOf(one), { x: x + width / 2, y: y + height / 2 }))
					one.animate({ opacity: [0.4, 0.4] }, NOTICE_MS);
			}
		}
		past.current = [...past.current, now];
		return now;
	};
	const looks = useRef(look);
	useLayoutEffect(() => {
		drawn.current = ids;
		looks.current = look;
		look();
	});
	useEffect(() => {
		const timer = setInterval(() => looks.current(), LOOK_MS);
		return () => clearInterval(timer);
	}, []);

	const buttonOf = ({ target }: SyntheticEvent) => {
		const button = all.current?.contains(target as Node)
			? (target as Element).closest<HTMLElement>("a, button")
			: null;
		return { button, is: button === null ? "" : nameOf(button) };
	};
	const pressed = useRef<ReturnType<typeof buttonOf> & { readonly isStray: boolean }>(undefined);
	return {
		rows,
		/** How high the row was that has gone. */
		heightOf: (id: string) => heights.current.get(id),
		on: {
			ref: all,
			onPointerDownCapture: (event: SyntheticEvent<Element, PointerEvent>) => {
				const target = event.target as Element;
				const press = buttonOf(event);
				const isStray =
					press.button !== null &&
					isNew(look(), press.is, { x: event.nativeEvent.clientX, y: event.nativeEvent.clientY });
				pressed.current = { ...press, isStray };
				// Not a press in a sheet that a row opened.
				if (all.current?.contains(target)) hold();
			},
			onPointerMoveCapture: (event: SyntheticEvent<Element, PointerEvent>) => stay(event.nativeEvent.buttons !== 0),
			onClickCapture: (event: SyntheticEvent<Element, MouseEvent>) => {
				const press = pressed.current;
				pressed.current = undefined;
				// A key's click had no press. A finger's goes to what lies there as it is let go.
				if (press === undefined || event.nativeEvent.detail === 0) return;
				const { button, is } = buttonOf(event);
				if (!press.isStray && button === press.button && is === press.is) return;
				event.preventDefault();
				event.stopPropagation();
			},
		},
	};
}

/** Which rows have stood in a list for `DOUBLE_MS`: they don't fold away while it is there, nor what is open in them. */
export function useStays() {
	const since = useRef(new Map<string, number>());
	return {
		stays: (id: string) => performance.now() - (since.current.get(id) ?? Number.POSITIVE_INFINITY) >= DOUBLE_MS,
		/** Told after each drawing. */
		shows: (ids: readonly string[]) => {
			const at = performance.now();
			since.current = new Map(ids.map((id) => [id, since.current.get(id) ?? at]));
		},
		forget: () => since.current.clear(),
	};
}
