// What the server asks of a session's worker, which alone has the session's models and sees whether it is waiting.
import { bool, int, method, nul, obj, Session, SessionId, str, union } from "@earendil-works/pi-roam/v1";
import { ConversationKey, ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import { botsPlugin } from "../plugin.ts";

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
