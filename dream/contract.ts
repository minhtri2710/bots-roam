// What the server asks of a session's worker, which alone has the session's models and sees whether it is waiting; and what
// a bot's page is told of what its dreams left unread.
import {
	arr,
	bool,
	EpochMs,
	int,
	method,
	nul,
	obj,
	Server,
	Session,
	SessionId,
	type Static,
	str,
	ThingId,
	union,
	WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { ConversationKey, ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import { botsPlugin } from "../plugin.ts";

/** How many tokens of news are worth a run of the schedule, and how long less than that waits. */
export const NEWS_TOKENS = 2_000;
export const NEWS_WAIT_HOURS = 72;
/** How many whole runs' worth of a session's news is kept for later ones. What is older is left out for good. */
export const RUNS_KEPT = 3;

/** What a run left unread, or sessions archived unread: of these `id` is no run's. */
export const DreamNote = obj({
	id: str(),
	at: EpochMs,
	/** Sessions it reads on in the next run. */
	later: int({ min: 0 }),
	/** Sessions whose oldest news it left out for good. */
	cut: int({ min: 0 }),
	/** Sessions left unread where the model may not be used. */
	shut: int({ min: 0 }),
	/** Sessions Bots archived before all was read. */
	unread: int({ min: 0 }),
});
export type DreamNote = Static<typeof DreamNote>;

/** Of a bot or a coordinator, for people who see it at `workspace`; the newest first. */
export const DreamNotes = botsPlugin.remote("dream-notes", {
	version: 1,
	params: { workspace: WorkspaceId, thing: ThingId },
	hostAddress: () => Server(),
	admission: obj({}),
	state: { notes: arr(DreamNote) },
});

export const DreamWork = botsPlugin.remote("dream-work", {
	version: 1,
	params: { session: SessionId },
	hostAddress: ({ session }) => Session({ session }),
	admission: obj({}),
	methods: {
		/** One model call without tools; its tokens count as `conversation`'s. `model`: the one the session is set to; null: the conversation's own. */
		ask: method(
			obj({
				conversation: ConversationKey,
				model: union([ModelChoice, nul()]),
				system: str(),
				prompt: str(),
			}),
			/** `error`: empty when the model answered. */
			obj({ text: str(), error: str(), tokens: int({ min: 0 }) }),
		),
		/** Whether nothing is under way, planned or asked of a person in the session. */
		idle: method(obj({}), bool()),
	},
});
