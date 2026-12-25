// The door's jobs on the server. Not here yet: both lists are empty.
import { constant, type FacetHost, type PiRoamPrincipal } from "@earendil-works/pi-roam/v1";
import { peopleOnly } from "../src/people.ts";
import { Today } from "./contract.ts";

export function serveDoor(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(Today, () => ({ running: constant([]), done: constant([]) }), peopleOnly);
}
