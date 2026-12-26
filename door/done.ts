// The jobs done today, for the door and the rail: the server's list begins 24 hours before the page connected.
import { useEffect, useState } from "react";
import type { Job } from "../contract.ts";

const DAY_MS = 86_400_000;

/** Those of `done` closed in the last 24 hours; each goes when its time is over, also on a page that stays open. */
export function useDoneToday(done: readonly Job[]): readonly Job[] {
	const [now, setNow] = useState(Date.now);
	const today = done.filter(({ changedAt }) => changedAt > now - DAY_MS);
	const oldest = Math.min(...today.map(({ changedAt }) => changedAt));
	useEffect(() => {
		if (oldest === Number.POSITIVE_INFINITY) return;
		// Counted from `now` too: a timer that rang early is set again.
		const timer = setTimeout(() => setNow(Date.now()), oldest + DAY_MS - Math.max(now, Date.now()));
		return () => clearTimeout(timer);
	}, [oldest, now]);
	return today;
}
