// What version 0.2.0 stored and this one changed, read by this one: its settings and its jobs, written by the code of 0.2.0
// from this repository's history. Needs git and the whole history.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, rm, symlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, it } from "node:test";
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
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { makeThing, makeWorkspace, OneThing, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { owner as machineOwner, type TestServer, testServer, within } from "@earendil-works/pi-roam/v1/testing";
import * as now from "../contract.ts";
import * as nowJobs from "../jobs/store.ts";

type Call = Ctx<PiRoamPrincipal>;
type Code = { contract: typeof now; jobs: typeof nowJobs };
/** The last commit of 0.2.0. */
const SECOND = "f3cbfe8";
const ROOT = fileURLToPath(new URL("../", import.meta.url));
/** What a job's row has got since. */
const ADDED = { retries: 0, retrying: false, stoppedBy: null, stopAt: null, left: "", approvedBy: null };
const SAID = { goal: "Make the total right.", doneWhen: "The cart tests pass." };

let t: TestServer | undefined;
let folder = "";
after(async () => {
	await t?.close(context);
	if (folder !== "") await rm(folder, { recursive: true, force: true });
});

it("keeps the settings, jobs and proposals 0.2.0 stored, and goes on with an open job", async () => {
	folder = await mkdtemp(join(tmpdir(), "bots-second-"));
	const second = join(folder, "second");
	const plugin = join(folder, "bots-roam");
	await mkdir(second);
	// By a file: tar may stop before the end of its input, which fails a pipe now and then.
	const tar = join(folder, "second.tar");
	execFileSync("git", ["archive", "-o", tar, SECOND], { cwd: ROOT });
	execFileSync("tar", ["-xf", tar, "-C", second]);
	await symlink(join(ROOT, "node_modules"), join(second, "node_modules"));
	await symlink(second, plugin);
	const old: Code = {
		contract: await import(join(second, "contract.ts")),
		jobs: await import(join(second, "jobs", "store.ts")),
	};
	assert.equal("retries" in old.contract.FIRST_SETTINGS, false);

	t = await testServer({ plugins: [plugin] }, context);
	const owner = await machineOwner(t, context);
	const by = { kind: "person", person: owner.person } as const;
	const asServer = <A>(act: (ctx: Call) => Promise<A>) => t!.host.root(act, context);
	const asOwner = async <A>(act: (ctx: Call) => Promise<A>) => (await t!.client(owner, context)).root(act, context);

	const pi = await asServer(async (ctx) => (await ctx.get(Things, {})).pi({}, ctx));
	const settings = await asServer(async (ctx) =>
		until((await ctx.get(OneThing, { kind: now.SettingsKind.name })).thing, (id) => id !== "", ctx),
	);
	const path = join(t.home, "app");
	await mkdir(path);
	const made = await asServer(async (ctx) => {
		const things = await ctx.get(Things, {});
		const machine = await until((await ctx.get(OneThing, { kind: ThisDevice.name })).thing, (id) => id !== "", ctx);
		const input = { machine, folder: path as FolderPath } as never;
		const project = (await makeWorkspace(things, Project, { workspace: pi, name: "App", input, by }, ctx)).workspace;
		const { list } = await ctx.get(ThingsList, { workspace: project, kind: now.BotKind.name, from: "" });
		const { rows } = await until(list, (one) => one.rows.length > 0, within("the bot", ctx));
		const boss = await makeWorkspace(things, SessionWorkspace, { workspace: pi, name: "Boss", input: {}, by }, ctx);
		const goat = { workspace: pi, name: "Goat", input: {}, by };
		const coordinator = (await makeThing(things, old.contract.CoordinatorKind, goat, ctx)).thing;
		return { project, bot: idOf(now.BotKind, rows[0]!)!, asker: sessionOf(boss.workspace), coordinator };
	});
	const { project, bot, asker, coordinator } = made;
	const goat = { workspace: pi, thing: coordinator };
	await asOwner(async (ctx) => {
		const held = await ctx.get(old.contract.SettingsKind.contract, { workspace: pi, thing: settings as never });
		await withTicks(held, "edit")!.set({ dream: { everyHours: 48 }, archive: { idleHours: 100 } }, ctx);
		await withTicks(await ctx.get(old.contract.CoordinatorKind.contract, goat), "edit")!.takeOn(
			{ session: asker },
			ctx,
		);
		const held2 = await ctx.get(old.contract.BotKind.contract, { workspace: project, thing: bot });
		await withTicks(held2, "edit")!.setJobs({ mode: "ask", max: 3 }, ctx);
	});
	const ids = await asServer(async (ctx) => {
		const store = await ctx.get(old.jobs.JobStore, {});
		const of = { bot, coordinator, coordinatorName: "Goat", project, projectName: "App", asker, ...SAID };
		const ask = async (title: string) =>
			(await store.ask({ job: { ...of, title }, state: "asked", max: 9 } as never, ctx)).id;
		const step = (id: string, from: nowJobs.JobRow["state"], to: nowJobs.Step) =>
			store.step({ id, from: [from], to }, ctx);
		const [open, reported, closed] = [await ask("Open"), await ask("Reported"), await ask("Closed")];
		const report = { outcome: "done", summary: "Fixed.", evidence: "12 passed" } as const;
		await step(reported, "asked", { state: "reported", report, tries: 2 });
		const over = { outcome: "accepted", by, note: "Good." } as const;
		await step(closed, "asked", { state: "closed", report, closed: over, tries: 1 });
		const things = await ctx.get(Things, {});
		const ended = async (title: string, to: nowJobs.Step) => {
			const { workspace } = await makeWorkspace(
				things,
				SessionWorkspace,
				{ workspace: project, name: title, input: { shared: true }, by },
				ctx,
			);
			const id = await ask(title);
			await step(id, "asked", { ...to, session: sessionOf(workspace), tries: 1 });
			return id;
		};
		const failed = await ended("Failed", { state: "failed", why: "run-failed", detail: "No model." });
		const stopped = await ended("Stopped", { state: "stopped", why: "no-report" });
		return { open, reported, closed, failed, stopped };
	});
	await asOwner(async (ctx) => {
		const held = withTicks(await ctx.get(old.contract.CoordinatorKind.contract, goat), "read")!;
		await until(held.sessions, (sessions) => sessions.length === 1, within("the session", ctx));
	});
	await t.host.root(
		async (ctx) => {
			const at = { workspace: asker as never, thing: coordinator };
			const held = withTicks(await ctx.get(old.contract.CoordinatorKind.contract, at), "work")!;
			await held.propose({ soul: "Terse.", why: "Clearer." }, ctx);
		},
		context,
		{ principal: { kind: "worker", session: asker } },
	);

	/** All of it that is stored, as `code` reads it. */
	const all = async (code: Code) => {
		const read = await asServer(async (ctx) => {
			const store = await ctx.get(code.jobs.JobStore, {});
			const held = await ctx.get(code.contract.SettingsKind.contract, { workspace: pi, thing: settings as never });
			const jobs = [];
			for (const id of [ids.open, ids.reported, ids.closed, ids.failed, ids.stopped])
				jobs.push((await store.jobs.one.page({ id }, 1, ctx)).items[0]!);
			const proposals = (await store.proposals.of.page({ thing: coordinator as never }, 1, ctx)).items;
			return { settings: withTicks(held, "read")!.settings.value, jobs, proposals };
		});
		return JSON.parse(JSON.stringify(read)) as typeof read;
	};
	let before = await all(old);
	for (let tries = 0; tries < 200; tries++) {
		if (before.jobs[0]!.request !== null && before.proposals[0]?.proposal.request != null) break;
		await sleep(50);
		before = await all(old);
	}
	assert.notEqual(before.jobs[0]!.request, null);
	assert.deepEqual(
		before.jobs.map(({ title, state, tries }) => [title, state, tries]),
		[
			["Open", "asked", 0],
			["Reported", "reported", 2],
			["Closed", "closed", 1],
			["Failed", "failed", 1],
			["Stopped", "stopped", 1],
		],
	);
	assert.equal("retries" in before.jobs[0]!, false);
	assert.equal(before.proposals[0]!.proposal.next.soul, "Terse.");
	assert.deepEqual([before.settings.dream.everyHours, before.settings.archive.idleHours], [48, 100]);

	await rm(plugin);
	await symlink(ROOT, plugin);
	t = await t.restart(context);
	const { looks, retries, voice, quietJobs, freeHand } = now.FIRST_SETTINGS;
	assert.deepEqual(await all({ contract: now, jobs: nowJobs }), {
		settings: { ...before.settings, looks, retries, voice, quietJobs, freeHand },
		jobs: before.jobs.map((row) => ({ ...row, ...ADDED })),
		proposals: before.proposals,
	});
	assert.deepEqual([looks.on, voice.listen, voice.speak], [false, false, false]);

	// The request of before is still answered, and the row is written in its new shape.
	await asOwner(async (ctx) => {
		const request = before.jobs[0]!.request!;
		await withTicks(await ctx.get(Request, { request }), "respond")!.decline({ why: "No." }, ctx);
		const held = withTicks(await ctx.get(now.CoordinatorKind.contract, goat), "follow")!;
		const declined = ({ id, why }: now.Job) => id === ids.open && why === "declined";
		const jobs = await until(held.jobs, (list) => list.some(declined), within("the declined job", ctx));
		assert.equal(jobs.length, 5);
		assert.deepEqual(held.looks.value, { next: null, wakes: 0, held: 0, projects: [] });
	});
	const recent = await asServer(async (ctx) => {
		const store = await ctx.get(nowJobs.JobStore, {});
		return (await store.jobs.closedSince.page({ since: 0 as never }, 10, ctx)).items.map(({ title }) => title);
	});
	assert.deepEqual(recent, ["Open", "Closed"]);
	// Those that had ended before the update stay as they were: no retry starts them again.
	await sleep(5_000);
	const later = (await all({ contract: now, jobs: nowJobs })).jobs.slice(3);
	assert.deepEqual(
		later,
		before.jobs.slice(3).map((row) => ({ ...row, ...ADDED })),
	);
	assert.deepEqual(t.errors, []);
});
