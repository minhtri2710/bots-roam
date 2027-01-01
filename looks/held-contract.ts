// An answer a person may still take back: the server keeps it for a moment and sends it by itself, whatever becomes of the page.
import { arr, bool, method, obj, opt, Server, type Static, str } from "@earendil-works/pi-roam/v1";
import { RequestIdSchema } from "../contract.ts";
import { botsPlugin } from "../plugin.ts";
import { PersonRequest } from "./contract.ts";

/** What the form of a question sends; that of a job's question is the same. */
export const Answer = PersonRequest.answer;
export type Answer = Static<typeof Answer>;

const Held = obj({
	request: RequestIdSchema,
	/** The choice that was pressed. */
	choice: opt(str()),
	/** It is being sent: too late to take it back. */
	sending: bool(),
});

/** The reader's own alone. */
export const HeldAnswers = botsPlugin.remote("held-answers", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	admission: obj({}),
	state: { held: arr(Held) },
	methods: {
		/** Sends it in 3 seconds. False: nothing is kept, and the page sends it itself. One that is kept already stays. */
		hold: method(obj({ request: RequestIdSchema, answer: Answer }), bool()),
		/** Whether it came in time. */
		takeBack: method(obj({ request: RequestIdSchema }), bool()),
		/** Sends it at once. */
		sendNow: method(obj({ request: RequestIdSchema })),
	},
});
