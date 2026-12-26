import { arr, int, method, obj, Server, Session, SessionId, str } from "@earendil-works/pi-roam/v1";
import { botsPlugin } from "../plugin.ts";

/** For a session's worker alone: a run of its main conversation was stopped, so its job, if it has one, is stopped too. */
export const JobRun = botsPlugin.remote("job-run", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	admission: obj({}),
	methods: { stopped: method() },
});

/** For the server alone, on the worker of a job's session. */
export const JobSession = botsPlugin.remote("job-session", {
	version: 1,
	params: { session: SessionId },
	hostAddress: ({ session }) => Session({ session }),
	admission: obj({}),
	methods: {
		/**
		 * Ends what the job stopped at `at` has at work in the session, subagents too, and what still starts because of it.
		 * `left`: the agents that still work after some seconds; none: the session is at rest, but for what others started.
		 */
		stop: method(obj({ at: int({ min: 1 }) }), obj({ left: arr(str()) })),
	},
});
