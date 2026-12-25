// The memory about each person, by person. Version 1 ships with 0.3.0.
import { arr, json, obj, PersonId } from "@earendil-works/pi-roam/v1";
import { Memory, MemoryChange } from "../contract.ts";
import { botsPlugin } from "../plugin.ts";

export const Abouts = botsPlugin.table("about", {
	version: 1,
	columns: {
		person: PersonId,
		kept: json(obj({ memory: Memory, changes: arr(MemoryChange) }), { version: 1 }),
	},
	key: ["person"],
});
