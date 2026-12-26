// Waits stored on the case's server as a coordinator's agent makes them.
import { BACKGROUND_CONTEXT as context, type EpochMs, epochNow } from "@earendil-works/pi-roam/v1";
import { caseServer } from "@earendil-works/pi-roam/v1/testing";
import type { JobOf } from "../../test/world.node.ts";
import { WaitStore } from "../store.ts";

/** Not checked before its deadline; `broken`: why its last check failed. */
export async function newWait(
	{ coordinator, asker, project, projectName }: JobOf,
	title: string,
	{ ref, broken = "" }: { ref: string; broken?: string },
): Promise<string> {
	return caseServer().host.root(async (ctx) => {
		const store = await ctx.get(WaitStore, {});
		const at = epochNow();
		const until = (at + 3_600_000) as EpochMs;
		const url = `https://github.com/acme/shop/pull/${ref}`;
		const of = { coordinator, asker, project, projectName, what: "pull-request", ref, title, url } as const;
		const { id } = await store.add({ ...of, madeAt: at, until, due: until }, ctx);
		if (broken !== "") await store.checked({ id, due: until, fails: 1, broken }, ctx);
		return id;
	}, context);
}
export async function meet(id: string): Promise<void> {
	await caseServer().host.root(
		async (ctx) => (await ctx.get(WaitStore, {})).end({ id, state: "met", how: "merged" }, ctx),
		context,
	);
}
