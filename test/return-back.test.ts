// Back to the released 0.8.1 or 0.9.0 and here again, with a job that was sent back: the older version opens the data and has the job,
// and the earlier report is there again afterwards. Needs git and the whole history.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, rm, symlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	type FolderPath,
	idOf,
	type PiRoamPrincipal,
	sessionOf,
	ThingsList,
	until,
} from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { makeThing, makeWorkspace, OneThing, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { owner as machineOwner, testServer, within } from "@earendil-works/pi-roam/v1/testing";
import * as now from "../contract.ts";
import { BACK_UNSENT, JobBack } from "../jobs/contract.ts";
import * as nowJobs from "../jobs/store.ts";

type Call = Ctx<PiRoamPrincipal>;
const RELEASED = { "0.8.1": "dcb82d3", "0.9.0": "dcb185b" };
const ROOT = fileURLToPath(new URL("../", import.meta.url));

for (const [version, commit] of Object.entries(RELEASED))
	it(`lets ${version} open a job that was sent back, and has its earlier report again after that`, async (test) => {
		const folder = await mkdtemp(join(tmpdir(), "bots-return-"));
		test.after(() => rm(folder, { recursive: true, force: true }));
		const before = join(folder, "before");
		const plugin = join(folder, "bots-roam");
		await mkdir(before);
		const tar = join(folder, "before.tar");
		execFileSync("git", ["archive", "-o", tar, commit], { cwd: ROOT });
		execFileSync("tar", ["-xf", tar, "-C", before]);
		await symlink(join(ROOT, "node_modules"), join(before, "node_modules"));
		const old: typeof nowJobs = await import(join(before, "jobs", "store.ts"));
		await symlink(ROOT, plugin);
		let t = await testServer({ plugins: [plugin] }, context);
		test.after(() => t.close(context));
		const run = async (code: string) => {
			await rm(plugin);
			await symlink(code, plugin);
			t = await t.restart(context);
		};
		const owner = await machineOwner(t, context);
		const by = { kind: "person", person: owner.person } as const;
		const asServer = <A>(act: (ctx: Call) => Promise<A>): Promise<A> => t.host.root(act, context);
		const path = join(t.home, "app");
		await mkdir(path);
		const id = await asServer(async (ctx) => {
			const things = await ctx.get(Things, {});
			const pi = await things.pi({}, ctx);
			const machine = await until(
				(await ctx.get(OneThing, { kind: ThisDevice.name })).thing,
				(one) => one !== "",
				ctx,
			);
			const input = { machine, folder: path as FolderPath } as never;
			const project = (await makeWorkspace(things, Project, { workspace: pi, name: "App", input, by }, ctx))
				.workspace;
			const { list } = await ctx.get(ThingsList, { workspace: project, kind: now.BotKind.name, from: "" });
			const { rows } = await until(list, (all) => all.rows.length > 0, within("the bot", ctx));
			const goat = { workspace: pi, name: "Goat", input: {}, by };
			const coordinator = (await makeThing(things, now.CoordinatorKind, goat, ctx)).thing;
			const sessionIn = async (workspace: typeof pi, name: string) =>
				sessionOf(
					(await makeWorkspace(things, SessionWorkspace, { workspace, name, input: {}, by }, ctx)).workspace,
				);
			const [asker, session] = [await sessionIn(pi, "Goat's"), await sessionIn(project, "Fix the cart")];
			const store = await ctx.get(nowJobs.JobStore, {});
			const names = { projectName: "App", coordinatorName: "Goat", title: "Fix the cart" };
			const job = {
				bot: idOf(now.BotKind, rows[0]!)!,
				project,
				coordinator,
				asker,
				...names,
				goal: "Go.",
				doneWhen: "Done.",
			};
			const { id } = await store.ask({ job, state: "asked", max: 1 }, ctx);
			const said = (summary: string) => ({ outcome: "done", summary, evidence: "12 passed" }) as const;
			const first = await store.step(
				{ id, from: ["asked"], to: { state: "reported", session, report: said("First.") } },
				ctx,
			);
			const { changedAt: reportedAt } = first!;
			const back = { id, reportedAt, note: "Again.", person: owner.person, name: "Ann", max: 1 };
			assert.equal(await store.sendBack(back, ctx), "sent");
			await store.backSent({ id, reportedAt }, ctx);
			// A report's time is part of its note's key: not in the same millisecond.
			await new Promise((done) => setTimeout(done, 5));
			const second = await store.step(
				{ id, from: ["running"], to: { state: "reported", report: said("Second.") } },
				ctx,
			);
			// The older version comes before this one is sent.
			const late = { ...back, reportedAt: second!.changedAt, note: "Never sent." };
			assert.equal(await store.sendBack(late, ctx), "sent");
			return id;
		});
		const rowIn = (code: typeof nowJobs) =>
			asServer(async (ctx) => (await (await ctx.get(code.JobStore, {})).jobs.one.page({ id }, 1, ctx)).items[0]!);
		const kept = JSON.stringify(await rowIn(nowJobs));

		await run(before);
		assert.equal(JSON.stringify(await rowIn(old)), kept);
		await asServer(async (ctx) => {
			const report = { outcome: "done", summary: "Third.", evidence: "12 passed" } as const;
			await (await ctx.get(old.JobStore, {})).step(
				{ id, from: ["running"], to: { state: "reported", report } },
				ctx,
			);
		});
		const reported = JSON.stringify(await rowIn(old));
		assert.deepEqual(t.errors, []);

		await run(ROOT);
		// Its note may be asked for already.
		assert.equal(JSON.stringify({ ...(await rowIn(nowJobs)), detail: "" }), reported);
		const { items } = await asServer(async (ctx) =>
			(await ctx.get(nowJobs.JobStore, {})).backs.of.page({ id }, 9, ctx),
		);
		assert.deepEqual(
			items.map(({ report, note }) => [report.summary, note]),
			[
				["Second.", "Never sent."],
				["First.", "Again."],
			],
		);
		const earlier = await (await t.client(owner, context)).root(async (ctx) => {
			const back = await ctx.get(JobBack, { job: id });
			// Its session is asked first.
			return until(back.earlier, ([last]) => last?.isUnsent === true, within("the note as not sent", ctx));
		}, context);
		assert.deepEqual(
			earlier.map(({ isUnsent }) => isUnsent),
			[true, false],
		);
		assert.equal((await rowIn(nowJobs)).detail, BACK_UNSENT);
		assert.deepEqual(t.errors, []);
	});
