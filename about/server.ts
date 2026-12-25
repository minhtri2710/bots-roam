// The memory about a person on the server. Not here yet: it is empty, and the methods refuse.
import { constant, type FacetHost, invalid, type PiRoamPrincipal } from "@earendil-works/pi-roam/v1";
import { NO_MEMORY } from "../src/memory.ts";
import { peopleOnly } from "../src/people.ts";
import { AboutMe } from "./contract.ts";

const refuse = () => {
	throw invalid("args", "bots: the memory about a person isn't here yet");
};

export function serveAbout(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(
		AboutMe,
		() => ({
			memory: constant(NO_MEMORY.memory),
			changeMemory: refuse,
			memoryChanges: async () => [],
			undoMemory: refuse,
		}),
		peopleOnly,
	);
}

/** A coordinator's, for its agents. */
export const aboutMembers = () => ({ aboutPerson: async () => null, rememberPerson: refuse });
