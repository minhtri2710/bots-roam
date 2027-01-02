// One try to merge, from the question of a job's agent to the merge. It is merged on what this very run saw in its own
// memory: what is stored is for people to read, and a server that stops leaves nothing that could be merged on.
import {
	type Context,
	type Ctx,
	type EpochMs,
	epochNow,
	type Host,
	type PiRoamPrincipal,
	reportError,
	type SessionId,
	sleep,
	type ThingId,
	until,
	uuidv7,
	type WorkspaceId,
	withCancel,
} from "@earendil-works/pi-roam/v1";
import { ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { type ExecutionEnv, OneThing, Things } from "@earendil-works/pi-roam/v1/server";
import { type MachineKeep, reachMachine } from "@earendil-works/pi-roam/v1/server/environments";
import { isPaused } from "../dream/dream.ts";
import { locationOf, rowNow } from "../dream/places.ts";
import { type JobRow, JobStore } from "../jobs/store.ts";
import { masked } from "../src/secrets.ts";
import { isGoing, type Landing, type MergeRun, MergeWork, type Rule, type Suite, type Why } from "./contract.ts";
import { type At, Clone, fit, mainNow, merge, mergedAs, Not, ownBranch, type Pulled, pulled } from "./repo.ts";
import { review, type Verdict } from "./review.ts";
import { countTests, sameRepo } from "./rules.ts";
import { MergeStore, type Step } from "./store.ts";

type Call = Ctx<PiRoamPrincipal>;
export type Server = { readonly host: Pick<Host<PiRoamPrincipal>, "root">; readonly keep: MachineKeep };

const SUITE_S = 3 * 3_600;
const LANE_MS = 12 * 3_600_000;
/** How often it is looked whether the run is still wanted. */
const LOOK_MS = 2_000;
const SETTLE_TRIES = 6;
const SETTLE_MS = 3_000;
const LOG_MAX = 32 * 1_024 * 1_024;
const LOG_HEAD = 20_000;
const LOG_TAIL = 80_000;
const DETAIL_MAX = 1_500;
const AT_WORK: readonly JobRow["state"][] = ["running", "waiting", "reported"];

const words = (error: unknown) => (error as Error).message.slice(0, DETAIL_MAX);
const SAYS: Record<Why, string> = {
	"": "",
	off: "No person switched this on for the repository.",
	paused: "The bot is paused, or all work is stopped.",
	job: "Only the session of a job at work can ask for this.",
	branch: "The pull request isn't of the branch this job made in its own worktree.",
	pull: "The pull request can't be merged this way.",
	ci: "The repository has checks, so its own rule holds: merge only with leave, and only once they are green for this commit. This way is for repositories without any.",
	deploys: "A merge here may by itself deploy or publish, so a person merges.",
	guarded: "The change touches what people decide on, so a person merges.",
	behind: "The branch doesn't hold the main branch as it is now. Bring it in, push, and ask again.",
	moved: "The pull request or the main branch changed meanwhile, so the evidence counts no more.",
	other: "Another job asked for this pull request.",
	tried: "These very files were tried before. Another try is a person's decision, on the bot's page.",
	suite: "The suite didn't pass on this commit.",
	review: "The reviewer didn't clear this commit.",
	github: "GitHub can't be read, or refused.",
	restarted: "Pi restarted during this, so its evidence is gone. Another try is a person's decision.",
	unknown: "Nobody can say whether it was merged. It isn't tried again: a person looks at the pull request.",
	stopped: "It was ended before it was over.",
	different:
		"It was merged, but the merge isn't what was tested: the main branch changed at that moment. Tell a person at once.",
};
const landing = (state: Landing["state"], why: Why, detail = "", sha = ""): Landing => ({
	...{ state, sha },
	say: [SAYS[why], detail].filter(Boolean).join(" "),
});
export const landingOf = ({ state, why, detail, sha, suite, review: read, merged }: MergeRun): Landing => {
	if (state === "merged")
		return landing(state, why, `Merged as ${merged}. To undo it: git revert -m 1 ${merged}`, sha);
	if (state === "testing")
		return landing(state, "", suite.state === "waiting" ? "It waits for its turn." : "The suite runs.", sha);
	if (state !== "refused" && state !== "unclear") return landing(state, "", "", sha);
	return landing(state, why, why === "review" ? read.text : detail, sha);
};

const storeOf = (ctx: Call) => ctx.get(MergeStore, {});
const runsOf = async (repo: string, ctx: Call): Promise<MergeRun[]> =>
	(await (await storeOf(ctx)).runs.ofRepo.page({ repo }, 200, ctx)).items as MergeRun[];
const ruleOf = async (bot: MergeRun["bot"], repo: string, ctx: Call): Promise<Rule | undefined> =>
	((await (await storeOf(ctx)).rules.of.page({ bot }, 200, ctx)).items as Rule[]).find((one) =>
		sameRepo(one.repo, repo),
	);
const jobOf = async (session: SessionId, ctx: Call): Promise<JobRow | undefined> =>
	(await (await ctx.get(JobStore, {})).jobs.ofSession.page({ session }, 1, ctx)).items[0];

/** Pi's own machine, whatever machine the agent works on. */
async function device(keep: MachineKeep, ctx: Call): Promise<{ env: ExecutionEnv; machine: ThingId }> {
	const { thing } = await ctx.get(OneThing, { kind: ThisDevice.name });
	const machine = (await until(thing, (id) => id !== "", ctx)) as ThingId;
	const things = await ctx.get(Things, {});
	const at = await reachMachine(things, keep, await things.pi({}, ctx), machine, ctx);
	if (at === undefined) throw new Error("Pi's own machine can't be reached");
	return { env: at.env, machine };
}

/** Throws unless people still want this: the switch is as it was, and the job and its bot are at work. */
async function wanted(
	{ bot, project, session, job }: Pick<MergeRun, "bot" | "project" | "session" | "job">,
	rule: Rule,
	ctx: Call,
) {
	const now = await ruleOf(bot, rule.repo, ctx);
	if (now?.on !== true || now.rev !== rule.rev) throw new Not("off", "It was switched off or changed.");
	const its = await jobOf(session, ctx);
	if (its?.id !== job || !AT_WORK.includes(its.state)) throw new Not("job", "The job is over.");
	if (await isPaused({ thing: bot as never, coordinator: false, workspace: project, name: "" }, ctx))
		throw new Not("paused", "");
	if ((await rowNow(session, ctx)) === undefined) throw new Not("job", "Its session is archived.");
}

/** Throws unless the pull request is of the branch that `job` made, in a worktree of its own, after it was asked for. */
async function owned(job: JobRow, { branch, repo, createdAt }: Pulled, pull: number, keep: MachineKeep, ctx: Call) {
	const session = job.session!;
	const at = await locationOf(session, ctx);
	const workspace = session as unknown as WorkspaceId;
	const on = at && (await reachMachine(await ctx.get(Things, {}), keep, workspace, at.machine, ctx));
	if (at === null || !on) throw new Not("branch", "The job's folder can't be read.");
	const own = await ownBranch(on.env, at.folder, job.askedAt, ctx);
	if (own.branch !== branch || own.repo === undefined || !sameRepo(own.repo, repo))
		throw new Not("branch", `Its branch is ${branch} of ${repo}, and the job's worktree is on another.`);
	// GitHub tells whole seconds.
	if (createdAt + 1_000 < job.askedAt) throw new Not("branch", "The pull request is older than the job.");
	if ((await runsOf(repo, ctx)).some((run) => run.pull === pull && run.job !== job.id)) throw new Not("other", "");
}

/** The runs at work in this process, each with what ends it. */
const going = new Map<string, { bot: string; repo: string; end: (why: Not) => void }>();
/** Ends at once what runs for a repository, but not a merge that was sent. */
export function endRuns(bot: string, repo?: string): void {
	for (const run of going.values())
		if (run.bot === bot && (repo === undefined || sameRepo(run.repo, repo)))
			run.end(new Not("off", "It was switched off or changed."));
}

const asking = new Map<string, Promise<Landing>>();
/** What `session`'s agent asks for. Answers at once how it stands; asked twice, it is begun once. */
export async function ask(
	session: SessionId,
	repo: string,
	pull: number,
	server: Server,
	live: Context,
): Promise<Landing> {
	return tried(session, repo, pull, server, live, false);
}

async function tried(
	session: SessionId,
	repo: string,
	pull: number,
	server: Server,
	live: Context,
	again: boolean,
): Promise<Landing> {
	const key = `${repo.toLowerCase()}#${pull}#${session}`;
	const already = asking.get(key);
	if (already !== undefined) return already;
	const now = server.host
		.root((ctx) => begin(session, repo, pull, server, live, again, ctx), live)
		.catch((error: unknown) => {
			live.abortSignal?.throwIfAborted();
			return error instanceof Not
				? landing("refused", error.why, masked(words(error)))
				: landing("unclear", "", `Bots couldn't look at it: ${masked(words(error))}`);
		})
		.finally(() => asking.delete(key));
	asking.set(key, now);
	return now;
}

async function begin(
	session: SessionId,
	asked: string,
	pull: number,
	server: Server,
	live: Context,
	again: boolean,
	ctx: Call,
): Promise<Landing> {
	const job = await jobOf(session, ctx);
	if (job === undefined || !AT_WORK.includes(job.state)) throw new Not("job", "");
	const rule = await ruleOf(job.bot, asked, ctx);
	if (rule?.on !== true || rule.command.trim() === "") throw new Not("off", "");
	await wanted({ bot: job.bot, project: job.project, session, job: job.id }, rule, ctx);
	const mine = (await runsOf(asked, ctx)).filter((run) => run.pull === pull && run.job === job.id);
	const open = mine.find((run) => isGoing(run) || run.state === "merged");
	if (open !== undefined) return landingOf(open);
	const { env, machine } = await device(server.keep, ctx);
	const made = await env.createTempDir("bots-merge-", ctx);
	if (!made.ok) throw made.error;
	const at: At = { env, folder: made.value };
	let isHandedOn = false;
	const clear = async () => void (await env.remove(at.folder, { recursive: true, force: true }, live));
	try {
		// A merge whose end nobody knew is looked at before anything is begun.
		for (const run of mine.filter(({ why }) => why === "unknown")) {
			const end = await endOf(at, run, ctx);
			if (end === null) continue;
			await (await storeOf(ctx)).settle({ id: run.id, to: end }, ctx);
			return landingOf({ ...run, ...end });
		}
		const now = await pulled(at, asked, pull, ctx);
		const before = mine.find(({ sha }) => sha === now.sha);
		if (before !== undefined && !again) return landingOf(before);
		await owned(job, now, pull, server.keep, ctx);
		const clone = new Clone(at);
		await clone.fetch(now, pull, ctx);
		const tree = await fit(clone, now, ctx);
		const run = await (await storeOf(ctx)).begin(
			{
				...{ bot: job.bot, project: job.project, job: job.id, session, repo: now.repo, pull },
				...{ branch: now.branch, sha: now.sha, tree, main: now.main, base: now.base, command: rule.command, again },
			},
			ctx,
		);
		if (run === null) throw new Not("tried", "");
		isHandedOn = true;
		const failed = mine.filter(({ suite }) => suite.state === "failed" || suite.state === "timeout").length;
		void follow({ run, rule, job, now, clone, at, machine, failed }, server, live)
			.catch((error: unknown) => {
				// What it was at is in the store: the next start of the server says of it that it is unclear.
				if (live.abortSignal?.aborted !== true) reportError("bots: merging without CI", error, live);
			})
			.finally(() => clear().catch(() => {}));
		return landingOf(run);
	} finally {
		if (!isHandedOn) await clear().catch(() => {});
	}
}

type Case = {
	readonly run: MergeRun;
	readonly rule: Rule;
	readonly job: JobRow;
	readonly now: Pulled;
	readonly clone: Clone;
	readonly at: At;
	readonly machine: ThingId;
	readonly failed: number;
};

async function follow(one: Case, server: Server, live: Context): Promise<void> {
	const { run, rule } = one;
	const { context, cancel } = withCancel(live);
	let ended: Not | undefined;
	const end = (why: Not) => {
		ended ??= why;
		cancel();
	};
	going.set(run.id, { bot: run.bot, repo: run.repo, end });
	const step = (to: Step) => server.host.root(async (ctx) => (await storeOf(ctx)).step({ id: run.id, to }, ctx), live);
	const watch = async () => {
		for (;;) {
			await sleep(LOOK_MS, context);
			await server.host.root((ctx) => wanted(run, rule, ctx), context);
		}
	};
	void watch().catch((error: unknown) => {
		if (context.abortSignal?.aborted !== true) end(error instanceof Not ? error : new Not("stopped", words(error)));
	});
	try {
		await server.host.root((ctx) => decide(one, step, server, live, () => going.delete(run.id), ctx), context);
	} catch (error) {
		live.abortSignal?.throwIfAborted();
		const why = ended ?? error;
		const detail = masked(words(why));
		// A merge that was sent is settled, whatever was thrown since.
		const now = await server.host.root(
			async (ctx) => (await runsOf(run.repo, ctx)).find(({ id }) => id === run.id),
			live,
		);
		if (now?.state === "merging") return settle(one.at, now, detail, server, live);
		const { suite, review: read } = now ?? run;
		await step({
			...(why instanceof Not ? { state: "refused", why: why.why } : { state: "unclear", why: "stopped" }),
			detail,
			...((suite.state === "waiting" || suite.state === "running") && {
				suite: { ...suite, state: "cancelled", endedAt: epochNow() },
			}),
			...(read.state === "running" && { review: { ...read, state: "unclear", endedAt: epochNow() } }),
		});
	} finally {
		going.delete(run.id);
		cancel();
	}
}

/** One merge at a time in a repository: the second sees the main branch the first one left. */
const locks = new Map<string, Promise<unknown>>();
async function alone<A>(repo: string, act: () => Promise<A>): Promise<A> {
	const key = repo.toLowerCase();
	const before = locks.get(key) ?? Promise.resolve();
	const mine = before.then(act, act);
	const quiet = mine.catch(() => {});
	locks.set(key, quiet);
	try {
		return await mine;
	} finally {
		if (locks.get(key) === quiet) locks.delete(key);
	}
}

/** Runs the suite, has the change read, and merges: each only after the one before passed, in this very call. */
async function decide(
	one: Case,
	step: (to: Step) => Promise<MergeRun | null>,
	server: Server,
	live: Context,
	isSent: () => void,
	ctx: Call,
): Promise<void> {
	const { run, rule, job, now, at, failed } = one;
	const work = await ctx.get(MergeWork, { session: run.session });
	const suite = await runSuite(one, work, step, ctx);
	if (suite.state !== "passed") throw new Not("suite", suite.why);
	if ((await step({ state: "reviewing", review: { state: "running", text: "", endedAt: null } })) === null) return;
	const verdict = await read(one, work, failed, ctx);
	const seen = { ...verdict, text: masked(verdict.text), endedAt: epochNow() };
	if ((await step({ review: seen })) === null) return;
	if (verdict.state !== "passed") {
		await step({ state: verdict.state === "blocked" ? "refused" : "unclear", why: "review" });
		return;
	}
	await alone(run.repo, async () => {
		const last = await pulled(at, run.repo, run.pull, ctx);
		if (last.sha !== now.sha || last.branch !== now.branch)
			throw new Not("moved", "The pull request has another commit.");
		if (last.base !== now.base || last.main !== now.main)
			throw new Not("moved", "The main branch has another commit.");
		await owned(job, last, run.pull, server.keep, ctx);
		if ((await mainNow(at, run.repo, now.main, ctx)) !== now.base)
			throw new Not("moved", "The main branch has another commit.");
		await wanted(run, rule, ctx);
		// Stored first: a server that stops from here on looks what became of it, and sends nothing again.
		if ((await step({ state: "merging" })) === null) return;
		// From here on nothing ends it: it may be under way at GitHub.
		ctx.abortSignal?.throwIfAborted();
		isSent();
		const said = await merge(at, run.repo, run.pull, run.sha, live).catch((error: unknown) => {
			live.abortSignal?.throwIfAborted();
			return words(error);
		});
		await settle(at, run, said, server, live);
	});
}

/** How a merge that was sent ended, if GitHub shows that it was merged; null: it doesn't. */
async function endOf(at: At, { repo, pull, sha, base, tree }: MergeRun, ctx: Context): Promise<Step | null> {
	const merged = await mergedAs(at, repo, pull, sha, ctx);
	if (merged === null) return null;
	const isSame =
		merged.tree === tree && merged.parents.length === 2 && merged.parents[0] === base && merged.parents[1] === sha;
	return { state: "merged", why: isSame ? "" : "different", detail: "", merged: merged.sha };
}

/** Asks GitHub what became of it, and never sends it again. `said`: what the command that merged complained of. */
async function settle(at: At, run: MergeRun, said: string, server: Server, live: Context): Promise<void> {
	let to: Step | null = null;
	let detail = said;
	for (let tries = 0; to === null && tries < SETTLE_TRIES; tries++) {
		if (tries > 0) await sleep(SETTLE_MS, live);
		to = await endOf(at, run, live).catch((error: unknown) => {
			live.abortSignal?.throwIfAborted();
			detail = words(error);
			return null;
		});
	}
	const end: Step = to ?? { state: "unclear", why: "unknown", detail: masked(detail) };
	await server.host.root(async (ctx) => (await storeOf(ctx)).settle({ id: run.id, to: end }, ctx), live);
}

type Work = Awaited<ReturnType<typeof workOf>>;
const workOf = (session: SessionId, ctx: Call) => ctx.get(MergeWork, { session });

async function read({ run, clone }: Case, work: Work, failed: number, ctx: Call): Promise<Verdict> {
	const conversation = (await rowNow(run.session, ctx))?.summary?.main;
	if (conversation === undefined) return { state: "unclear", text: "The job's session has no model to ask." };
	const id = uuidv7();
	try {
		const { repo, base, sha, command } = run;
		return await review(
			clone,
			{ repo, base, sha, command, failed },
			(say) => work.turn({ id, conversation, say }, ctx),
			ctx,
		);
	} finally {
		await work.forget({ id }, ctx).catch(() => {});
	}
}

/** Runs the person's command in a clean checkout of the commit, once the heavy lane lets it, and keeps what came out. */
export async function runSuite(
	{ run, clone, at, machine }: Pick<Case, "run" | "clone" | "at" | "machine">,
	work: Pick<Work, "seat" | "leave">,
	step: (to: Step) => Promise<unknown>,
	ctx: Call,
	limitS = SUITE_S,
): Promise<Suite & { why: string }> {
	const store = await storeOf(ctx);
	let suite: Suite = run.suite;
	const seat = { seat: uuidv7(), machine: machine as string, command: run.command.slice(0, 500) };
	const ends = async (to: Partial<Suite>, why: string) => {
		suite = { ...suite, ...to, endedAt: epochNow() };
		await step({ suite });
		return { ...suite, why };
	};
	try {
		const since = Date.now();
		let turn = await work.seat(seat, ctx);
		while (turn === "wait") {
			if (Date.now() - since > LANE_MS)
				return await ends({ state: "timeout" }, "Its turn in the heavy lane didn't come.");
			await sleep(LOOK_MS, ctx);
			turn = await work.seat(seat, ctx);
		}
		if (turn === "stopped") return await ends({ state: "cancelled" }, "A person stopped it in the heavy lane.");
		const folder = await clone.checkout(run.repo, run.sha, ctx);
		const tree = await clone.tree(run.sha, ctx);
		if (tree !== run.tree || !(await clone.isIntact(folder, run.sha, ctx)))
			return await ends({ state: "unclear" }, "The checkout isn't what the commit holds.");
		suite = { ...suite, state: "running", startedAt: epochNow() as EpochMs };
		await step({ suite });
		const own = withCancel(ctx);
		let isStopped = false;
		const watch = async () => {
			for (; turn === "go"; turn = await work.seat(seat, own.context)) await sleep(LOOK_MS, own.context);
			if (turn === "stopped") {
				isStopped = true;
				own.cancel();
			}
		};
		void watch().catch(() => {
			if (own.context.abortSignal?.aborted === true) return;
			isStopped = true;
			own.cancel();
		});
		let output = "";
		const done = await at.env.exec(
			run.command,
			{
				...{ cwd: folder, timeout: limitS },
				onOutput: (text) => {
					output += text;
					if (output.length > LOG_MAX) output = output.slice(-LOG_MAX / 2);
				},
			},
			own.context,
		);
		own.cancel();
		const cut = output.length > LOG_HEAD + LOG_TAIL;
		const text = cut ? `${output.slice(0, LOG_HEAD)}\n[…]\n${output.slice(-LOG_TAIL)}` : output;
		if (ctx.abortSignal?.aborted !== true) await store.keepLog({ id: run.id, log: { text: masked(text), cut } }, ctx);
		const tests = countTests(output);
		if (!done.ok) {
			ctx.abortSignal?.throwIfAborted();
			const { code } = done.error;
			if (code === "timeout") return await ends({ state: "timeout", tests }, "It took too long.");
			if (isStopped) return await ends({ state: "cancelled", tests }, "It was stopped in the heavy lane.");
			return await ends({ state: "unclear", tests }, `It didn't end as a command does: ${code}.`);
		}
		const { exitCode } = done.value;
		if (exitCode !== 0)
			return await ends({ state: "failed", exitCode, tests }, `The command ended with ${exitCode}.`);
		if (isStopped) return await ends({ state: "cancelled", exitCode, tests }, "It was stopped in the heavy lane.");
		if (tests === 0) return await ends({ state: "failed", exitCode, tests }, "It ran no test.");
		if (!(await clone.isIntact(folder, run.sha, ctx)))
			return await ends({ state: "unclear", exitCode, tests }, "Files of the commit changed while the suite ran.");
		return await ends({ state: "passed", exitCode, tests }, "");
	} finally {
		await work.leave({ seat: seat.seat }, ctx).catch(() => {});
	}
}

/** Tries the commit of `run` once more, because a person asked for it. */
export const again = (run: MergeRun, server: Server, live: Context): Promise<Landing> =>
	tried(run.session, run.repo, run.pull, server, live, true);

/** What a server that stopped left open: a merge that was sent is asked after, and all else is unclear. */
export async function recover(server: Server, live: Context): Promise<void> {
	const open = await server.host.root(
		async (ctx) => (await (await storeOf(ctx)).runs.going.page({}, 200, ctx)).items as MergeRun[],
		live,
	);
	const end = (run: MergeRun, to: Step) =>
		server.host.root(async (ctx) => (await storeOf(ctx)).settle({ id: run.id, to }, ctx), live);
	for (const run of open) {
		if (run.state === "merging") {
			const { env } = await server.host.root((ctx) => device(server.keep, ctx), live);
			await settle({ env, folder: "/" }, run, SAYS.restarted, server, live);
			continue;
		}
		const { suite, review: read } = run;
		await end(run, {
			...{ state: "unclear", why: "restarted", detail: "" },
			...((suite.state === "waiting" || suite.state === "running") && {
				suite: { ...suite, state: "unclear", endedAt: epochNow() },
			}),
			...(read.state === "running" && { review: { ...read, state: "unclear", endedAt: epochNow() } }),
		});
	}
}
