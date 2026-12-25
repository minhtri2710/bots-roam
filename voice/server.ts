// Speech on the server. Not here yet: it says it is off, and the other methods refuse.
import { type FacetHost, invalid, type PiRoamPrincipal } from "@earendil-works/pi-roam/v1";
import { peopleOnly } from "../src/people.ts";
import { Voice } from "./contract.ts";

const refuse = () => {
	throw invalid("args", "bots: voice isn't here yet");
};

export function serveVoice(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(
		Voice,
		() => ({
			check: async () => ({ listen: "off", speak: "off", detail: "" }) as const,
			transcribe: refuse,
			say: refuse,
			download: refuse,
		}),
		peopleOnly,
	);
}
