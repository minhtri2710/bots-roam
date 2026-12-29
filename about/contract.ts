// The memory about one person, over all projects, for that person's own page.
import { arr, evolve, method, obj, Server, str } from "@earendil-works/pi-roam/v1";
import { KeptText, MEMORY_V1, Memory, MemoryAnswer, MemoryChange, MemoryEdit } from "../contract.ts";
import { botsPlugin } from "../plugin.ts";

const AboutMeV1 = botsPlugin.remote("about-me", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	admission: obj({}),
	state: { memory: MEMORY_V1.Memory },
	methods: {
		changeMemory: method(MEMORY_V1.MemoryEdit, MEMORY_V1.MemoryAnswer),
		/** The changes kept, the newest first. */
		memoryChanges: method(obj({}), arr(MEMORY_V1.MemoryChange)),
		undoMemory: method(obj({ change: str({ min: 1, max: 80 }) }), MEMORY_V1.MemoryAnswer),
	},
});
const AboutMeV2 = evolve(AboutMeV1, (e) =>
	e.addMembers({
		methods: {
			/** As a bot's: takes a text no longer in the memory out of every change kept, for good. */
			forgetText: method(KeptText),
		},
	}),
);
/** What coordinators know of the reader. Nobody else reads it here, owners included. */
export const AboutMe = evolve(AboutMeV2, (e) =>
	e
		.state("memory", Memory)
		.method("changeMemory", MemoryEdit, MemoryAnswer)
		.result("memoryChanges", arr(MemoryChange))
		.result("undoMemory", MemoryAnswer),
);
