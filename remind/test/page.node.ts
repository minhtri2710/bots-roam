// The reminder's check on the case's server, at a time of the test's.
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { caseServer } from "@earendil-works/pi-roam/v1/testing";
import { remindAll } from "../remind.ts";

export async function check(later: number): Promise<void> {
	const { host } = caseServer();
	await host.root((ctx) => remindAll(Date.now() + later, host, ctx), context);
}
