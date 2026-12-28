// Back to the released 0.9.0 and here again, on one server's data, with a calendar connected, sessions that carry its mark, a
// wait and a reminder. So nothing stored that 0.9.0 has may get a higher version: what is new is stored apart. Needs git and
// the whole history. The calendar is a stand-in's.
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
	type EpochMs,
	type FolderPath,
	idOf,
	type PiRoamPrincipal,
	type SessionId,
	sessionOf,
	ThingsList,
	until,
	Workspace,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { FileVaultKind } from "@earendil-works/pi-roam/v1/secrets";
import { makeThing, makeWorkspace, OneThing, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	ids,
	owner as machineOwner,
	TEST_MODEL_PROVIDER,
	testModelProvider,
	testServer,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import { CalendarLink, CalendarReader } from "../calendar/contract.ts";
import { markOf, note } from "../calendar/mark.ts";
import { event, google } from "../calendar/test/google.ts";
import { LINK } from "../calendar/test/link.ts";
import * as now from "../contract.ts";
import * as nowJobs from "../jobs/store.ts";
import * as nowRemind from "../remind/store.ts";
import { followWaits } from "../waits/follow.ts";
import * as nowWaits from "../waits/store.ts";

type Call = Ctx<PiRoamPrincipal>;
type Code = { contract: typeof now; jobs: typeof nowJobs; remind: typeof nowRemind; waits: typeof nowWaits };
const HERE: Code = { contract: now, jobs: nowJobs, remind: nowRemind, waits: nowWaits };
const RELEASED = "dcb185b";
const ROOT = fileURLToPath(new URL("../", import.meta.url));
const HOUR = 3_600_000;
const plain = <T>(value: T): T => JSON.parse(JSON.stringify(value));

it(
	"lets 0.9.0 open the data again, and keeps the calendar and every mark for the way back",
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
			remind: await import(join(before, "remind", "store.ts")),
			waits: await import(join(before, "waits", "store.ts")),
		};
		const calendar = await google();
		test.after(() => calendar.close());
		calendar.has(...event("a", "Dentist", 0));
		await symlink(ROOT, plugin);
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
		const one = async (kind: typeof ThisDevice.name, ctx: Call) =>
			until((await ctx.get(OneThing, { kind })).thing, (id) => id !== "", within(kind, ctx));
		const pi = await asServer(async (ctx) => (await ctx.get(Things, {})).pi({}, ctx));
		const script = Array(12).fill("Noted.");
		const provider = await testModelProvider(t, { workspace: pi, by: owner, script }, context);
		const { project, bot, coordinator, boss, next, light } = await asServer(async (ctx) => {
			await one(FileVaultKind.name, ctx);
			const things = await ctx.get(Things, {});
			const input = { machine: await one(ThisDevice.name, ctx), folder: path as FolderPath } as never;
			const project = (await makeWorkspace(things, Project, { workspace: pi, name: "App", input, by }, ctx))
				.workspace;
			const { list } = await ctx.get(ThingsList, { workspace: project, kind: now.BotKind.name, from: "" });
			const { rows } = await until(list, (all) => all.rows.length > 0, within("the bot", ctx));
			const goat = { workspace: pi, name: "Goat", input: {}, by };
			const model = { model: { provider, model: ids.model("faux-1"), thinking: "off" } } as const;
			const sessionIn = async (name: string) => {
				const made = { workspace: pi, name, input: model, by };
				return sessionOf((await makeWorkspace(things, SessionWorkspace, made, ctx)).workspace);
			};
			// Quiet hours would keep the wake back.
			const at = { workspace: pi, thing: (await one(now.SettingsKind.name, ctx)) as never };
			const settings = withTicks(await ctx.get(now.SettingsKind.contract, at), "edit")!;
			await settings.set({ looks: { quietFrom: 0, quietTo: 0 } }, ctx);
			return {
				...{ project, bot: idOf(now.BotKind, rows[0]!)! },
				coordinator: (await makeThing(things, now.CoordinatorKind, goat, ctx)).thing,
				...{ boss: await sessionIn("Boss"), next: await sessionIn("Next"), light: await sessionIn("Light") },
			};
		});
		const goatOf = async (code: Code, ctx: Call) =>
			withTicks(
				await ctx.get(code.contract.CoordinatorKind.contract, { workspace: pi, thing: coordinator }),
				"edit",
			)!;
		const read = (session: SessionId) =>
			t.host.root(
				async (ctx) => (await ctx.get(CalendarReader, {})).read({ persons: [owner.person] }, ctx),
				context,
				{
					principal: { kind: "worker", session },
				},
			);
		const marks = () =>
			asServer(async (ctx) => [await markOf(boss, ctx), await markOf(next, ctx), await markOf(light, ctx)]);

		// One that read the calendar asked for a job and waits for it. It is deleted, and another holds the coordinator.
		await asOwner(async (ctx) => {
			await (await goatOf(HERE, ctx)).takeOn({ session: boss }, ctx);
			await (await ctx.get(CalendarLink, { coordinator })).connect({ link: LINK }, ctx);
		});
		assert.equal((await read(boss)).events[0]!.title, "Dentist");
		const job = await asServer(async (ctx) => {
			await note(light, "light", ctx);
			const store = await ctx.get(nowJobs.JobStore, {});
			const names = { projectName: "App", coordinatorName: "Goat", title: "Fix the cart" };
			const asked = { bot, project, coordinator, asker: boss, ...names, goal: "Make it right.", doneWhen: "It is." };
			const { id } = await store.ask({ job: asked, state: "opening", max: 9 }, ctx);
			const to = { state: "failed", why: "run-failed", detail: "No model." } as const;
			await store.step({ id, from: ["opening"], to }, ctx);
			const madeAt = Date.now() as EpochMs;
			const until = (madeAt + HOUR) as EpochMs;
			const what = { what: "job", ref: id, title: names.title, url: "" } as const;
			const wait = { coordinator, asker: boss, project, projectName: "App", ...what, madeAt, until, due: until };
			await (await ctx.get(nowWaits.WaitStore, {})).add(wait, ctx);
			await (await ctx.get(nowRemind.RemindStore, {})).set({ person: owner.person, hours: 24 }, ctx);
			return id;
		});
		await asOwner(async (ctx) => {
			await (await goatOf(HERE, ctx)).letGo({ session: boss }, ctx);
			const above = withTicks(await ctx.get(Workspace, { workspace: pi }), "move")!;
			await above.removeWorkspace({ workspace: boss as unknown as WorkspaceId }, ctx);
			await (await goatOf(HERE, ctx)).takeOn({ session: next }, ctx);
		});

		/** What both versions store, as `code` reads it. */
		const known = (code: Code) =>
			asServer(async (ctx) => {
				const goat = await goatOf(code, ctx);
				const sessions = await until(goat.sessions, (all) => all.length === 1, within("the session", ctx));
				const { waits } = await ctx.get(code.waits.WaitStore, {});
				const { who } = await ctx.get(code.remind.RemindStore, {});
				const { jobs } = await ctx.get(code.jobs.JobStore, {});
				return plain({
					...{ sessions, memory: goat.memory.value },
					jobs: (await jobs.one.page({ id: job }, 1, ctx)).items,
					waits: (await waits.of.page({ coordinator }, 9, ctx)).items,
					hours: (await who.of.page({ person: owner.person }, 1, ctx)).items[0]!.hours,
				});
			});
		const first = await known(HERE);
		assert.deepEqual([first.jobs.length, first.waits.length, first.hours], [1, 1, 24]);
		assert.deepEqual(await marks(), ["full", null, "light"]);
		assert.deepEqual(t.errors, []);

		await run(before);
		assert.deepEqual(await known(old), first);
		await asOwner(async (ctx) => {
			const fact = { section: "facts", text: "The cart is fast.", confidence: "high" } as const;
			await (await goatOf(old, ctx)).changeMemory({ add: [fact] }, ctx);
			const its = await ctx.get(old.contract.BotKind.contract, { workspace: project, thing: bot });
			await withTicks(its, "edit")!.closeJob({ job, outcome: "dropped" }, ctx);
		});
		const second = await known(old);
		assert.deepEqual([second.memory.entries.length, second.jobs[0]!.state], [1, "closed"]);
		assert.deepEqual(t.errors, []);

		await run(ROOT);
		assert.deepEqual(await known(HERE), second);
		assert.deepEqual(await marks(), ["full", null, "light"]);
		await asServer((ctx) => followWaits(Date.now() + 2 * HOUR, ctx));
		assert.deepEqual(
			(await known(HERE)).waits.map(({ state, how, told }) => [state, how, told]),
			[["met", "dropped", true]],
		);
		assert.deepEqual(await marks(), ["full", "full", "light"], "the wake carries the mark of the one that asked");
		const asked = calendar.asked.length;
		assert.equal((await read(next)).events[0]!.title, "Dentist", "the link is still in Pi's Secrets");
		assert.equal(calendar.asked.length, asked + 1);
		assert.deepEqual(t.errors, []);
	},
);
