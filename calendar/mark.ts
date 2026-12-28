// The mark of a session whose conversation may hold what somebody wrote into a calendar, and how it goes on to others.
// `full`: it read the calendar, or words of a session with that mark that nobody allowed. `light`: it was given a text that a
// person read and allowed, or words of a session with a light mark.
import type { Ctx, PiRoamPrincipal, SessionId } from "@earendil-works/pi-roam/v1";
import type { Mark } from "./contract.ts";
import { CalendarStore } from "./store.ts";

type Call = Ctx<PiRoamPrincipal>;

export async function markOf(session: SessionId, root: Call): Promise<Mark> {
	const [row] = (await (await root.get(CalendarStore, {})).marks.of.page({ session }, 1, root)).items;
	return row === undefined ? null : row.full ? "full" : "light";
}

/** Before a word of it is told. A mark that is there already is never lowered. */
export async function note(session: SessionId, mark: Mark, root: Call): Promise<void> {
	if (mark !== null) await (await root.get(CalendarStore, {})).note({ session, mark }, root);
}

/** `to` is about to get a text of `from`, which a person allowed where `from` has the full mark. */
export const noteTold = async (to: SessionId, from: SessionId, root: Call): Promise<void> =>
	note(to, (await markOf(from, root)) && "light", root);
