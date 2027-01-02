// Merging without CI on the server: what people set and see, what a job's agent may ask, and the loop's start.
import {
	allow,
	type Caller,
	type Context,
	type Ctx,
	constant,
	contribute,
	deny,
	epochNow,
	type FacetHost,
	invalid,
	type PersonId,
	type PiRoamPrincipal,
	reportError,
	sleep,
	type Watchable,
} from "@earendil-works/pi-roam/v1";
import { callerOfPrincipal, ServerRuntime } from "@earendil-works/pi-roam/v1/server";
import { MachineConnections } from "@earendil-works/pi-roam/v1/server/environments";
import type { BotId } from "../contract.ts";
import { homeOf, mayEdit } from "../jobs/follow.ts";
import { botsPlugin } from "../plugin.ts";
import { peopleOnly } from "../src/people.ts";
import { attachHeld, givenAt, type Server as Holding } from "../src/roles.ts";
import { UNNAMED } from "../src/stored.ts";
import { JobMerge, type MergeRun, Merging, type MergingSeen, type Rule } from "./contract.ts";
import { messages } from "./messages.ts";
import { REPO } from "./rules.ts";
import { again, ask, endRuns, recover, type Server } from "./run.ts";
import { MergeStore, serveMergeStore } from "./store.ts";

type Call = Ctx<PiRoamPrincipal>;
type Runtime = Watchable<{ readonly host: Server["host"] & Holding }>;
const SHOWN = 30;
const AGAIN_MS = 10_000;

/** Set once what the last server left open is settled: nothing begins before. */
let begun = Promise.withResolvers<{ server: Server; live: Context }>();

const not = (words: string, key: Parameters<typeof messages.message>[0]) =>
	invalid("args", `bots: ${words}`, { message: messages.message(key) });
/** For who only reads the bot: how it stands, and no word of the code, an agent or a command. */
const forReader = (run: MergeRun): MergeRun => ({
	...{ ...run, command: "", detail: "" },
	review: { ...run.review, text: "" },
});

export function serveMerging(host: FacetHost<PiRoamPrincipal>): void {
	serveMergeStore(host);
	host.serve(
		Merging,
		({ bot, project }, principal, _admitted, self) => {
			const caller = callerOfPrincipal(principal) as Extract<Caller, { kind: "person" }>;
			const store = self.get(MergeStore, {});
			const runtime = self.registry(ServerRuntime) as unknown as Runtime;
			const rules = self.liveQuery(store.rules.of, { bot }, { first: 200 });
			const runs = self.liveQuery(store.runs.of, { bot }, { first: SHOWN });
			const stored = self.derive([rules, runs], ([its, all]): [Rule[], MergeRun[]] => [
				[...its.rows] as Rule[],
				[...all.rows] as MergeRun[],
			]);
			/** Refuses who may not edit the bot, and a bot that isn't of that project. */
			const edited = async (root: Call): Promise<void> => {
				if ((await homeOf(bot, root)) !== project || !(await mayEdit(caller.person, bot, project, root)))
					throw not("you need to be Editor of the bot", "notYours");
			};
			const asServer = <A>(act: (root: Call) => Promise<A>, ctx: Call) => runtime.value.host.root(act, ctx);
			const runOf = async (id: string, root: Call) => {
				const run = (await (await root.get(MergeStore, {})).runs.one.page({ id }, 1, root)).items[0] as MergeRun;
				if (run?.bot !== bot) throw not("there is no such run here", "noRun");
				return run;
			};
			return {
				seen: self.follow(
					attachHeld<[Rule[], MergeRun[]], MergingSeen | null>(
						() => runtime.value.host,
						stored,
						async ([its, all], held, server, live) => {
							const ticks = (await givenAt(held, server, project, caller, live))?.[bot]?.ticks;
							if (ticks === undefined || !ticks.includes("read")) return null;
							const mayEdit = ticks.includes("edit");
							// Which session asked is for nobody here: it may be a Private one.
							const runs = all.map((run) => ({
								...(mayEdit ? run : forReader(run)),
								session: UNNAMED,
								folder: "",
							}));
							return { mayEdit, rules: mayEdit ? its : its.map((rule) => ({ ...rule, command: "" })), runs };
						},
					),
				),
				set: async ({ repo, on, command, rev }, ctx) => {
					await asServer(async (root) => {
						await edited(root);
						if (!REPO.test(repo)) throw not("name the repository as owner/name", "badRepo");
						if (on && command.trim() === "") throw not("give the command that runs the whole suite", "noCommand");
						const { name } = principal as Extract<PiRoamPrincipal, { kind: "person" }>;
						const by = { by: caller.person as PersonId, name, at: epochNow() };
						const rule = { repo, on, command: command.trim(), rev: rev + 1, ...by };
						await (await root.get(MergeStore, {})).set({ bot, project, rule }, root);
					}, ctx);
					// What began under the rule before has no evidence under this one.
					endRuns(bot, repo);
					return null;
				},
				remove: async ({ repo }, ctx) => {
					await asServer(async (root) => {
						await edited(root);
						await (await root.get(MergeStore, {})).remove({ bot, repo }, root);
					}, ctx);
					endRuns(bot, repo);
					return null;
				},
				again: async ({ run: id }, ctx) => {
					const run = await asServer(async (root) => {
						await edited(root);
						return runOf(id, root);
					}, ctx);
					const { server, live } = await begun.promise;
					const now = await again(run, server, live);
					if (now.state === "refused" || now.state === "unclear") throw invalid("args", `bots: ${now.say}`);
					return null;
				},
				log: ({ run: id }, ctx) =>
					asServer(async (root) => {
						await edited(root);
						const { id: own } = await runOf(id, root);
						return (await (await root.get(MergeStore, {})).log({ id: own }, root)) ?? { text: "", cut: false };
					}, ctx),
			};
		},
		peopleOnly,
	);
	host.serve(
		JobMerge,
		(_params, principal) => ({
			ask: async ({ repo, pull }, _ctx) => {
				if (principal.kind !== "worker") throw invalid("args", "bots: a job's session asks this");
				if (!REPO.test(repo)) throw invalid("args", "bots: name the repository as owner/name");
				const { server, live } = await begun.promise;
				return ask(principal.session, repo, pull, server, live);
			},
		}),
		{
			admit: (_params, principal) =>
				constant(principal.kind === "worker" ? allow({}) : deny("bots: a job's session asks this")),
		},
	);
	contribute(host, botsPlugin.id("merge-runs"), (part) => {
		const runtime = part.registry(ServerRuntime) as unknown as Runtime;
		const keep = part.registry(MachineConnections);
		part.onLive(async (live) => {
			begun = Promise.withResolvers();
			const server: Server = {
				get host() {
					return runtime.value.host;
				},
				get keep() {
					return keep.value;
				},
			};
			for (;;)
				try {
					await recover(server, live);
					begun.resolve({ server, live });
					return;
				} catch (error) {
					if (live.abortSignal?.aborted === true) return;
					reportError("bots: looking after merges left open", error, live);
					await sleep(AGAIN_MS, live).catch(() => {});
				}
		});
	});
}

/** The bot is gone, and with it what was set for it. */
export async function mergingGone(bot: BotId, ctx: Call): Promise<void> {
	endRuns(bot);
	await (await ctx.get(MergeStore, {})).gone({ bot }, ctx);
}
