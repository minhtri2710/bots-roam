// What the door shows of looks, stored on the case's server as they do it.
import {
	BACKGROUND_CONTEXT as context,
	type EpochMs,
	epochNow,
	type SessionId,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { caseServer } from "@earendil-works/pi-roam/v1/testing";
import type { CoordinatorId } from "../../contract.ts";
import { LookStore } from "../../looks/store.ts";

/** Two wakes by changes in `project`, and then a look that failed; `muted` was never looked at. */
export async function looked(
	coordinator: CoordinatorId,
	project: { project: WorkspaceId; name: string },
	muted: { project: WorkspaceId; name: string },
	broken: string,
): Promise<void> {
	await caseServer().host.root(async (ctx) => {
		const store = await ctx.get(LookStore, {});
		const at = epochNow();
		const saw = (print: string, why = "") => {
			const seen = [{ item: "main", print, url: "", says: { worth: true, text: print } }];
			const parts = [{ part: "git", seen }];
			return store.saw({ coordinator, ...project, at, seen: parts, broken: why, everyMs: 60_000 }, ctx);
		};
		await saw("first");
		for (const print of ["second", "third"]) {
			await saw(print);
			const session = "s1" as SessionId;
			const wake = { coordinator, at: at as EpochMs, session, projects: [project.project], all: false };
			const { rev } = (await store.wake(wake, ctx))!;
			await store.told({ coordinator, rev }, ctx);
		}
		await saw("third", broken);
		await store.mute({ coordinator, ...muted, muted: true }, ctx);
	}, context);
}
