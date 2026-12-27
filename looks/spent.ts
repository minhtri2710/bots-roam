// How many of the wakes a day a coordinator has used: its looks and what it waited for count together.
import type { CoordinatorId } from "../contract.ts";
import type { Call } from "../dream/places.ts";
import { allOf } from "../jobs/store.ts";
import { type WaitRow, WaitStore } from "../waits/store.ts";
import { LookStore, type Wake } from "./store.ts";

const DAY_MS = 24 * 3_600_000;
const PAGE = 100;

export type Spent = {
	readonly wakes: readonly Pick<Wake, "at">[];
	readonly waits: readonly Pick<WaitRow, "wake" | "wokenAt">[];
};
/** In the 24 hours before `now`. Several waits told in one message are one wake. */
export function spentOf({ wakes, waits }: Spent, now: number): number {
	const isLate = (at: number | null) => at !== null && at > now - DAY_MS;
	return (
		wakes.filter(({ at }) => isLate(at)).length +
		new Set(waits.filter(({ wokenAt }) => isLate(wokenAt)).map(({ wake }) => wake)).size
	);
}

export async function spentAt(coordinator: CoordinatorId, now: number, ctx: Call): Promise<number> {
	const looks = await ctx.get(LookStore, {});
	const store = await ctx.get(WaitStore, {});
	const wakes = await allOf((options) => looks.wakes.of.page({ coordinator }, PAGE, ctx, options));
	const waits = await allOf((options) => store.waits.of.page({ coordinator }, PAGE, ctx, options));
	return spentOf({ wakes, waits }, now);
}
