// What this page shows now, so that one thing isn't there twice.
import { plugin, useNarrowViewport, usePageSlot } from "@earendil-works/pi-roam/v1/web";
import { createContext, type RefObject, useEffect } from "react";
import { botsPlugin } from "../plugin.ts";

const slots = plugin(botsPlugin.name);
/** Whether the rail is in sight with a coordinator's row, which has the number of what waits for the reader. */
export const RailShown = slots.pageSlot<boolean>("rail-shown", { initial: false });
/** How many buttons of a session show that number: the door's own isn't needed beside them. */
export const FaceCounts = slots.pageSlot<number>("face-counts", { initial: 0 });
/** Set around the conversation in the door's sheet. */
export const InDoor = createContext(false);

/** Tells whether `at`, the row that `has` the number, is in sight. A collapsed sidebar keeps it, hidden; so does a phone's drawer. */
export function useTellRail(at: RefObject<HTMLElement | null>, has: boolean): void {
	const narrow = useNarrowViewport();
	const [, setShown] = usePageSlot(RailShown);
	useEffect(() => {
		const element = at.current;
		if (element === null || narrow || !has) return;
		const tell = () => setShown(element.checkVisibility());
		const observer = new ResizeObserver(tell);
		// The row's own size isn't told while it is hidden; its sidebar's is.
		observer.observe(element.closest("aside") ?? element);
		tell();
		return () => {
			observer.disconnect();
			setShown(false);
		};
	}, [at, narrow, has, setShown]);
}
