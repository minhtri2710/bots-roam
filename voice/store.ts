// Whether Hex was chosen to turn speech into text, for the whole Pi: kept for the plugin Voice, and for a Bots set back to a
// version with speech. Server code of this plugin only: it checks no caller.
import {
	bool,
	type FacetHost,
	method,
	obj,
	type PiRoamPrincipal,
	queries,
	query,
	str,
} from "@earendil-works/pi-roam/v1";
import { botsPlugin } from "../plugin.ts";

/** One row, none before the first choice. */
const Hearing = botsPlugin.table("voice-hearing", {
	version: 1,
	columns: { place: str(), hex: bool() },
	key: ["place"],
});
const PI = { place: "pi" } as const;

export const HearingStore = botsPlugin.local("voice-hearing-store", {
	version: 2,
	params: {},
	members: {
		chosen: queries(bool(), { now: obj({}) }),
		hex: method(obj({}), bool()),
		setHex: method(obj({ hex: bool() })),
	},
});

export function serveHearingStore(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(HearingStore, (_params, self) => {
		const hearing = self.table(Hearing);
		return {
			chosen: self.queries(
				hearing,
				{ map: ({ hex }) => hex, reads: ["hex"] },
				{ now: (_args: Record<never, never>) => query(Hearing) },
			),
			hex: (_args, ctx) => self.tx(async (tx) => (await tx.get(hearing, PI))?.hex ?? false, ctx),
			setHex: ({ hex }, ctx) =>
				self.tx(async (tx) => {
					tx.put(hearing, { ...PI, hex });
					return null;
				}, ctx),
		};
	});
}
