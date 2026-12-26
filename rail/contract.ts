// How a person arranged the bots in their rail: their own preference, on all their devices. It names bots by id and never says
// what one is called, so a bot its reader may no longer see leaves nothing here to show.
import { arr, bool, NAME_MAX, obj, type Static, str, union, WorkspaceId } from "@earendil-works/pi-roam/v1";
import { BotId, CoordinatorId } from "../contract.ts";
import { botsPlugin } from "../plugin.ts";

export const ArrangedBot = union([obj({ bot: BotId, project: WorkspaceId }), obj({ coordinator: CoordinatorId })]);
export type ArrangedBot = Static<typeof ArrangedBot>;
const Bots = arr(ArrangedBot, { max: 1_000 });
/** `rest`: the order of those moved by hand that are neither pinned nor in a section; the others follow by name. */
export const Arrangement = obj({
	pinned: Bots,
	sections: arr(
		obj({ id: str({ min: 1, max: 80 }), name: str({ min: 1, max: NAME_MAX }), folded: bool(), bots: Bots }),
		{
			max: 100,
		},
	),
	rest: Bots,
});
export type Arrangement = Static<typeof Arrangement>;
export type Section = Arrangement["sections"][number];

export const RailArrangement = botsPlugin.preference<Arrangement>("arrangement", {
	version: 1,
	schema: Arrangement,
	default: { pinned: [], sections: [], rest: [] },
});
