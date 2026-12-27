// Back to the released 0.6.0 and here again, on one server's data: with jobs archived by each, one stopped, "Stop all work"
// on, waits and a reminder. So no table that 0.6.0 has may get a higher version: it refuses one newer than its own, and what is new is stored
// apart. Needs git and the whole history.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, rm, stat, symlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	type EpochMs,
	type FolderPath,
	idOf,
	type PiRoamPrincipal,
	type RequestId,
	sessionOf,
	ThingsList,
	until,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { makeThing, makeWorkspace, OneThing, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionControl, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	callAnswer,
	ids,
	owner as machineOwner,
	TEST_MODEL_PROVIDER,
	testModelProvider,
	testServer,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import * as now from "../contract.ts";
import { rowNow } from "../dream/places.ts";
import * as nowJobs from "../jobs/store.ts";
import { RemindMe } from "../remind/contract.ts";
import { RemindStore } from "../remind/store.ts";
import { StopAll } from "../stopall/contract.ts";
import { hasEnded, stopNow } from "../stopall/store.ts";
import { WaitStore } from "../waits/store.ts";

type Call = Ctx<PiRoamPrincipal>;
type Code = { contract: typeof now; jobs: typeof nowJobs };
const HERE: Code = { contract: now, jobs: nowJobs };
const RELEASED = "01995fe";
const ROOT = fileURLToPath(new URL("../", import.meta.url));

it(
	"lets 0.6.0 open the data again with every job, and loses nothing on the way back",
	{ timeout: 120_000 },
	async (test) => {
		const folder = await mkdtemp(join(tmpdir(), "bots-return-"));
		test.after(() => rm(folder, { recursive: true, force: true }));
		const before = join(folder, "before");
		const plugin = join(folder, "bots-roam");
		await mkdir(before);
		const tar = join(folder, "before.tar");
		execFileSync("git", ["archive", "-o", tar, RELEASED], { cwd: ROOT });
		execFileSync("tar", ["-xf", tar, "-C", before]);
		await symlink(join(ROOT, "node_modules"), join(before, "node_modules"));
		const old: Code = {
			contract: await import(join(before, "contract.ts")),
			jobs: await import(join(before, "jobs", "store.ts")),
		};
		await symlink(before, plugin);
		let t = await testServer({ plugins: [plugin, TEST_MODEL_PROVIDER] }, context);
		test.after(() => t.close(context));
		const run = async (code: string) => {
			await rm(plugin);
			await symlink(code, plugin);
			t = await t.restart(context);
		};
		const owner = await machineOwner(t, context);
		const by = { kind: "person", person: owner.person } as const;
		const asServer = <A>(act: (ctx: Call) => Promise<A>): Promise<A> => t.host.root(act, context);
		const asOwner = async <A>(act: (ctx: Call) => Promise<A>) => (await t.client(owner, context)).root(act, context);
		const path = join(t.home, "app");
		await mkdir(path);
		/** A session on a model of its own, at rest after its first answer: before that nothing says that it rests. */
		const sessionIn = async (workspace: WorkspaceId, name: string, script?: string[]) => {
			const provider = await testModelProvider(
				t,
				{ workspace: await piOf(), by: owner, name, script: script ?? Array(12).fill("Noted.") },
				context,
			);
			const session = await asServer(async (ctx) => {
				const input = { model: { provider, model: ids.model("faux-1"), thinking: "off" } } as const;
				const made = await makeWorkspace(
					await ctx.get(Things, {}),
					SessionWorkspace,
					{ workspace, name, input, by },
					ctx,
				);
				const session = sessionOf(made.workspace);
				const hello = {
					text: "Hello.",
					author: owner,
					requestId: `hello:${session}`,
					whenBusy: "followUp",
				};
				await (await ctx.get(SessionControl, { session })).send(hello as never, ctx);
				return session;
			});
			for (let tries = 0; script === undefined; tries++) {
				const row = await asServer((ctx) => rowNow(session, ctx));
				if (row?.summary?.busy === 0 && row.attention !== "working" && row.summary.main) break;
				assert.ok(tries < 400, `${name} never came to rest`);
				await sleep(50);
			}
			return session;
		};
		const piOf = () => asServer(async (ctx) => (await ctx.get(Things, {})).pi({}, ctx));
		const { pi, project, bot, coordinator } = await asServer(async (ctx) => {
			const things = await ctx.get(Things, {});
			const pi = await things.pi({}, ctx);
			const machine = await until(
				(await ctx.get(OneThing, { kind: ThisDevice.name })).thing,
				(id) => id !== "",
				ctx,
			);
			const input = { machine, folder: path as FolderPath } as never;
			const project = (await makeWorkspace(things, Project, { workspace: pi, name: "App", input, by }, ctx))
				.workspace;
			const { list } = await ctx.get(ThingsList, { workspace: project, kind: now.BotKind.name, from: "" });
			const { rows } = await until(list, (all) => all.rows.length > 0, within("the bot", ctx));
			const goat = { workspace: pi, name: "Goat", input: {}, by };
			const coordinator = (await makeThing(things, old.contract.CoordinatorKind, goat, ctx)).thing;
			return {
				pi,
				project,
				bot: idOf(now.BotKind, rows[0]!)!,
				coordinator,
			};
		});
		const asker = await sessionIn(pi, "Boss");
		await asOwner(async (ctx) => {
			const held = await ctx.get(old.contract.CoordinatorKind.contract, { workspace: pi, thing: coordinator });
			await withTicks(held, "edit")!.takeOn({ session: asker }, ctx);
		});

		const rowOf = (code: Code, id: string) =>
			asServer(
				async (ctx) => (await (await ctx.get(code.jobs.JobStore, {})).jobs.one.page({ id }, 1, ctx)).items[0]!,
			);
		const add = async (code: Code, title: string, to: nowJobs.Step, script?: string[]) => {
			const session = await sessionIn(project, title, script);
			return asServer(async (ctx) => {
				const store = await ctx.get(code.jobs.JobStore, {});
				const of = { bot, project, projectName: "App", coordinator, coordinatorName: "Goat", asker, title };
				const job = { ...of, goal: "Make it right.", doneWhen: "The tests pass." };
				const { id } = await store.ask({ job, state: "opening", max: 9 }, ctx);
				await store.step({ id, from: ["opening"], to: { session, ...to } }, ctx);
				return id;
			});
		};
		/** A coordinator's members as its agent has them. */
		const asAgent = <A>(code: Code, act: (work: Awaited<ReturnType<typeof working>>, ctx: Call) => Promise<A>) =>
			t.host.root(async (ctx) => act(await working(code, ctx), ctx), context, {
				principal: { kind: "worker", session: asker },
			});
		const working = async (code: Code, ctx: Call) =>
			withTicks(
				await ctx.get(code.contract.CoordinatorKind.contract, {
					workspace: asker as unknown as WorkspaceId,
					thing: coordinator,
				}),
				"work",
			)!;
		/** A reported job that its coordinator accepted and whose session the running version then archived. */
		const archived = async (code: Code, title: string) => {
			const report = { outcome: "done", summary: `Did ${title}.`, evidence: "" } as const;
			const job = await add(code, title, { state: "reported", report });
			await asAgent(code, (work, ctx) => work.closeOwnJob({ job, outcome: "accepted" }, ctx));
			for (let tries = 0; (await rowOf(code, job)).todo !== "none"; tries++) {
				assert.ok(tries < 400, `${title} was never archived`);
				await sleep(50);
			}
			return job;
		};
		const jobs: string[] = [];
		const all = async (code: Code) => {
			const rows = [];
			for (const id of jobs) rows.push(await rowOf(code, id));
			return JSON.parse(JSON.stringify(rows)) as typeof rows;
		};
		/** The reports its coordinator's agent reads here, by title. */
		const reports = async () => {
			const seen = await asAgent(HERE, (work, ctx) => work.seeJobs({}, ctx));
			return Object.fromEntries(seen.map(({ title, report }) => [title, report?.summary ?? null]));
		};
		const pausedIn = (code: Code) =>
			asServer(async (ctx) => {
				const goat = await ctx.get(code.contract.CoordinatorKind.contract, { workspace: pi, thing: coordinator });
				const its = await ctx.get(code.contract.BotKind.contract, { workspace: project, thing: bot });
				return [withTicks(goat, "read")!.paused.value, withTicks(its, "read")!.paused.value];
			});

		jobs.push(await archived(old, "first"));
		jobs.push(await add(old, "broken", { state: "failed", why: "run-failed", detail: "No model." }));
		const first = await all(old);

		await run(ROOT);
		assert.deepEqual(await all(HERE), first);
		assert.equal((await reports()).first, null, "nothing says how 0.6.0 archived it");
		jobs.push(await archived(HERE, "second"));
		jobs.push(await add(HERE, "cut", { state: "running" }));
		await asOwner(async (ctx) => (await ctx.get(StopAll, {})).stop(ctx));
		for (let tries = 0; ; tries++) {
			const stop = await asServer(stopNow);
			if (stop !== undefined && hasEnded(stop)) break;
			assert.ok(tries < 400, "it never ended");
			await sleep(50);
		}
		// Held, neither is checked: one for a job that is closed under 0.6.0, one whose deadline passes there.
		const waits = await asServer(async (ctx) => {
			const settings = await until(
				(await ctx.get(OneThing, { kind: now.SettingsKind.name })).thing,
				(id) => id !== "",
				ctx,
			);
			const at = { workspace: pi, thing: settings as never };
			const its = withTicks(await ctx.get(now.SettingsKind.contract, at), "edit")!;
			await its.set({ looks: { quietFrom: 0, quietTo: 0 } }, ctx);
			const store = await ctx.get(WaitStore, {});
			const madeAt = Date.now() as EpochMs;
			const of = {
				coordinator,
				asker,
				project,
				projectName: "App",
				what: "job",
				url: "",
				madeAt,
				due: madeAt,
			} as const;
			const later = (madeAt + 3_600_000) as EpochMs;
			await store.add({ ...of, ref: jobs[1]!, title: "broken", until: later }, ctx);
			await store.add({ ...of, ref: jobs[3]!, title: "cut", until: madeAt }, ctx);
			return (await store.waits.of.page({ coordinator }, 9, ctx)).items;
		});
		assert.equal(waits.length, 2);
		await asOwner(async (ctx) => (await ctx.get(RemindMe, {})).set({ hours: 24 }, ctx));
		/** Has the person reminded of one request; the reminders that show then. */
		const reminded = () =>
			asServer(async (ctx) => {
				const store = await ctx.get(RemindStore, {});
				const at = Date.now() as EpochMs;
				const requests = [{ request: "r1" as RequestId, expiresAt: (at + 86_400_000) as EpochMs }];
				await store.remind({ person: owner.person, at, quiet: false, most: 9, requests }, ctx);
				const { items } = await store.told.open.page({ person: owner.person }, 9, ctx);
				return items.map(({ reminder }) => reminder);
			});
		const [reminder] = await reminded();
		assert.ok(reminder);
		const second = await all(HERE);
		assert.deepEqual(
			second.map(({ state }) => state),
			["closed", "failed", "closed", "stopped"],
		);
		assert.equal((await reports()).second, "Did second.");
		assert.deepEqual(await pausedIn(HERE), [true, true]);
		assert.deepEqual(t.errors, []);

		await run(before);
		// Its coordinator isn't held there: it is told of the stopped job.
		for (let tries = 0; (await rowOf(old, jobs[3]!)).tell !== 0; tries++) {
			assert.ok(tries < 400, "the coordinator was never told");
			await sleep(50);
		}
		assert.notEqual(second[3]!.tell, 0, "held, it wasn't told");
		assert.deepEqual(
			await all(old),
			second.map((row) => ({ ...row, tell: 0 })),
		);
		assert.deepEqual(await pausedIn(old), [false, false], "it knows of no hold");
		jobs.push(await archived(old, "third"));
		await asAgent(old, (work, ctx) => work.closeOwnJob({ job: jobs[1]!, outcome: "dropped" }, ctx));
		for (let tries = 0; (await rowOf(old, jobs[1]!)).state !== "closed"; tries++) {
			assert.ok(tries < 400, "it was never closed");
			await sleep(50);
		}
		const third = await all(old);
		// At work, also after a restart: its model has the next command.
		const beats = join(t.home, "beats");
		const beat = `for i in $(seq 900); do echo x >> "${beats}"; sleep 0.1; done`;
		const there = await add(
			old,
			"there",
			{ state: "running" },
			Array.from({ length: 8 }, () => callAnswer("bash", { command: beat })),
		);
		for (let tries = 0; !(await stat(beats).catch(() => null)); tries++) {
			assert.ok(tries < 400, "its command never ran");
			await sleep(50);
		}
		assert.deepEqual(t.errors, []);

		await run(ROOT);
		assert.deepEqual(await all(HERE), third);
		const { first: one, second: two, third: three, broken } = await reports();
		assert.deepEqual([one, two, three, broken], [null, "Did second.", null, null]);
		assert.deepEqual(await pausedIn(HERE), [true, true], "the hold counts again");
		/** Opened while 0.6.0 ran: the old press pauses its bot again, and stops nothing more. */
		const isLeft = async () => {
			const { state, stoppedBy } = await rowOf(HERE, there);
			assert.deepEqual([state, stoppedBy], ["running", null]);
			const before = (await stat(beats)).size;
			await sleep(1_000);
			assert.ok((await stat(beats)).size > before, "it is at work");
			assert.deepEqual((await asServer(stopNow))?.jobs ?? [], []);
		};
		await sleep(3_000);
		await isLeft();
		const shown = await asOwner(async (ctx) =>
			until((await ctx.get(StopAll, {})).now, (one) => one !== null, within("the stop", ctx)),
		);
		assert.deepEqual(
			[shown!.others.map(({ job }) => job), shown!.ending],
			[[there], []],
			"the sheet names it as going on",
		);
		const kept = () =>
			asServer(async (ctx) => (await (await ctx.get(WaitStore, {})).waits.of.page({ coordinator }, 9, ctx)).items);
		assert.deepEqual(await kept(), waits, "held, the waits are as they were");
		const hours = await asOwner(async (ctx) => (await ctx.get(RemindMe, {})).hours.value);
		assert.equal(hours, 24);
		assert.ok(
			(await reminded()).every((one) => one === reminder),
			"never twice of one request",
		);
		await asOwner(async (ctx) => (await ctx.get(StopAll, {})).goOn(ctx));
		assert.deepEqual(await pausedIn(HERE), [false, false]);
		for (let tries = 0; !(await kept()).every(({ told }) => told); tries++) {
			// They are looked at every 30 seconds.
			assert.ok(tries < 1_200, "the coordinator was never woken");
			await sleep(50);
		}
		const ended = Object.fromEntries((await kept()).map(({ title, state, how }) => [title, [state, how]]));
		assert.deepEqual(ended, { broken: ["met", "dropped"], cut: ["passed", ""] });
		assert.equal(new Set((await kept()).map(({ wake }) => wake)).size, 1, "one message tells of both");
		await sleep(3_000);
		await isLeft();
		assert.deepEqual(t.errors, []);
	},
);
