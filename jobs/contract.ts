import { method, obj, Server } from "@earendil-works/pi-roam/v1";
import { botsPlugin } from "../plugin.ts";

/** For a session's worker alone: a run of its main conversation was stopped, so its job, if it has one, is stopped too. */
export const JobRun = botsPlugin.remote("job-run", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	admission: obj({}),
	methods: { stopped: method() },
});
