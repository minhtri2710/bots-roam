// The face of each project's bot, all in one list: the rail's tree draws one per project and holds none of them by itself.
import { arr, bool, obj, Server, type Static, str, WorkspaceId } from "@earendil-works/pi-roam/v1";
import { BotId, Look } from "../contract.ts";
import { botsPlugin } from "../plugin.ts";

export const Face = obj({
	project: WorkspaceId,
	bot: BotId,
	name: str(),
	look: Look,
	/** Whether someone picked the look (`lookOf`). */
	edited: bool(),
	/** By itself, by the settings of its place or by "Stop all work". */
	paused: bool(),
});
export type Face = Static<typeof Face>;

/** Those of the bots the reader may open. */
export const Faces = botsPlugin.remote("faces", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	admission: obj({}),
	state: { faces: arr(Face) },
});
