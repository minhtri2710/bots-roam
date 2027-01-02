// What every open page does for notices, drawing nothing: it says what its person has on screen, tells the server that this
// browser is still theirs, and goes where a pressed notice leads.
// Adapted in part from Alerts by Jan Bureš, MIT: THIRD_PARTY_NOTICES.md.
import { BACKGROUND_CONTEXT } from "@earendil-works/pi-roam/v1";
import { navigate, useHeld } from "@earendil-works/pi-roam/v1/web";
import { useRoute } from "@earendil-works/pi-roam/v1/web/kit";
import { useEffect, useSyncExternalStore } from "react";
import { refreshWorker, subscription } from "./browser.ts";
import { MyNotices, OnScreen } from "./contract.ts";
import { OPEN_MESSAGE } from "./worker-file.ts";

const NOTHING = [] as const;
/** So long after they last touched it a person counts as at a page: one left open on a desk has seen nothing. */
const AT_IT_MS = 60_000;
const SIGNS = ["pointerdown", "pointermove", "keydown", "wheel", "touchstart", "focus"] as const;

// Opening the page is a sign too.
let lastSign = Date.now();
let timer: ReturnType<typeof setTimeout> | undefined;
const followers = new Set<() => void>();
const isAtIt = () => document.visibilityState === "visible" && document.hasFocus() && Date.now() - lastSign < AT_IT_MS;
const tell = () => {
	for (const changed of followers) changed();
};
const sign = () => {
	const was = isAtIt();
	lastSign = Date.now();
	clearTimeout(timer);
	timer = setTimeout(tell, AT_IT_MS);
	if (!was) tell();
};

function followSigns(changed: () => void): () => void {
	if (followers.size === 0) {
		timer = setTimeout(tell, AT_IT_MS);
		for (const name of SIGNS) window.addEventListener(name, sign, { passive: true });
		window.addEventListener("blur", tell);
		document.addEventListener("visibilitychange", tell);
	}
	followers.add(changed);
	return () => {
		followers.delete(changed);
		if (followers.size > 0) return;
		clearTimeout(timer);
		for (const name of SIGNS) window.removeEventListener(name, sign);
		window.removeEventListener("blur", tell);
		document.removeEventListener("visibilitychange", tell);
	};
}
/** Whether the person is at this page now. */
export const useIsAtIt = () => useSyncExternalStore(followSigns, isAtIt);

/** Tells that the person sees what `keys` name, in a list on screen. */
export function useSaw(keys: readonly string[]): void {
	const isThere = useIsAtIt();
	const hold = useHeld(MyNotices, {}, NOTHING);
	const saw = hold.kind === "ready" ? hold.held.plain.saw : undefined;
	const all = keys.join("\n");
	useEffect(() => {
		if (saw === undefined || !isThere || all === "") return;
		// Untold, a notice of what they saw may come: no harm that a page need speak of.
		void saw({ keys: all.split("\n") }, BACKGROUND_CONTEXT).catch(() => {});
	}, [saw, isThere, all]);
}

export function NoticesHold() {
	const isThere = useIsAtIt();
	const route = useRoute();
	const at = route.kind === "target" || route.kind === "at" ? route : undefined;
	const place = at && { workspace: at.target.workspace, inbox: at.piece[0] === "~inbox" };
	useHeld(OnScreen, isThere ? place : undefined, NOTHING);
	useHere();
	useOpened();
	return null;
}

function useHere(): void {
	const hold = useHeld(MyNotices, {}, NOTHING);
	const here = hold.kind === "ready" ? hold.held.plain.here : undefined;
	useEffect(() => {
		if (here === undefined) return;
		void (async () => {
			const own = await subscription();
			if (own === undefined) return;
			await refreshWorker();
			await here({ endpoint: own.endpoint }, BACKGROUND_CONTEXT);
			// Offline, or signed out meanwhile: the next page start tells it.
		})().catch(() => {});
	}, [here]);
}

function useOpened(): void {
	useEffect(() => {
		if (!("serviceWorker" in navigator)) return;
		const opened = ({ data, ports }: MessageEvent) => {
			if (data?.type !== OPEN_MESSAGE || typeof data.path !== "string") return;
			// Only a path of this Pi's own.
			if (new URL(data.path, window.location.origin).origin !== window.location.origin) return;
			ports[0]?.postMessage(true);
			navigate(data.path);
		};
		navigator.serviceWorker.addEventListener("message", opened);
		navigator.serviceWorker.startMessages();
		return () => navigator.serviceWorker.removeEventListener("message", opened);
	}, []);
}
