// The one place where "Stop all work" ends what is at work outside of jobs. There is nothing of the kind yet: the use of this
// Mac's apps goes here when it is merged. What that takes, read in its code:
// - Every row of `MacStore`'s `jobs.open` asked for by `at` gets `stopJob(id, ctx, "job-stopped")`, one that still waits for
//   its yes too. Not `stopJob`'s own "stopped": its session would be told, and that message starts a run there. Its answer
//   `true` says that the stop was taken, not that the use has ended.
// - What still runs are the rows of `jobs.due` asked for by `at` with `state !== "ended" || isLeft(row)`: `usesOf` without its
//   session. An ended row that is only still to be told is in `due` as well, and runs no more. Answer `namesOf(row.apps)`.
// - `endWork` in jobs/follow.ts ends the uses of a job it stops. A job that had ended before, with nothing at work in its
//   session, doesn't get there, and a session without a job never does: so all rows are gone through here.
import type { Ctx, PiRoamPrincipal } from "@earendil-works/pi-roam/v1";

/**
 * Ends what was at work by `at`, and names what still runs. Called as the button is pressed, before the pauses count (a use
 * that ends because its bot is paused tells its session), and again until it names nothing. Safe to repeat.
 */
export async function endUses(_at: number, _ctx: Ctx<PiRoamPrincipal>): Promise<string[]> {
	return [];
}
