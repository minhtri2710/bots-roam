// Looks on the server: the loop, and a coordinator's members for them. Not here yet: nothing runs, and the methods refuse.
import { constant, type FacetHost, invalid, type PiRoamPrincipal } from "@earendil-works/pi-roam/v1";
import type { CoordinatorId } from "../contract.ts";
import { NO_LOOKS } from "./contract.ts";

export function serveLooks(_host: FacetHost<PiRoamPrincipal>): void {}

const refuse = () => {
	throw invalid("args", "bots: looks aren't here yet");
};
/** A coordinator's; `reader` answers the calling session, or refuses one that didn't take it on. */
export const looksMembers = () => ({ looks: () => constant(NO_LOOKS), mute: refuse, askPerson: refuse });

/** Forgets what is stored of a deleted coordinator. Safe to repeat. */
export async function looksGone(_coordinator: CoordinatorId): Promise<void> {}
