// What people set for each repository, and the record of each try to merge. Apart from the bots and the jobs, which older
// versions read: one of those leaves these tables alone. Server code of this plugin only: it checks no caller.
import {
	bool,
	EpochMs,
	epochNow,
	eq,
	type FacetHost,
	invalid,
	json,
	method,
	nul,
	obj,
	opt,
	type PiRoamPrincipal,
	queries,
	query,
	type Static,
	str,
	union,
	uuidv7,
	WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { BotId } from "../contract.ts";
import { botsPlugin } from "../plugin.ts";
import { ASKED, isGoing, MergeRun, RepoName, Review, Rule, RunState, Suite, Why } from "./contract.ts";

const Step = obj({
	state: opt(RunState),
	why: opt(Why),
	detail: opt(str()),
	suite: opt(Suite),
	review: opt(Review),
	merged: opt(str()),
});
export type Step = Static<typeof Step>;
const Log = obj({ text: str(), cut: bool() });

export const MergeStore = botsPlugin.local("merge-store", {
	version: 1,
	params: {},
	members: {
		rules: queries(Rule, { of: obj({ bot: BotId }) }),
		/** The last one first. */
		runs: queries(MergeRun, {
			of: obj({ bot: BotId }),
			one: obj({ id: str() }),
			ofRepo: obj({ repo: str() }),
			going: obj({}),
		}),
		/** Stores a rule in place of the one of revision `rev`; refused when another person changed it since. */
		set: method(obj({ bot: BotId, project: WorkspaceId, rule: Rule })),
		remove: method(obj({ bot: BotId, repo: RepoName })),
		/** The new run; null: this commit, or one with the same files, was tried before, and no person asked for it again. */
		begin: method(obj({ ...ASKED, again: bool() }), union([MergeRun, nul()])),
		/** Changes a run that is still going on; null: it is over. */
		step: method(obj({ id: str(), to: Step }), union([MergeRun, nul()])),
		/** What became of a merge that was begun, also once the run is over. */
		settle: method(obj({ id: str(), to: Step })),
		keepLog: method(obj({ id: str(), log: Log })),
		log: method(obj({ id: str() }), union([Log, nul()])),
		gone: method(obj({ bot: BotId })),
	},
});

const Rules = botsPlugin.table("merge-rules", {
	version: 1,
	columns: { bot: BotId, repo: str(), project: WorkspaceId, row: json(Rule, { version: 1 }) },
	key: ["bot", "repo"],
});
const Runs = botsPlugin.table("merge-runs", {
	version: 1,
	columns: {
		id: str(),
		bot: BotId,
		repo: str(),
		going: bool(),
		at: EpochMs,
		row: json(MergeRun, { version: 1 }),
	},
	key: ["id"],
	indexes: { bot: ["bot", "at"], repo: ["repo", "at"], going: ["going"] },
});
const Logs = botsPlugin.table("merge-logs", {
	version: 1,
	columns: { id: str(), log: json(Log, { version: 1 }) },
	key: ["id"],
});

const keyOf = (repo: string) => repo.toLowerCase();
const ofRepo = ({ repo }: { repo: string }) =>
	query(Runs)
		.where((one) => eq(one.repo, keyOf(repo)))
		.orderBy((one) => one.at, "desc");
const ofBot = ({ bot }: { bot: BotId }) =>
	query(Runs)
		.where((one) => eq(one.bot, bot))
		.orderBy((one) => one.at, "desc");
const rulesOf = ({ bot }: { bot: BotId }) => query(Rules).where((one) => eq(one.bot, bot));

export function serveMergeStore(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(MergeStore, (_params, self) => {
		const rules = self.table(Rules);
		const runs = self.table(Runs);
		const logs = self.table(Logs);
		const change = (id: string, to: Step, always: boolean, ctx: Parameters<typeof self.tx>[1]) =>
			self.tx(async (tx) => {
				const now = (await tx.get(runs, { id }))?.row;
				if (now === undefined || now.state === "merged" || (!always && !isGoing(now))) return null;
				const next: MergeRun = { ...now, ...to };
				if (!isGoing(next)) next.endedAt = now.endedAt ?? epochNow();
				const { bot, repo, at } = next;
				tx.put(runs, { id, bot, repo: keyOf(repo), going: isGoing(next), at, row: next });
				return next;
			}, ctx);
		return {
			rules: self.queries(rules, { map: ({ row }) => row, reads: ["row"] }, { of: rulesOf }),
			runs: self.queries(
				runs,
				{ map: ({ row }) => row, reads: ["row"] },
				{
					of: ofBot,
					one: ({ id }: { id: string }) => query(Runs).where((one) => eq(one.id, id)),
					ofRepo,
					going: (_args: Record<never, never>) => query(Runs).where((one) => eq(one.going, true)),
				},
			),
			set: ({ bot, project, rule }, ctx) =>
				self.tx(async (tx) => {
					const key = { bot, repo: keyOf(rule.repo) };
					const rev = (await tx.get(rules, key))?.row.rev ?? 0;
					if (rev !== rule.rev - 1)
						throw invalid("args", "bots: somebody changed this meanwhile: look at it again");
					tx.put(rules, { ...key, project, row: rule });
					return null;
				}, ctx),
			remove: ({ bot, repo }, ctx) =>
				self.tx(async (tx) => {
					tx.delete(rules, { bot, repo: keyOf(repo) });
					return null;
				}, ctx),
			begin: ({ again, ...asked }, ctx) =>
				self.tx(async (tx) => {
					for await (const { row } of tx.rows(runs, ofRepo({ repo: asked.repo })))
						if ((row.sha === asked.sha || row.tree === asked.tree) && (isGoing(row) || !again)) return null;
					const row: MergeRun = {
						...asked,
						...{
							id: uuidv7(),
							at: epochNow(),
							endedAt: null,
							state: "reviewing",
							why: "",
							detail: "",
							merged: "",
						},
						suite: { state: "waiting", exitCode: null, tests: null, startedAt: null, endedAt: null },
						review: { state: "none", text: "", endedAt: null },
					};
					tx.put(runs, { id: row.id, bot: row.bot, repo: keyOf(row.repo), going: true, at: row.at, row });
					return row;
				}, ctx),
			step: ({ id, to }, ctx) => change(id, to, false, ctx),
			settle: async ({ id, to }, ctx) => {
				await change(id, to, true, ctx);
				return null;
			},
			keepLog: ({ id, log }, ctx) =>
				self.tx(async (tx) => {
					tx.put(logs, { id, log });
					return null;
				}, ctx),
			log: ({ id }, ctx) => self.tx(async (tx) => (await tx.get(logs, { id }))?.log ?? null, ctx),
			gone: ({ bot }, ctx) =>
				self.tx(async (tx) => {
					const repos: string[] = [];
					for await (const { repo } of tx.rows(rules, rulesOf({ bot }))) repos.push(repo);
					for (const repo of repos) tx.delete(rules, { bot, repo });
					const ids: string[] = [];
					for await (const { id } of tx.rows(runs, ofBot({ bot }))) ids.push(id);
					for (const id of ids) {
						tx.delete(runs, { id });
						tx.delete(logs, { id });
					}
					return null;
				}, ctx),
		};
	});
}
