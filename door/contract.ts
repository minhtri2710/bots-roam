// What the door shows of all projects, besides what needs the reader (`JobsForMe`).
import { arr, obj, Server } from "@earendil-works/pi-roam/v1";
import { Job } from "../contract.ts";
import { botsPlugin } from "../plugin.ts";

/** The jobs the reader may see: those at work, and those closed in the last 24 hours, the last changed first. */
export const Today = botsPlugin.remote("today", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	admission: obj({}),
	state: { running: arr(Job), done: arr(Job) },
});
