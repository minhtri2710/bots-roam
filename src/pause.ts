// A coordinator's own pause, without the one "Stop all work" sets: `paused` of its contract is true for either. Server code
// of this plugin only: it checks no caller.
import { bool, method, obj } from "@earendil-works/pi-roam/v1";
import { CoordinatorId } from "../contract.ts";
import { botsPlugin } from "../plugin.ts";

export const OwnPause = botsPlugin.local("own-pause", {
	version: 1,
	params: { coordinator: CoordinatorId },
	members: { paused: method(obj({}), bool()) },
});
