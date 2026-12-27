// One reminder for a request that has waited for a person too long, on every page of Pi. Each person's own, off at first.
import { arr, evolve, int, method, obj, Server } from "@earendil-works/pi-roam/v1";
import { RequestIdSchema } from "../contract.ts";
import { botsPlugin } from "../plugin.ts";

/** A week. */
export const HOURS_MAX = 168;
/** How long a request waits before its reminder; 0 is off. */
export const Hours = int({ min: 0, max: HOURS_MAX });

const RemindMeV1 = botsPlugin.remote("remind-me", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	admission: obj({}),
	state: {
		hours: Hours,
		/** What the reader is reminded of now. What each asks they read in their own Inbox. */
		requests: arr(RequestIdSchema),
	},
	methods: {
		set: method(obj({ hours: Hours })),
		/** Seen: gone on all their pages, for good. */
		close: method(obj({ requests: arr(RequestIdSchema, { max: 500 }) })),
	},
});
export const RemindMe = evolve(RemindMeV1, (e) =>
	e.addMembers({
		state: {
			/** Those of `requests` whose words may be shown: of none where a session with a calendar's mark has to do with it. */
			named: arr(RequestIdSchema),
		},
	}),
);
