// Back to the released 0.6.0 and here again, on one server's data with everything on that is new here: a brief, notices, "Stop
// all work", an arranged rail and Hex. The older code reads all it knows as it was, and what is new counts again on the way
// back. Needs git and the whole history.
// Older versions than that one can't open the job store: 0.6.0 raised the table of the jobs from version 2 to 3, and a table
// newer than the code is refused. So no table 0.6.0 knows may be raised here: what is new is stored apart.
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
	type RequestId,
	sessionOf,
	ThingsList,
	until,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { MyPreferences } from "@earendil-works/pi-roam/v1/preferences";
import { makeThing, makeWorkspace, OneThing, Things } from "@earendil-works/pi-roam/v1/server";
import { SignIns } from "@earendil-works/pi-roam/v1/server/sign-in";
import { AgentConversation, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { owner as machineOwner, testServer, within } from "@earendil-works/pi-roam/v1/testing";
import { AboutMe } from "../about/contract.ts";
import { briefOf, coordinatorAt, giveBriefs } from "../brief/brief.ts";
import { type Brief, BriefEntry } from "../brief/contract.ts";
import { BriefStore, storedOf } from "../brief/store.ts";
import { dayAt } from "../brief/time.ts";
import * as now from "../contract.ts";
import { rowNow } from "../dream/places.ts";
import * as nowJobs from "../jobs/store.ts";
import * as nowLooks from "../looks/store.ts";
import { coordinatorSessions, waitingFor } from "../notices/matters.ts";
import { NoticeStore } from "../notices/store.ts";
import { type Arrangement, RailArrangement } from "../rail/contract.ts";
import { StopAll } from "../stopall/contract.ts";
import { hasEnded, stopNow } from "../stopall/store.ts";
import { HearingStore } from "../voice/store.ts";

type Call = Ctx<PiRoamPrincipal>;
type Code = { contract: typeof now; jobs: typeof nowJobs; looks: typeof nowLooks };
const HERE: Code = { contract: now, jobs: nowJobs, looks: nowLooks };
const RELEASED = "01995fe";
/** What ran before a text could be forgotten for good. */
const LIVE = "7f0697b";
const ROOT = fileURLToPath(new URL("../", import.meta.url));
const DAY = 86_400_000;
const LOOK = { color: "#e44f67", shape: "heart", expression: "happy", motion: "calm" } as const;
const ROLE = { name: "Reviewer", icon: "shield", color: "#2f6dcc", instruction: "Ask it.", prompt: "Review." } as const;
const plain = <T>(value: T): T => JSON.parse(JSON.stringify(value));

it("lets 0.6.0 go on after a return, and has its own again after that", { timeout: 170_000 }, async (test) => {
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
		looks: await import(join(before, "looks", "store.ts")),
	};
	const use = async (code: string) => {
		await rm(plugin, { force: true });
		await symlink(code, plugin);
	};

	await use(ROOT);
	let t = await testServer({ plugins: [plugin] }, context);
	test.after(() => t.close(context));
	const owner = await machineOwner(t, context);
	const by = { kind: "person", person: owner.person } as const;
	const asServer = <A>(act: (ctx: Call) => Promise<A>): Promise<A> => t.host.root(act, context);
	const asOwner = async <A>(act: (ctx: Call) => Promise<A>) => (await t.client(owner, context)).root(act, context);
	const path = join(t.home, "app");
	await mkdir(path);
	const { pi, project, bot, coordinator, chat, session } = await asServer(async (ctx) => {
		const things = await ctx.get(Things, {});
		const pi = await things.pi({}, ctx);
		const one = async (kind: typeof ThisDevice.name) =>
			until((await ctx.get(OneThing, { kind })).thing, (id) => id !== "", ctx);
		const input = { machine: await one(ThisDevice.name), folder: path as FolderPath } as never;
		const project = (await makeWorkspace(things, Project, { workspace: pi, name: "App", input, by }, ctx)).workspace;
		const { list } = await ctx.get(ThingsList, { workspace: project, kind: now.BotKind.name, from: "" });
		const { rows } = await until(list, (now) => now.rows.length > 0, within("the bot", ctx));
		const goat = { workspace: pi, name: "Goat", input: { look: { ...LOOK, shape: "star" as const } }, by };
		const sessionIn = async (workspace: WorkspaceId, name: string) =>
			sessionOf((await makeWorkspace(things, SessionWorkspace, { workspace, name, input: {}, by }, ctx)).workspace);
		return {
			...{ pi, project, bot: idOf(now.BotKind, rows[0]!)! },
			coordinator: (await makeThing(things, now.CoordinatorKind, goat, ctx)).thing,
			...{ chat: await sessionIn(pi, "Goat's"), session: await sessionIn(project, "Fix the cart") },
		};
	});
	const atBot = { workspace: project, thing: bot };
	const atGoat = { workspace: pi, thing: coordinator };
	const botOf = async (code: Code, ctx: Call) =>
		withTicks(await ctx.get(code.contract.BotKind.contract, atBot), "edit")!;
	const goatOf = async (code: Code, ctx: Call) =>
		withTicks(await ctx.get(code.contract.CoordinatorKind.contract, atGoat), "edit")!;

	// What 0.6.0 knows too, with looks that hold one change, took one into a wake and asked about one.
	const at = Date.now() as EpochMs;
	const fact = (text: string): now.MemoryEdit => ({ add: [{ section: "facts", text, confidence: "high" }] });
	await asOwner(async (ctx) => {
		const [mara, goat] = [await botOf(HERE, ctx), await goatOf(HERE, ctx)];
		await mara.editProfile({ rev: 0, name: "Mara", role: "Keeper", look: LOOK }, ctx);
		await mara.changeMemory(fact("Prices are in cents."), ctx);
		await mara.setRole({ session, ...ROLE }, ctx);
		await goat.takeOn({ session: chat }, ctx);
		await goat.changeMemory(fact("Ask Mara first."), ctx);
	});
	const saw = (items: { item: string; worth: boolean }[], code = HERE) =>
		asServer(async (ctx) => {
			const seen = items.map(({ item, worth }) => ({ item, print: "1", url: "", says: { worth, text: item } }));
			const of = { coordinator, project, name: "App", at, broken: "", everyMs: 60_000 };
			await (await ctx.get(code.looks.LookStore, {})).saw({ ...of, seen: [{ part: "git", seen }] }, ctx);
		});
	const [told, woke, held] = [
		{ item: "told", worth: false },
		{ item: "woke", worth: true },
		{ item: "held", worth: false },
	];
	await asServer(async (ctx) => {
		const looks = await ctx.get(nowLooks.LookStore, {});
		// Just looked: the server's own look waits.
		await looks.round({ coordinator, round: { at, next: null, summary: at } }, ctx);
	});
	await saw([]);
	await saw([told, woke]);
	const jobs = await asServer(async (ctx) => {
		const looks = await ctx.get(nowLooks.LookStore, {});
		const wake = { coordinator, at, session: chat, projects: [project], all: false };
		const { rev } = (await looks.wake(wake, ctx))!;
		await looks.told({ coordinator, rev }, ctx);
		const asked = {
			state: "answered",
			asker: chat,
			askedAt: at,
			what: "Go on?",
			request: "r1" as RequestId,
		} as const;
		await looks.asked({ coordinator, matter: "woke", times: 1, about: at, ...asked }, ctx);
		const settings = await until(
			(await ctx.get(OneThing, { kind: now.SettingsKind.name })).thing,
			(id) => id !== "",
			ctx,
		);
		const edit = withTicks(
			await ctx.get(now.SettingsKind.contract, { workspace: pi, thing: settings as never }),
			"edit",
		)!;
		await edit.set({ looks: { on: true } }, ctx);
		const store = await ctx.get(nowJobs.JobStore, {});
		const add = async (title: string, to: nowJobs.Step) => {
			const of = { bot, project, projectName: "App", coordinator, coordinatorName: "Goat", asker: chat, title };
			const job = { ...of, goal: "Make it right.", doneWhen: "The tests pass." };
			const { id } = await store.ask({ job, state: "opening" }, ctx);
			await store.step({ id, from: ["opening"], to }, ctx);
			return id;
		};
		return [
			await add("Failed", { state: "failed", why: "run-failed", detail: "No model." }),
			await add("Done", { state: "closed", closed: { outcome: "accepted", by, note: "Good." } }),
			await add("Stopped", { state: "running", session }),
		];
	});

	// All that is new: a brief given today, a device with notices, Hex, the rail's order, and then the stop.
	const briefs = () =>
		asServer(async (ctx) => {
			const conversation = (await rowNow(chat, ctx))!.summary!.main!;
			const its = withTicks(await ctx.get(AgentConversation, { session: chat, conversation }), "read")!;
			const { items } = await its.entries({ order: "ascending", limit: 100 } as never, ctx);
			return (items as { kind: string }[]).filter(({ kind }) => kind === BriefEntry.kind).length;
		});
	const arranged: Arrangement = {
		pinned: [{ coordinator }],
		sections: [{ id: "one", name: "Work", folded: true, bots: [{ bot, project }] }],
		rest: [],
	};
	const mine = { key: RailArrangement.name };
	await asServer(async (ctx) => {
		const row = { coordinator, person: owner.person, on: true, minute: 0, zone: "UTC", language: "vi" } as const;
		const last = { day: dayAt(at - DAY, "UTC"), since: (at - DAY) as EpochMs, last: null, broken: "", pending: null };
		await (await ctx.get(BriefStore, {})).put({ ...row, ...last }, ctx);
		await giveBriefs(at, t.host, ctx);
		await (await ctx.get(HearingStore, {})).setHex({ hex: true }, ctx);
		const who = { ...{ person: owner.person, name: owner.name }, provider: "test", subject: "owner", label: "test" };
		const { signIn } = await (await ctx.get(SignIns, {})).issue({ ...who, kind: "browser" }, ctx);
		const notices = await ctx.get(NoticeStore, {});
		await notices.setKey({ thing: coordinator, token: "a token", publicKey: "a key" }, ctx);
		// No push service has this address, so nothing can be sent there.
		const device = { endpoint: "https://push.invalid/1", p256dh: "p", auth: "a", name: "Phone", contact: "" };
		await notices.add({ ...device, person: owner.person, signIn }, ctx);
		await notices.showDetails({ person: owner.person, details: true }, ctx);
		await notices.tell({ person: owner.person, keys: ["told"], at, sent: true }, ctx);
	});
	assert.equal(await briefs(), 1);
	await saw([told, woke, held]);
	await asOwner(async (ctx) => {
		await (await ctx.get(MyPreferences, mine)).set({ version: 1, value: arranged }, ctx);
		await (await ctx.get(StopAll, {})).stop(ctx);
	});
	const stopped = async () => {
		const stop = await asServer(stopNow);
		return stop !== undefined && hasEnded(stop);
	};
	for (let tries = 0; !(await stopped()); tries++) {
		assert.ok(tries < 400, "it never ended");
		await new Promise((resolve) => setTimeout(resolve, 50));
	}

	/** What both versions store, as `code` reads it. */
	const known = (code: Code) =>
		asServer(async (ctx) => {
			const [its, goat] = [await botOf(code, ctx), await goatOf(code, ctx)];
			await until(its.roles, (roles) => roles.length === 1, within("the role", ctx));
			await until(goat.sessions, (sessions) => sessions.length === 1, within("the session", ctx));
			const store = await ctx.get(code.jobs.JobStore, {});
			const rows = [];
			for (const id of jobs) {
				const { state, why, detail, title, closed, stoppedBy, stopAt, session, report } = (
					await store.jobs.one.page({ id }, 1, ctx)
				).items[0]!;
				rows.push({ state, why, detail, title, closed, stoppedBy, stopAt, session, report });
			}
			const looks = await ctx.get(code.looks.LookStore, {});
			const own = { coordinator };
			const of = ({ name, profile, memory }: typeof its | typeof goat) => {
				const { look, role } = profile.value;
				return { name: name.value, role, look, memory: memory.value };
			};
			return plain({
				...{ bot: of(its), roles: its.roles.value, goat: of(goat), sessions: goat.sessions.value, jobs: rows },
				looks: (await looks.looks.of.page(own, 9, ctx)).items,
				wakes: (await looks.wakes.of.page(own, 9, ctx)).items,
				matters: (await looks.matters.of.page(own, 9, ctx)).items,
			});
		});
	/** What only this version stores. */
	const own = async () => {
		const kept = await asOwner(async (ctx) => (await ctx.get(MyPreferences, mine)).current.value.value);
		return asServer(async (ctx) => {
			const notices = await ctx.get(NoticeStore, {});
			const person = { person: owner.person };
			// When it last looked for programs moves on by itself.
			const { programsAt: _looked, ...stop } = (await stopNow(ctx))!;
			return plain({
				...{ kept, stop, brief: await storedOf(coordinator, ctx) },
				hex: await (await ctx.get(HearingStore, {})).hex({}, ctx),
				devices: (await notices.devices.of.page(person, 9, ctx)).items,
				details: (await notices.details.of.page(person, 9, ctx)).items,
				told: (await notices.told.of.page(person, 9, ctx)).items,
				key: await notices.key({}, ctx),
			});
		});
	};
	const pausedIn = (code: Code) =>
		asServer(async (ctx) => [(await botOf(code, ctx)).paused.value, (await goatOf(code, ctx)).paused.value]);
	const [both, news] = [await known(HERE), await own()];
	assert.deepEqual([both.bot.look, both.goat.look.shape], [LOOK, "star"]);
	assert.deepEqual(
		both.jobs.map(({ state }) => state),
		["failed", "closed", "stopped"],
	);
	assert.deepEqual(
		[both.looks[0]!.held.map(({ item }) => item), both.wakes.length, both.matters.length],
		[["held"], 1, 1],
	);
	assert.equal(news.brief!.day, dayAt(at, "UTC"));
	assert.deepEqual([news.kept, news.stop.lifted, news.hex], [arranged, false, true]);
	assert.deepEqual([news.devices.length, news.details, news.told.length], [1, [true], 1]);
	assert.deepEqual(await pausedIn(HERE), [true, true]);
	assert.deepEqual(t.errors, []);

	await use(before);
	t = await t.restart(context);
	const round = { ...LOOK, shape: "round" };
	const there = { ...both, bot: { ...both.bot, look: round }, goat: { ...both.goat, look: round } };
	assert.deepEqual(await known(old), there);
	assert.deepEqual(await pausedIn(old), [false, false], "it knows no hold");
	const cloud = { ...LOOK, shape: "cloud" } as const;
	await asOwner(async (ctx) => {
		const mara = await botOf(old, ctx);
		await mara.editProfile({ rev: 1, role: "Keeper of the shop" }, ctx);
		await mara.changeMemory(fact("The cart is fast."), ctx);
		await (await goatOf(old, ctx)).editProfile({ rev: 0, look: cloud }, ctx);
	});
	// Jobs opened there, where nothing holds: one is at work, one the same person stopped, one failed.
	const [works, halted, broke] = await asServer(async (ctx) => {
		const things = await ctx.get(Things, {});
		const store = await ctx.get(old.jobs.JobStore, {});
		const add = async (title: string, to: nowJobs.Step) => {
			const args = { workspace: project, name: title, input: {}, by };
			const session = sessionOf((await makeWorkspace(things, SessionWorkspace, args, ctx)).workspace);
			const of = { bot, project, projectName: "App", coordinator, coordinatorName: "Goat", asker: chat, title };
			const job = { ...of, goal: "Make it right.", doneWhen: "The tests pass." };
			const { id } = await store.ask({ job, state: "opening", max: 9 } as never, ctx);
			await store.step({ id, from: ["opening"], to: { ...to, session, openedAt: Date.now() as EpochMs } }, ctx);
			return id;
		};
		const stop = { why: "run-stopped", stoppedBy: owner.person, stopAt: Date.now() as EpochMs } as const;
		return [
			await add("Works there", { state: "running" }),
			await add("Halted there", { state: "stopped", ...stop }),
			await add("Broke there", { state: "failed", why: "run-failed" }),
		] as const;
	});
	const changed = await known(old);
	assert.equal(changed.bot.memory.entries.length, 2);
	assert.deepEqual(t.errors, []);

	await use(ROOT);
	t = await t.restart(context);
	assert.deepEqual(await known(HERE), { ...changed, bot: { ...changed.bot, look: LOOK } });
	assert.deepEqual(await own(), news);
	assert.deepEqual(await pausedIn(HERE), [true, true]);
	await asServer((ctx) => giveBriefs(at, t.host, ctx));
	assert.equal(await briefs(), 1, "today's isn't given twice");

	// The hold counts again, and what is told of the jobs opened there is true.
	const next = await asServer(async (ctx) => {
		const its = (await coordinatorAt(coordinator, ctx))!;
		const about = { person: owner.person, zone: "UTC", language: "en", since: at, session: chat, last: at } as const;
		return (await briefOf(its, { ...about, until: Date.now() }, t.host, ctx)).brief as Brief;
	});
	assert.deepEqual(
		next.stopped?.jobs.map(({ title }) => title),
		["Stopped"],
	);
	assert.deepEqual(
		next.needs
			.filter(({ request }) => request === null)
			.map(({ title, state }) => [title, state])
			.sort(),
		[
			["Broke there", "failed"],
			["Failed", "failed"],
			["Halted there", "stopped"],
		],
	);
	assert.deepEqual(next.working, [{ title: "Works there", project: "App" }]);
	const page = await asOwner(async (ctx) =>
		until((await ctx.get(StopAll, {})).now, (one) => one !== null, within("the stop", ctx)),
	);
	assert.deepEqual([page!.others.map(({ title }) => title), page!.ending], [["Works there"], []]);
	const waits = await asServer(async (ctx) =>
		waitingFor(owner.person, await coordinatorSessions(t.host, ctx), t.host, ctx),
	);
	const isTold = (id: string) => waits.some(({ keys }) => keys.some((key) => key.includes(id)));
	assert.deepEqual([works, halted, broke, jobs[2]!].map(isTold), [false, false, true, false]);

	// Another shape takes the drawn one's place for good.
	const edit = (rev: number, look: now.Look) =>
		asOwner(async (ctx) => (await botOf(HERE, ctx)).editProfile({ rev, look }, ctx));
	await edit(2, cloud);
	await edit(3, { ...cloud, shape: "round" });
	assert.deepEqual((await known(HERE)).bot.look, round);
	assert.deepEqual(t.errors, []);
});

