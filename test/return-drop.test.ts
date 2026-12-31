// Back to the versions before a Drop archived its session, and here again, on one server's data: each reads the jobs the other
// dropped, and one dropped there keeps its session here. Needs git and the whole history.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, rm, symlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	epochNow,
	type FolderPath,
	idOf,
	type PiRoamPrincipal,
	sessionOf,
	ThingsList,
	until,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { makeThing, makeWorkspace, OneThing, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { owner as machineOwner, testServer, within } from "@earendil-works/pi-roam/v1/testing";
import * as now from "../contract.ts";
import { rowNow } from "../dream/places.ts";
import * as nowJobs from "../jobs/store.ts";

type Call = Ctx<PiRoamPrincipal>;
type Code = { contract: typeof now; jobs: typeof nowJobs };
const HERE: Code = { contract: now, jobs: nowJobs };
const ROOT = fileURLToPath(new URL("../", import.meta.url));

for (const version of ["68bcb43", "a879b2e"])
	it(
		`reads the dropped jobs of ${version}, and that one those of this version`,
		{ timeout: 120_000 },
		async (test) => {
			const folder = await mkdtemp(join(tmpdir(), "bots-return-"));
			test.after(() => rm(folder, { recursive: true, force: true }));
			const [before, plugin, tar] = ["before", "bots-roam", "before.tar"].map((name) => join(folder, name)) as [
				string,
				string,
				string,
			];
			await mkdir(before);
			execFileSync("git", ["archive", "-o", tar, version], { cwd: ROOT });
			execFileSync("tar", ["-xf", tar, "-C", before]);
			await symlink(join(ROOT, "node_modules"), join(before, "node_modules"));
			const old: Code = {
				contract: await import(join(before, "contract.ts")),
				jobs: await import(join(before, "jobs", "store.ts")),
			};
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
			const { project, bot, coordinator, asker } = await asServer(async (ctx) => {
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
				const at = { workspace: pi, input: {}, by };
				return {
					...{ project, bot: idOf(now.BotKind, rows[0]!)! },
					coordinator: (await makeThing(things, now.CoordinatorKind, { ...at, name: "Goat" }, ctx)).thing,
					asker: sessionOf(
						(await makeWorkspace(things, SessionWorkspace, { ...at, name: "Boss" }, ctx)).workspace,
					),
				};
			});
			const jobs: string[] = [];
			/** A reported job, then dropped. `cut`: its server ends while the job's work is still being ended. */
			const drop = async (code: Code, title: string, cut = false) => {
				const id = await asServer(async (ctx) => {
					const at = { workspace: project, name: title, input: {}, by };
					const session = sessionOf(
						(await makeWorkspace(await ctx.get(Things, {}), SessionWorkspace, at, ctx)).workspace,
					);
					const store = await ctx.get(code.jobs.JobStore, {});
					const of = { bot, project, projectName: "App", coordinator, coordinatorName: "Goat", asker, title };
					const job = { ...of, goal: "Make it right.", doneWhen: "The tests pass." };
					// The older version has a limit to be given.
					const asked = { job, state: "opening", ...(code === old && { max: 9 }) } as const;
					const { id } = await store.ask(asked, ctx);
					const report = { outcome: "done", summary: "Did it.", evidence: "" } as const;
					const to = { state: "reported", session, openedAt: epochNow(), report } as const;
					await store.step({ id, from: ["opening"], to }, ctx);
					if (cut) {
						const closed = { outcome: "dropped", by, note: "" } as const;
						const to = { state: "stopping", stopAt: epochNow(), closed } as const;
						await store.step({ id, from: ["reported"], to }, ctx);
					}
					return id;
				});
				jobs.push(id);
				if (cut) return id;
				const client = await t.client(owner, context);
				await client.root(async (ctx: Call) => {
					const held = await ctx.get(code.contract.BotKind.contract, { workspace: project, thing: bot });
					await withTicks(held, "edit")!.closeJob({ job: id, outcome: "dropped" }, ctx);
				}, context);
				await done(code, id);
				return id;
			};
			const done = async (code: Code, id: string) => {
				for (let tries = 0; ; tries++) {
					const { state, todo } = await rowOf(code, id);
					if (state === "closed" && todo === "none") return;
					assert.ok(tries < 600, "it was never closed and done with");
					await sleep(50);
				}
			};
			const isThere = async (id: string) => {
				const { session } = await rowOf(HERE, id);
				return (await asServer((ctx) => rowNow(session!, ctx))) !== undefined;
			};
			const rowOf = (code: Code, id: string) =>
				asServer(
					async (ctx) => (await (await ctx.get(code.jobs.JobStore, {})).jobs.one.page({ id }, 1, ctx)).items[0]!,
				);
			const all = async (code: Code) => {
				const rows = [];
				for (const id of jobs) rows.push(await rowOf(code, id));
				return JSON.parse(JSON.stringify(rows)) as typeof rows;
			};
			const here = await drop(HERE, "here");
			assert.equal(await isThere(here), false, "archived");
			const first = await all(HERE);
			const cut = await drop(HERE, "cut", true);

			await run(before);
			assert.deepEqual((await all(old)).slice(0, 1), first);
			await done(old, cut);
			const there = await drop(old, "there");
			const second = await all(old);
			assert.deepEqual(t.errors, []);

			await run(ROOT);
			await sleep(3_000);
			assert.deepEqual(await all(HERE), second);
			assert.equal(await isThere(there), true, "one dropped there keeps its session");
			assert.deepEqual(t.errors, []);
		},
	);
