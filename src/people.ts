// Objects that answer people alone, never an agent or another plugin.
import { allow, constant, deny, type PiRoamPrincipal } from "@earendil-works/pi-roam/v1";
import { callerOfPrincipal } from "@earendil-works/pi-roam/v1/server";

export const peopleOnly = {
	admit: (_params: unknown, principal: PiRoamPrincipal) =>
		constant(callerOfPrincipal(principal)?.kind === "person" ? allow({}) : deny("bots: people only")),
};
