// The memory about one person, over all projects, for that person's own page.
import { arr, method, obj, Server, str } from "@earendil-works/pi-roam/v1";
import { Memory, MemoryAnswer, MemoryChange, MemoryEdit } from "../contract.ts";
import { botsPlugin } from "../plugin.ts";

/** What coordinators know of the reader. Nobody else reads it here, owners included. */
export const AboutMe = botsPlugin.remote("about-me", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	admission: obj({}),
	state: { memory: Memory },
	methods: {
		changeMemory: method(MemoryEdit, MemoryAnswer),
		/** The changes kept, the newest first. */
		memoryChanges: method(obj({}), arr(MemoryChange)),
		undoMemory: method(obj({ change: str({ min: 1, max: 80 }) }), MemoryAnswer),
	},
});
