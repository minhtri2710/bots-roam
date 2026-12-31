// Data of the released 0.9.0, which let a project have 1 to 3 jobs open: a job it left `full` opens here, the settings keep its
// `max`, and it opens the data again with more jobs than it would allow. Needs git and the whole history.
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
	type FolderPath,
	idOf,
	type PiRoamPrincipal,
	Request,
	sessionOf,
	ThingsList,
	until,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { makeThing, makeWorkspace, OneThing, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { owner as machineOwner, testServer, within } from "@earendil-works/pi-roam/v1/testing";
import * as now from "../contract.ts";
import * as nowJobs from "../jobs/store.ts";

type Call = Ctx<PiRoamPrincipal>;
type Code = { contract: typeof now; jobs: typeof nowJobs };
const ROOT = fileURLToPath(new URL("../", import.meta.url));

it("opens what 0.9.0 left full, and gives its data back with more jobs open", { timeout: 170_000 }, async (test) => {
	const folder = await mkdtemp(join(tmpdir(), "bots-full-"));
	test.after(() => rm(folder, { recursive: true, force: true }));
	const before = join(folder, "before");
	const plugin = join(folder, "bots-roam");
	await mkdir(before);
	const tar = join(folder, "before.tar");
	execFileSync("git", ["archive", "-o", tar, "dcb185b"], { cwd: ROOT });
	execFileSync("tar", ["-xf", tar, "-C", before]);
	await symlink(join(ROOT, "node_modules"), join(before, "node_modules"));
	const old: Code = {
		contract: await import(join(before, "contract.ts")),
		jobs: await import(join(before, "jobs", "store.ts")),
	};
	const here: Code = { contract: now, jobs: nowJobs };
	await symlink(before, plugin);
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
	const asOwner = async <A>(act: (ctx: Call) => Promise<A>) => (await t.client(owner, context)).root(act, context);
	const path = join(t.home, "app");
	await mkdir(path);
	const { pi, project, bot, coordinator, asker } = await asServer(async (ctx) => {
		const things = await ctx.get(Things, {});
		const pi = await things.pi({}, ctx);
		const machine = await until((await ctx.get(OneThing, { kind: ThisDevice.name })).thing, (one) => one !== "", ctx);
		const input = { machine, folder: path as FolderPath } as never;
		const project = (await makeWorkspace(things, Project, { workspace: pi, name: "App", input, by }, ctx)).workspace;
		const { list } = await ctx.get(ThingsList, { workspace: project, kind: now.BotKind.name, from: "" });
		const { rows } = await until(list, (all) => all.rows.length > 0, within("the bot", ctx));
		const goat = { workspace: pi, name: "Goat", input: {}, by };
		const coordinator = (await makeThing(things, old.contract.CoordinatorKind, goat, ctx)).thing;
		const boss = { workspace: pi, name: "Boss", input: {}, by };
		const asker = sessionOf((await makeWorkspace(things, SessionWorkspace, boss, ctx)).workspace);
		return { pi, project, bot: idOf(now.BotKind, rows[0]!)!, coordinator, asker };
	});
	await asOwner(async (ctx) => {
		const held = await ctx.get(old.contract.CoordinatorKind.contract, { workspace: pi, thing: coordinator });
		await withTicks(held, "edit")!.takeOn({ session: asker }, ctx);
	});
	const editing = async (code: Code, ctx: Call) =>
		withTicks(await ctx.get(code.contract.BotKind.contract, { workspace: project, thing: bot }), "edit")!;
	const setJobs = (code: Code, settings: now.JobSettings) =>
		asOwner(async (ctx) => (await editing(code, ctx)).setJobs(settings, ctx));
	const settingsIn = (code: Code) => asOwner(async (ctx) => ({ ...(await editing(code, ctx)).jobSettings.value }));
	const openJob = (code: Code, title: string) =>
		t.host.root(
			async (ctx) => {
				const at = { workspace: asker as unknown as WorkspaceId, thing: coordinator };
				const held = withTicks(await ctx.get(code.contract.CoordinatorKind.contract, at), "work")!;
				return (await held.openJob({ project, title, goal: "Go.", doneWhen: "Done." }, ctx)).job;
			},
			context,
			{ principal: { kind: "worker", session: asker } },
		);
	const rowIn = (code: Code, id: string) =>
		asServer(async (ctx) => (await (await ctx.get(code.jobs.JobStore, {})).jobs.one.page({ id }, 1, ctx)).items[0]!);
	const becomes = async (code: Code, id: string, fits: (row: nowJobs.JobRow) => boolean, what: string) => {
		for (let tries = 0; tries < 600; tries++) {
			const row = await rowIn(code, id);
			if (fits(row)) return row;
			await sleep(50);
		}
		return assert.fail(`never ${what}: ${JSON.stringify(await rowIn(code, id))}`);
	};
	const respond = async (code: Code, id: string, choice: "approve" | "always") => {
		const { request } = await becomes(code, id, (row) => row.request !== null, "asked for");
		await asOwner(async (ctx) =>
			withTicks(await ctx.get(Request, { request: request! }), "respond")!.answer({ answer: { choice } }, ctx),
		);
	};
	/** Its session has no model, so its run fails once it was opened. */
	const isOver = (row: nowJobs.JobRow) => row.openedAt !== null && row.state === "failed" && row.tell === 0;

	await setJobs(old, { mode: "ask", max: 2 });
	const [first, second] = [await openJob(old, "First"), await openJob(old, "Second")];
	await setJobs(old, { mode: "ask", max: 1 });
	await respond(old, first, "approve");
	await becomes(old, first, isOver, "opened");
	await respond(old, second, "always");
	const full = await becomes(old, second, ({ why }) => why === "full", "full");
	assert.deepEqual([full.state, full.session, full.approvedBy], ["failed", null, null]);
	// Since its approval a person took "always" back.
	await setJobs(old, { mode: "ask", max: 1 });

	await run(ROOT);
	const opened = await becomes(here, second, isOver, "opened here");
	assert.deepEqual([opened.approvedBy, opened.why === "full", opened.session === null], [owner.person, false, false]);
	assert.deepEqual(await settingsIn(here), { mode: "ask", max: 1 });
	const third = await openJob(here, "Third");
	await becomes(here, third, (row) => row.request !== null, "asked for");
	const ids = [first, second, third];
	const all = async (code: Code) => JSON.stringify(await Promise.all(ids.map((id) => rowIn(code, id))));
	const kept = await all(here);
	assert.deepEqual(t.errors, []);

	await run(before);
	assert.equal(await all(old), kept);
	assert.deepEqual(await settingsIn(old), { mode: "ask", max: 1 });
	await assert.rejects(openJob(old, "Fourth"), /may have 1 open at a time and has 3/);
	assert.deepEqual(t.errors, []);
});
