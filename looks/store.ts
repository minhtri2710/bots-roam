// What each coordinator last saw of each project, its wakes, and the matters it asked about. Version 1 ships with 0.3.0:
// until then these tables may still change in place.
import { arr, bool, EpochMs, int, json, nul, obj, str, union, WorkspaceId } from "@earendil-works/pi-roam/v1";
import { CoordinatorId, RequestIdSchema } from "../contract.ts";
import { botsPlugin } from "../plugin.ts";

/** One thing seen, such as a branch, a pull request or a run. `rev` rises with each change of its fingerprint. */
export const LookItem = obj({ item: str(), print: str(), rev: int({ min: 0 }) });
export const LookRow = obj({
	/** Null before the first look, which only learns what is there. */
	last: union([EpochMs, nul()]),
	broken: str(),
	fails: int({ min: 0 }),
	items: arr(LookItem),
});

export const LookRows = botsPlugin.table("looks", {
	version: 1,
	columns: {
		coordinator: CoordinatorId,
		project: WorkspaceId,
		due: EpochMs,
		muted: bool(),
		row: json(LookRow, { version: 1 }),
	},
	key: ["coordinator", "project"],
});
export const Wakes = botsPlugin.table("wakes", {
	version: 1,
	columns: { coordinator: CoordinatorId, rev: int(), at: EpochMs },
	key: ["coordinator", "rev"],
});
export const Matters = botsPlugin.table("matters", {
	version: 1,
	columns: {
		coordinator: CoordinatorId,
		matter: str(),
		print: str(),
		open: bool(),
		request: json(union([RequestIdSchema, nul()]), { version: 1 }),
	},
	key: ["coordinator", "matter"],
});
