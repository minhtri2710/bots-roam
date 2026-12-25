// What looks tell a page, and the request a coordinator raises to tell its person something. No import from
// ../contract.ts: that one imports this.
import {
	arr,
	bool,
	EpochMs,
	editor,
	int,
	nul,
	obj,
	oneOf,
	opt,
	type Static,
	str,
	union,
	WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { messages } from "../messages.ts";
import { botsPlugin } from "../plugin.ts";

const TimeOrNull = union([EpochMs, nul()]);
/** A coordinator's looks as a reader may see them: only projects they see. */
export const Looks = obj({
	next: TimeOrNull,
	/** Messages that woke it in the last 24 hours, for which `wakesPerDay` in the settings is the most. */
	wakes: int({ min: 0 }),
	/** How many changes wait for the next wake. */
	held: int({ min: 0 }),
	projects: arr(
		obj({
			project: WorkspaceId,
			name: str(),
			last: TimeOrNull,
			/** Why the last look failed; empty when it went well. */
			broken: str(),
			muted: bool(),
		}),
	),
});
export type Looks = Static<typeof Looks>;
export const NO_LOOKS: Looks = { next: null, wakes: 0, held: 0, projects: [] };
export const Mute = obj({ project: WorkspaceId, muted: bool() });

export const CHOICES_MAX = 6;
export const ANSWER_MAX = 4_000;
/** `matter`: what it is about, the same each time (such as a pull request's address): one open request for each. */
export const PersonAsk = {
	matter: str({ min: 1, max: 200 }),
	what: str({ min: 1, max: 1_000 }),
	why: str({ min: 1, max: 1_000 }),
	choices: opt(arr(str({ min: 1, max: 200 }), { max: CHOICES_MAX })),
};
/** `open`: it waits there already. `dismissed`: a person dismissed the matter and nothing changed since. */
export const Asked = obj({ state: oneOf("asked", "open", "dismissed") });

/** A coordinator tells or asks its person something. Dismissing it is the request's own decline. */
export const PersonRequest = botsPlugin.request("ask", {
	version: 1,
	input: obj({ coordinator: str(), ...PersonAsk }),
	answer: obj({ choice: opt(str({ max: 200 })), text: opt(str({ max: ANSWER_MAX })) }),
	answeredBy: { atLeast: editor },
	raisedBy: "agents",
	title: messages.message("requestAsk"),
	describe: ({ coordinator, what }) => `${coordinator}: ${what}`,
	waiting: "Waiting for a person's answer",
	// The plugin sends the answer to the session that asked.
	notice: false,
});
