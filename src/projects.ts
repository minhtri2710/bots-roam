// Every project gets its bot once: at the start for those there, else when it appears. One a person deleted stays away.
import {
	contribute,
	type FacetHost,
	PI_WORKSPACE,
	type PiRoamPrincipal,
	reportError,
	SelectionList,
	untilAborted,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { makeThing, ServerRuntime, Things } from "@earendil-works/pi-roam/v1/server";
import { BotKind, BotProjects } from "../contract.ts";
import { botOf } from "../jobs/follow.ts";
import { botsPlugin } from "../plugin.ts";
import { BotsStore } from "./store.ts";

const SCREEN = botsPlugin.id("make-bots");

export function serveProjectBots(host: FacetHost<PiRoamPrincipal>): void {
	contribute(host, SCREEN, (self) => {
		const store = self.get(BotsStore, {});
		const things = self.get(Things, {});
		const runtime = self.registry(ServerRuntime);
		self.onLive((live) =>
			runtime.value.host.root(async (ctx) => {
				const projects = await ctx.get(SelectionList, {
					screen: SCREEN,
					selection: BotProjects.name,
					workspace: PI_WORKSPACE,
				});
				const make = async () => {
					const { rows, moreAfter } = projects.list.value;
					const named = new Map(rows.map(({ row, name }) => [row as WorkspaceId, name]));
					for (const project of await store.without({ projects: [...named.keys()] }, ctx)) {
						const by = { kind: "plugin", plugin: botsPlugin.name } as const;
						const made = { workspace: project, name: named.get(project)!, input: {}, by, key: `bot:${project}` };
						try {
							await makeThing(things, BotKind, made, ctx);
						} catch (error) {
							ctx.abortSignal?.throwIfAborted();
							// Refused where somebody made one first; else it is tried again when the projects change.
							if ((await botOf(project, ctx)) === undefined) {
								reportError(`bots: making the bot of ${project}`, error, ctx);
								continue;
							}
						}
						await store.got({ project }, ctx);
					}
					if (moreAfter) await projects.more(ctx);
				};
				const watch = await projects.list.watch(ctx);
				try {
					watch.start(make);
					await make();
					await untilAborted(ctx);
				} finally {
					await watch.stop();
				}
			}, live),
		);
	});
}
