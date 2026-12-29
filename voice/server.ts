// What is left of speech on the server: the settings of it, kept for the plugin Voice to begin with.
import { type FacetHost, invalid, type PiRoamPrincipal } from "@earendil-works/pi-roam/v1";
import { peopleOnly } from "../src/people.ts";
import { serveVoiceSettings } from "./aside-server.ts";
import { Voice } from "./contract.ts";
import { messages } from "./messages.ts";
import { HearingStore, serveHearingStore } from "./store.ts";

const moved = async (): Promise<never> => {
	throw invalid("args", "bots: speech is in the plugin Voice", { message: messages.message("moved") });
};

export function serveVoice(host: FacetHost<PiRoamPrincipal>): void {
	serveHearingStore(host);
	serveVoiceSettings(host);
	host.serve(
		Voice,
		(_params, _principal, _admitted, self) => {
			const hearing = self.get(HearingStore, {});
			const chosen = self.liveQuery(hearing.chosen.now, {}, { first: 1 });
			return {
				hex: self.derive([chosen], ([{ rows }]) => rows[0] ?? false),
				check: moved,
				transcribe: moved,
				speak: moved,
				download: moved,
				setHearing: moved,
				hearing: async (_args, ctx) => ({ hex: await hearing.hex({}, ctx), here: "missing", mayChange: false }),
			};
		},
		peopleOnly,
	);
}
