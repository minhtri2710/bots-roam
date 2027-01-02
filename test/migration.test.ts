// What version 0.1.0 stored, read by this one: a server runs the code of 0.1.0 from this repository's history, is filled,
// and starts again on the same data with the code of now. Needs git and the whole history.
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
	type EpochMs,
	type FolderPath,
	idOf,
	type PiRoamPrincipal,
	type SessionId,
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
import { owner as machineOwner, type TestServer, testServer, within } from "@earendil-works/pi-roam/v1/testing";
import * as now from "../contract.ts";
import * as nowDreams from "../dream/store.ts";

type Call = Ctx<PiRoamPrincipal>;
type Code = { contract: typeof now; dreams: typeof nowDreams };
/** The one commit of 0.1.0. */
const FIRST = "5bf8601";
const ROOT = fileURLToPath(new URL("../", import.meta.url));

let t: TestServer | undefined;
let folder = "";
after(async () => {
	await t?.close(context);
	if (folder !== "") await rm(folder, { recursive: true, force: true });
});

// Bots, memories, roles, a coordinator and its session, settings, dreams. It took over a minute on a busy machine.
it("keeps everything 0.1.0 stored", { timeout: 300_000 }, async () => {
	folder = await mkdtemp(join(tmpdir(), "bots-first-"));
	const first = join(folder, "first");
	const plugin = join(folder, "bots-roam");
	await mkdir(first);
	// By a file: tar may stop before the end of its input, which fails a pipe now and then.
	const tar = join(folder, "first.tar");
	execFileSync("git", ["archive", "-o", tar, FIRST], { cwd: ROOT });
	execFileSync("tar", ["-xf", tar, "-C", first]);
	await symlink(join(ROOT, "node_modules"), join(first, "node_modules"));
	await symlink(first, plugin);
	const old: Code = {
		contract: await import(join(first, "contract.ts")),
		dreams: await import(join(first, "dream", "store.ts")),
	};
	assert.equal("JobRequest" in old.contract, false);

	t = await testServer({ plugins: [plugin] }, context);
	const owner = await machineOwner(t, context);
	const by = { kind: "person", person: owner.person } as const;
	const asServer = <A>(act: (ctx: Call) => Promise<A>) => t!.host.root(act, context);
	const asOwner = async <A>(act: (ctx: Call) => Promise<A>) => (await t!.client(owner, context)).root(act, context);
	const botsIn = async (workspace: WorkspaceId, ctx: Call) => {
		const { list } = await ctx.get(ThingsList, { workspace, kind: now.BotKind.name, from: "" });
		return (await until(list, () => true, ctx)).rows.map((row) => idOf(now.BotKind, row)!);
	};

	const pi = await asServer(async (ctx) => (await ctx.get(Things, {})).pi({}, ctx));
	const settings = await asServer(async (ctx) =>
		until((await ctx.get(OneThing, { kind: now.SettingsKind.name })).thing, (id) => id !== "", ctx),
	);
	const projects: { project: WorkspaceId; bot: now.BotId; session: SessionId }[] = [];
	const make = (workspace: WorkspaceId, name: string) =>
		asServer(async (ctx) => {
			const args = { workspace, name, input: {}, by };
			return sessionOf((await makeWorkspace(await ctx.get(Things, {}), SessionWorkspace, args, ctx)).workspace);
		});
	const { BotKind, CoordinatorKind, SettingsKind } = old.contract;
	for (let at = 0; at < 6; at++) {
		const path = join(t.home, `app-${at}`);
		await mkdir(path);
		const project = await asServer(async (ctx) => {
			const machine = await until(
				(await ctx.get(OneThing, { kind: ThisDevice.name })).thing,
				(id) => id !== "",
				ctx,
			);
			const input = { machine, folder: path as FolderPath } as never;
			const args = { workspace: pi, name: `App ${at}`, input, by };
			return (await makeWorkspace(await ctx.get(Things, {}), Project, args, ctx)).workspace;
		});
		const bot = await asServer(async (ctx) => {
			const { list } = await ctx.get(ThingsList, { workspace: project, kind: BotKind.name, from: "" });
			const { rows } = await until(list, (one) => one.rows.length > 0, within("the bot", ctx));
			return idOf(BotKind, rows[0]!)!;
		});
		projects.push({ project, bot, session: await make(project, `Session ${at}`) });
	}
	// One whose bot a person deleted: it gets no new one.
	const lone = projects.pop()!;
	await asServer(async (ctx) => (await ctx.get(Things, {})).remove({ thing: lone.bot as never }, ctx));

	const boss = await make(pi, "Boss");
	const coordinator = await asServer(async (ctx) => {
		const args = { workspace: pi, name: "Goat", input: { role: "Herds." }, by };
		return (await makeThing(await ctx.get(Things, {}), CoordinatorKind, args, ctx)).thing;
	});
	const fact = (text: string) => ({ section: "facts", text, confidence: "high" }) as const;
	await asOwner(async (ctx) => {
		for (const [at, { project, bot, session }] of projects.entries()) {
			const edit = withTicks(await ctx.get(BotKind.contract, { workspace: project, thing: bot }), "edit")!;
			await edit.editProfile({ rev: 0, name: `Bot ${at}`, role: `Role ${at}`, soul: "Terse." }, ctx);
			await edit.changeMemory({ add: [fact(`Fact ${at}`), fact("Wrong.")], note: "First." }, ctx);
			const wrong = (await until(edit.memory, ({ entries }) => entries.length === 2, ctx)).entries[1]!;
			await edit.changeMemory({ remove: [{ id: wrong.id, rev: wrong.rev }] }, ctx);
			const words = { name: "Reviewer", icon: "shield", color: "#6366f1", instruction: "Ask.", prompt: "Review." };
			await edit.setRole({ session, ...words } as never, ctx);
			if (at === 4) await edit.pause({ paused: true }, ctx);
		}
		const goat = withTicks(await ctx.get(CoordinatorKind.contract, { workspace: pi, thing: coordinator }), "edit")!;
		await goat.takeOn({ session: boss }, ctx);
		await goat.changeMemory({ add: [fact("App 0 comes first.")] }, ctx);
		const held = await ctx.get(SettingsKind.contract, { workspace: pi, thing: settings as never });
		await withTicks(held, "edit")!.set({ dream: { everyHours: 48 }, archive: { on: true, idleHours: 100 } }, ctx);
	});
	const dreamt = projects[0]!;
	const thing = dreamt.bot as never;
	await asServer(async (ctx) => {
		const store = await ctx.get(old.dreams.DreamStore, {});
		await store.start({ thing, by }, ctx);
		const { id } = (await store.rows.of.page({ thing }, 1, ctx)).items[0]!.open!;
		const sessions = [dreamt.session];
		const read = [{ session: dreamt.session, entry: 7, at: 5 as EpochMs }];
		await store.finish({ thing, id, sessions, tokens: 12, error: "", read }, ctx);
		await store.archiving({ session: dreamt.session, touchedAt: 123 as EpochMs }, ctx);
	});

	/** All that is stored, as `code` reads it. */
	const all = (code: Code) =>
		asOwner(async (ctx) => {
			const bots = [];
			for (const { project, bot } of projects) {
				const one = withTicks(
					await ctx.get(code.contract.BotKind.contract, { workspace: project, thing: bot }),
					"edit",
				)!;
				bots.push({
					...{ name: one.name.value, profile: one.profile.value, paused: one.paused.value },
					...{ memory: one.memory.value, changes: await one.memoryChanges({}, ctx) },
					...{ dreams: one.dreams.value, roles: await until(one.roles, (roles) => roles.length > 0, ctx) },
				});
			}
			const at = { workspace: pi, thing: coordinator };
			const goat = withTicks(await ctx.get(code.contract.CoordinatorKind.contract, at), "edit")!;
			const held = await ctx.get(code.contract.SettingsKind.contract, { workspace: pi, thing: settings as never });
			const stored = await asServer(async (own) => {
				const store = await own.get(code.dreams.DreamStore, {});
				const rows = (await store.rows.of.page({ thing }, 1, own)).items;
				return { rows, archivedAt: await store.archivedAt({ session: dreamt.session }, own) };
			});
			const value = {
				bots,
				goat: {
					...{ name: goat.name.value, profile: goat.profile.value, memory: goat.memory.value },
					...{ changes: await goat.memoryChanges({}, ctx), sessions: goat.sessions.value },
				},
				settings: withTicks(held, "edit")!.settings.value,
				stored,
			};
			return JSON.parse(JSON.stringify(value)) as typeof value;
		});

	await assert.rejects(
		asOwner((ctx) => ctx.get(now.JobsForMe, {})),
		"this server runs the code of 0.1.0",
	);
	const before = await all(old);
	assert.deepEqual(
		before.bots.map(({ name, profile, paused, memory, changes, roles }) => [
			...[name, profile.role, paused, memory.entries.length, changes.length, roles.length],
		]),
		[0, 1, 2, 3, 4].map((at) => [`Bot ${at}`, `Role ${at}`, at === 4, 1, 2, 1]),
	);
	assert.deepEqual(before.goat.sessions, [boss]);
	assert.deepEqual([before.settings.dream.everyHours, before.settings.archive.idleHours], [48, 100]);
	assert.deepEqual([before.stored.rows[0]!.runs[0]!.tokens, before.stored.archivedAt], [12, 123]);

	await rm(plugin);
	await symlink(ROOT, plugin);
	t = await t.restart(context);
	const { looks, retries, voice, quietJobs, freeHand } = now.FIRST_SETTINGS;
	const settingsNow = { ...before.settings, looks, retries, voice, quietJobs, freeHand };
	// Only their words were changed, which 0.1.0 noted as edited too: nobody picked their look.
	const bots = before.bots.map((one) => ({ ...one, profile: { ...one.profile, edited: false } }));
	assert.deepEqual(await all({ contract: now, dreams: nowDreams }), { ...before, bots, settings: settingsNow });
	await asOwner(async (ctx) => {
		const { project, bot } = projects[0]!;
		const held = await ctx.get(now.BotKind.contract, { workspace: project, thing: bot });
		const edit = withTicks(held, "edit")!;
		assert.deepEqual(edit.jobSettings.value, now.FIRST_JOB_SETTINGS);
		assert.deepEqual(withTicks(held, "follow")!.jobs.value, []);
		await edit.undoMemory({ change: before.bots[0]!.changes[0]!.id }, ctx);
		await until(edit.memory, ({ entries }) => entries.length === 2, within("the undo of an old change", ctx));
	});
	await sleep(1_000);
	assert.deepEqual(await asServer((ctx) => botsIn(lone.project, ctx)), []);
});