it(
	"lets the version before open memories in which a text was forgotten for good, and undo there",
	{ timeout: 110_000 },
	async (test) => {
		const folder = await mkdtemp(join(tmpdir(), "bots-forgot-"));
		test.after(() => rm(folder, { recursive: true, force: true }));
		const [before, plugin, tar] = [join(folder, "before"), join(folder, "bots-roam"), join(folder, "before.tar")];
		await mkdir(before);
		execFileSync("git", ["archive", "-o", tar, LIVE], { cwd: ROOT });
		execFileSync("tar", ["-xf", tar, "-C", before]);
		await symlink(join(ROOT, "node_modules"), join(before, "node_modules"));
		const old = {
			contract: (await import(join(before, "contract.ts"))) as typeof now,
			AboutMe: ((await import(join(before, "about", "contract.ts"))) as { AboutMe: typeof AboutMe }).AboutMe,
		};
		const here = { contract: now, AboutMe };
		const use = async (code: string) => {
			await rm(plugin, { force: true });
			await symlink(code, plugin);
		};
		await use(ROOT);
		let t = await testServer({ plugins: [plugin] }, context);
		test.after(() => t.close(context));
		const owner = await machineOwner(t, context);
		const asOwner = async <A>(act: (ctx: Call) => Promise<A>) => (await t.client(owner, context)).root(act, context);
		const by = { kind: "person", person: owner.person } as const;
		const goat = await t.host.root(async (ctx) => {
			const things = await ctx.get(Things, {});
			const pi = await things.pi({}, ctx);
			const { thing } = await makeThing(
				things,
				now.CoordinatorKind,
				{ workspace: pi, name: "Goat", input: {}, by },
				ctx,
			);
			return { workspace: pi, thing };
		}, context);
		/** The coordinator's memory and the one about the person, as `code` has them. */
		const memories = async ({ contract, AboutMe }: typeof here, ctx: Call) => [
			withTicks(await ctx.get(contract.CoordinatorKind.contract, goat), "edit")!,
			await ctx.get(AboutMe, {}),
		];
		const read = (code: typeof here) =>
			asOwner(async (ctx) =>
				Promise.all(
					(await memories(code, ctx)).map(async (one) =>
						plain({ memory: one.memory.value, changes: await one.memoryChanges({}, ctx) }),
					),
				),
			);
		const fact = (text: string) => ({ section: "facts", text, confidence: "high" }) as const;
		const WORD = "Ann lives in Hue.";
		await asOwner(async (ctx) => {
			for (const one of await memories(here, ctx)) {
				const { memory } = await one.changeMemory({ add: [fact(WORD), fact("Prices are in cents.")] }, ctx);
				const remove = memory.entries.map(({ id, rev }) => ({ id, rev }));
				const { change } = await one.changeMemory({ remove, note: WORD }, ctx);
				await (one as { forgetText: (at: now.KeptText, ctx: Call) => Promise<null> }).forgetText(
					{ change: change!, entry: remove[0]!.id, side: "removed" },
					ctx,
				);
			}
		});
		const kept = await read(here);
		assert.ok(!JSON.stringify(kept).includes(WORD));
		assert.deepEqual(
			kept.map(({ changes }) => changes.length),
			[2, 2],
		);

		await use(before);
		t = await t.restart(context);
		// It shows the mark that a text was forgotten as one more change, an empty one that can't be undone.
		const [marked, own] = await read(old);
		const [mark, ...others] = marked!.changes;
		assert.deepEqual([mark!.removed, mark!.added, mark!.note, mark!.undone], [[], [], "", true]);
		assert.deepEqual([{ ...marked!, changes: others }, own], kept, "all else as it was");
		await asOwner(async (ctx) => {
			for (const one of await memories(old, ctx)) {
				const last = (await one.memoryChanges({}, ctx)).find(({ undone }) => !undone);
				await one.undoMemory({ change: last!.id }, ctx);
				await one.changeMemory({ add: [fact("Written there.")] }, ctx);
			}
		});
		const changed = await read(old);
		for (const { memory } of changed)
			assert.deepEqual(memory.entries.map(({ text }) => text).sort(), ["Prices are in cents.", "Written there."]);
		assert.deepEqual(t.errors, []);

		await use(ROOT);
		t = await t.restart(context);
		const again = changed.map((one) => ({ ...one, changes: one.changes.filter(({ id }) => id !== mark!.id) }));
		assert.deepEqual(await read(here), again);
		assert.ok(!JSON.stringify(changed).includes(WORD), "it never came back");
		assert.deepEqual(t.errors, []);
	},
);
