// The kinds on a real test server, through a restart.
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { after, before, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	type EpochMs,
	epochNow,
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
import { makeThing, makeWorkspace, OneThing, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	owner as machineOwner,
	type PagePerson,
	person,
	type TestServer,
	testServer,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import { AboutMe } from "../about/contract.ts";
import {
	type BotId,
	BotKind,
	CoordinatorKind,
	FIRST_SETTINGS,
	JobsForMe,
	type Settings,
	SettingsKind,
} from "../contract.ts";
import { Talks, Today } from "../door/contract.ts";
import { DreamStore } from "../dream/store.ts";
import { JobStore } from "../jobs/store.ts";
import { BotsStore } from "../src/store.ts";
import { Voice } from "../voice/contract.ts";

type Call = Ctx<PiRoamPrincipal>;
const ROOT = fileURLToPath(new URL("../", import.meta.url));
const ROLE = {
	name: "Reviewer",
	icon: "shield",
	color: "#6366f1",
	instruction: "Ask Reviewer first.",
	prompt: "You review.",
} as const;

let t: TestServer;
let owner: PagePerson;
let pi: WorkspaceId;
let project: WorkspaceId;
let session: SessionId;
let other: SessionId;

const asOwner = async <A>(act: (ctx: Call) => Promise<A>): Promise<A> =>
	(await t.client(owner, context)).root(act, context);

before(async () => {
	t = await testServer({ plugins: [ROOT] }, context);
	owner = await machineOwner(t, context);
	const folder = join(t.home, "app");
	await mkdir(folder);
	const by = { kind: "person", person: owner.person } as const;
	await t.host.root(async (ctx) => {
		const things = await ctx.get(Things, {});
		pi = await things.pi({}, ctx);
		const machine = await until((await ctx.get(OneThing, { kind: ThisDevice.name })).thing, (id) => id !== "", ctx);
		const input = { machine, folder: folder as FolderPath } as never;
		project = (await makeWorkspace(things, Project, { workspace: pi, name: "App", input, by }, ctx)).workspace;
		const make = async (workspace: WorkspaceId, name: string) =>
			sessionOf((await makeWorkspace(things, SessionWorkspace, { workspace, name, input: {}, by }, ctx)).workspace);
		session = await make(project, "One");
		other = await make(project, "Two");
	}, context);
});
after(() => t?.close(context));

async function rowsOf(ctx: Call) {
	const things = await ctx.get(ThingsList, { workspace: project, kind: BotKind.name, from: "" });
	return (await until(things.list, ({ rows }) => rows.length > 0, within("the bot", ctx))).rows;
}

async function botOf(ctx: Call) {
	const [row] = await rowsOf(ctx);
	const thing: BotId = idOf(BotKind, row!)!;
	return ctx.get(BotKind.contract, { workspace: project, thing });
}

it("makes a project's bot, which a person edits at the revision they read", () =>
	asOwner(async (ctx) => {
		const edit = withTicks(await botOf(ctx), "edit")!;
		assert.equal(edit.name.value, "App");
		assert.equal(edit.profile.value.edited, false);
		await edit.editProfile({ rev: 0, name: "Ada", role: "Keeper of App", soul: "Terse." }, ctx);
		await until(edit.name, (name) => name === "Ada", within("the name", ctx));
		const { edited } = await until(edit.profile, ({ role }) => role === "Keeper of App", within("the role", ctx));
		assert.equal(edited, false, "nobody picked its look");
		await assert.rejects(edit.editProfile({ rev: 0, soul: "Chatty." }, ctx), /read it again/);
		await edit.pause({ paused: true }, ctx);
		await until(edit.paused, (paused) => paused, within("the pause", ctx));
	}));

it("gives a person the bot's jobs and their settings", () =>
	asOwner(async (ctx) => {
		const bot = await botOf(ctx);
		assert.deepEqual(withTicks(bot, "edit")!.jobSettings.value, { mode: "ask", max: 1 });
		assert.deepEqual(withTicks(bot, "follow")!.jobs.value, []);
		assert.equal(withTicks(bot, "follow")!.proposal.value, null);
		assert.deepEqual((await ctx.get(JobsForMe, {})).jobs.value, []);
	}));

it("keeps a memory people change and undo", () =>
	asOwner(async (ctx) => {
		const edit = withTicks(await botOf(ctx), "edit")!;
		const add = [{ section: "facts", text: "Tests need Node 26.", confidence: "high" }] as const;
		const { change, memory } = await edit.changeMemory({ add: [...add] }, ctx);
		assert.deepEqual(memory.entries[0]!.by, { kind: "person", person: owner.person });
		await until(edit.memory, ({ entries }) => entries.length === 1, within("the entry", ctx));
		await edit.changeMemory({ remove: memory.entries.map(({ id, rev }) => ({ id, rev })) }, ctx);
		const [last] = await edit.memoryChanges({}, ctx);
		await edit.undoMemory({ change: last!.id }, ctx);
		await until(edit.memory, ({ entries }) => entries.length === 1, within("the entry again", ctx));
		assert.notEqual(change, last!.id);
	}));

it("forgets a removed text for good, for who may edit the memory alone", async () => {
	const word = "Ann lives in Hue.";
	const change = await asOwner(async (ctx) => {
		const edit = withTicks(await botOf(ctx), "edit")!;
		const add = [{ section: "facts", text: word, confidence: "high" }] as const;
		const { memory } = await edit.changeMemory({ add: [...add], note: word }, ctx);
		const { id, rev } = memory.entries.find(({ text }) => text === word)!;
		const made = (await edit.memoryChanges({}, ctx))[0]!;
		const kept = { change: made.id, entry: id, side: "added" } as const;
		await assert.rejects(edit.forgetText(kept, ctx), /still in the memory/);
		await edit.changeMemory({ remove: [{ id, rev }] }, ctx);
		return kept;
	});
	const viewer = await person(t, { name: "Vera", in: [project], role: "viewer" }, context);
	await (await t.client(viewer, context)).root(async (ctx) => {
		const held = await botOf(ctx);
		assert.equal(withTicks(held, "edit"), undefined);
		await assert.rejects(async () =>
			(held as never as { forgetText: (...args: unknown[]) => unknown }).forgetText(change, ctx),
		);
		assert.ok(JSON.stringify(await withTicks(held, "read")!.memoryChanges({}, ctx)).includes(word));
	}, context);
	await asOwner(async (ctx) => {
		const edit = withTicks(await botOf(ctx), "edit")!;
		await edit.forgetText(change, ctx);
		const changes = await edit.memoryChanges({}, ctx);
		assert.ok(!JSON.stringify(changes).includes(word));
		assert.ok(changes.some(({ id }) => id === change.change));
	});
});

it("tells a person in plain words why the memory didn't change", () =>
	asOwner(async (ctx) => {
		const edit = withTicks(await botOf(ctx), "edit")!;
		const told = async (call: Promise<unknown>) => {
			const error = await call.then(
				() => assert.fail("not refused"),
				(refused: { details?: { message?: { key?: string } } }) => refused,
			);
			return error.details?.message?.key;
		};
		const { id, rev } = edit.memory.value.entries[0]!;
		const change = (await edit.memoryChanges({}, ctx)).find(({ undone }) => undone);
		const long = { section: "facts", text: "x".repeat(2_000), confidence: "high" } as const;
		const pin = { section: "facts", text: "The PIN is 4821.", confidence: "high" } as const;
		assert.deepEqual(
			[
				await told(edit.changeMemory({ remove: [{ id: "none", rev: 1 }] }, ctx)),
				await told(edit.changeMemory({ update: [{ id, rev: rev + 1 }] }, ctx)),
				await told(edit.changeMemory({ add: Array.from({ length: 13 }, () => long) }, ctx)),
				await told(edit.changeMemory({ add: [pin] }, ctx)),
				await told(edit.undoMemory({ change: "none" }, ctx)),
				await told(edit.undoMemory({ change: change!.id }, ctx)),
			],
			["entryGone", "entryChanged", "memoryFull", "secretCode", "changeGone", "changeUndone"],
		);
	}));

it("gives a session a role whose name is its alone in the project", () =>
	asOwner(async (ctx) => {
		const edit = withTicks(await botOf(ctx), "edit")!;
		const role = await edit.setRole({ session, ...ROLE }, ctx);
		await until(edit.roles, (roles) => roles.length === 1, within("the role", ctx));
		await assert.rejects(edit.setRole({ session: other, ...ROLE, name: "reviewer" }, ctx), /Reviewer already/);
		await assert.rejects(edit.setRole({ session, ...ROLE }, ctx), /changed since/);
		await edit.setRole({ session, rev: role.rev, ...ROLE, name: "Critic" }, ctx);
		await until(edit.roles, ([one]) => one?.name === "Critic", within("the new name", ctx));
		await assert.rejects(edit.setRole({ session: project as never, ...ROLE }, ctx), /no such session/);
		await assert.rejects(edit.setRole({ session: pi as never, ...ROLE }, ctx), /no such session/);
	}));

it("lets a session take on one coordinator at a time", async () => {
	const by = { kind: "person", person: owner.person } as const;
	const make = (name: string) =>
		t.host.root(
			async (ctx) =>
				(await makeThing(await ctx.get(Things, {}), CoordinatorKind, { workspace: pi, name, input: {}, by }, ctx))
					.thing,
			context,
		);
	const [ann, bob] = [await make("Ann"), await make("Bob")];
	await asOwner(async (ctx) => {
		const held = async (thing: typeof ann) =>
			withTicks(await ctx.get(CoordinatorKind.contract, { workspace: pi, thing }), "edit")!;
		const [first, second] = [await held(ann), await held(bob)];
		await first.takeOn({ session }, ctx);
		await until(first.sessions, (sessions) => sessions.join() === session, within("Ann's", ctx));
		await second.takeOn({ session }, ctx);
		await until(second.sessions, (sessions) => sessions.join() === session, within("Bob's", ctx));
		await until(first.sessions, (sessions) => sessions.length === 0, within("Ann let go", ctx));
	});
});

it("lets a Viewer read a bot, not change it, and nobody outside see it", async () => {
	const viewer = await person(t, { name: "Vic", in: [project], role: "viewer" }, context);
	const outsider = await person(t, { name: "Olaf" }, context);
	const as = async <A>(who: PagePerson, act: (ctx: Call) => Promise<A>) =>
		(await t.client(who, context)).root(act, context);
	await as(viewer, async (ctx) => {
		const ref = await botOf(ctx);
		assert.equal(withTicks(ref, "edit"), undefined);
		assert.equal(withTicks(ref, "work"), undefined);
		assert.equal(withTicks(ref, "read")!.memory.value.entries.length, 1);
	});
	const thing = await asOwner(async (ctx) => idOf(BotKind, (await rowsOf(ctx))[0]!)!);
	await assert.rejects(as(outsider, (ctx) => ctx.get(BotKind.contract, { workspace: project, thing })));
});

it("tells a person of a role only when they see its session", async () => {
	const viewer = await person(t, { name: "Val", in: [project], role: "viewer" }, context);
	const share = (on: boolean) =>
		asOwner(async (ctx) =>
			withTicks(await ctx.get(Workspace, { workspace: other as never }), "share")!.setPrivate(
				{ private: on } as never,
				ctx,
			),
		);
	await asOwner(async (ctx) => withTicks(await botOf(ctx), "edit")!.setRole({ session: other, ...ROLE }, ctx));
	const page = await t.client(viewer, context);
	const seen = (count: number) =>
		page.root(async (ctx) => {
			const { roles } = withTicks(await botOf(ctx), "read")!;
			await until(roles, ({ length }) => length === count, within(`${count} roles`, ctx));
		}, context);
	await seen(2);
	await share(true);
	await seen(1);
	await asOwner(async (ctx) => {
		const edit = withTicks(await botOf(ctx), "edit")!;
		assert.equal((await until(edit.roles, () => true, ctx)).length, 2, "the owner sees it");
		await edit.removeRole({ session: other }, ctx);
	});
	await share(false);
});

it("keeps an archived session in sight of who can open it, who can let it go", async () => {
	const by = { kind: "person", person: owner.person } as const;
	const asServer = <A>(act: (ctx: Call) => Promise<A>) => t.host.root(act, context);
	const bot = await asOwner(async (ctx) => idOf(BotKind, (await rowsOf(ctx))[0]!)!);
	const [old, secret, coordinator] = await asServer(async (ctx) => {
		const things = await ctx.get(Things, {});
		const make = async (name: string) =>
			sessionOf(
				(await makeWorkspace(things, SessionWorkspace, { workspace: project, name, input: {}, by }, ctx)).workspace,
			);
		const goat = { workspace: pi, name: "Goat", input: {}, by };
		return [
			await make("Old"),
			await make("Secret"),
			(await makeThing(things, CoordinatorKind, goat, ctx)).thing,
		] as const;
	});
	const goatOf = (ctx: Call) => ctx.get(CoordinatorKind.contract, { workspace: pi, thing: coordinator });
	await asOwner(async (ctx) => {
		for (const session of [old, secret]) await withTicks(await goatOf(ctx), "edit")!.takeOn({ session }, ctx);
		const secrets = withTicks(await ctx.get(Workspace, { workspace: secret }), "share")!;
		await secrets.setPrivate({ private: true } as never, ctx);
	});
	await asServer(async (ctx) => {
		const dreams = await ctx.get(DreamStore, {});
		await dreams.start({ thing: coordinator, by }, ctx);
		const { id } = (await dreams.rows.of.page({ thing: coordinator }, 1, ctx)).items[0]!.open!;
		await dreams.finish({ thing: coordinator, id, sessions: [old, secret], tokens: 1, error: "", read: [] }, ctx);
		const jobs = await ctx.get(JobStore, {});
		const text = { role: "", soul: "" };
		const said = { id: "p2", session: old, at: epochNow(), why: "", now: text, next: { ...text, soul: "Calm." } };
		const proposal = { ...said, request: null, state: "closed", by: null, note: "" } as const;
		await jobs.propose({ thing: bot, coordinator: false, name: "App", rev: 0, proposal }, ctx);
	});
	const seen = async (ctx: Call) => {
		const { sessions, dreams } = withTicks(await goatOf(ctx), "read")!;
		const { proposal } = withTicks(await ctx.get(BotKind.contract, { workspace: project, thing: bot }), "follow")!;
		const { runs } = await until(dreams, (now) => now.runs.length > 0, within("the dream", ctx));
		return [[...sessions.value].toSorted(), runs[0]!.sessions, proposal.value!.session];
	};
	const everything = [[old, secret].toSorted(), [old, secret], old];
	assert.deepEqual(await asOwner(seen), everything);
	await asOwner(async (ctx) => {
		const place = withTicks(await ctx.get(Workspace, { workspace: project }), "move")!;
		for (const workspace of [old, secret]) await place.archiveWorkspace({ workspace, archived: true }, ctx);
	});
	assert.deepEqual(await asOwner(seen), everything);
	const editor = await person(t, { name: "Enid", in: [pi], role: "editor" }, context);
	await (await t.client(editor, context)).root(async (ctx) => {
		assert.deepEqual(await seen(ctx), [[old], [old, ""], old]);
		const goat = withTicks(await goatOf(ctx), "edit")!;
		await assert.rejects(goat.letGo({ session: secret }, ctx), /no such session/);
		await goat.letGo({ session: old }, ctx);
	}, context);
	await asOwner(async (ctx) => {
		const { sessions } = withTicks(await goatOf(ctx), "read")!;
		await until(sessions, (now) => now.length === 1 && now[0] === secret, within("the first let go", ctx));
		await withTicks(await goatOf(ctx), "edit")!.letGo({ session: secret }, ctx);
		await until(sessions, (now) => now.length === 0, within("both let go", ctx));
	});
});

it("gives the id of a Private session to nobody who can't open it, and lets them change nothing of it", async () => {
	const by = { kind: "person", person: owner.person } as const;
	const asServer = <A>(act: (ctx: Call) => Promise<A>, principal?: PiRoamPrincipal) =>
		t.host.root(act, context, principal && { principal });
	const [hidden, coordinator] = await asServer(async (ctx) => {
		const things = await ctx.get(Things, {});
		const at = { workspace: project, name: "Hidden", input: {}, by };
		const made = await makeWorkspace(things, SessionWorkspace, at, ctx);
		const goat = { workspace: pi, name: "Goat", input: {}, by };
		return [sessionOf(made.workspace), (await makeThing(things, CoordinatorKind, goat, ctx)).thing] as const;
	});
	const bot = await asOwner(async (ctx) => idOf(BotKind, (await rowsOf(ctx))[0]!)!);
	const goatOf = (ctx: Call) => ctx.get(CoordinatorKind.contract, { workspace: pi, thing: coordinator });
	const botHere = (ctx: Call) => ctx.get(BotKind.contract, { workspace: project, thing: bot });
	await asOwner(async (ctx) => {
		await withTicks(await goatOf(ctx), "edit")!.takeOn({ session: hidden }, ctx);
		await withTicks(await goatOf(ctx), "edit")!.takeOn({ session: other }, ctx);
		await withTicks(await botHere(ctx), "edit")!.setRole({ session: hidden, ...ROLE, name: "Hider" }, ctx);
	});
	await asServer(
		async (ctx) => {
			const add = [{ section: "facts", text: "A hidden one wrote it.", confidence: "high" }] as const;
			const held = await ctx.get(BotKind.contract, { workspace: hidden, thing: bot });
			await withTicks(held, "work")!.changeMemory({ id: `${hidden}:t1`, add: [...add] }, ctx);
		},
		{ kind: "worker", session: hidden },
	);
	await asServer(async (ctx) => {
		const dreams = await ctx.get(DreamStore, {});
		await dreams.start({ thing: bot, by }, ctx);
		const { id } = (await dreams.rows.of.page({ thing: bot }, 1, ctx)).items[0]!.open!;
		await dreams.finish({ thing: bot, id, sessions: [hidden, other], tokens: 1, error: "", read: [] }, ctx);
		const jobs = await ctx.get(JobStore, {});
		const names = { projectName: "App", coordinatorName: "Goat", title: "Fix", goal: "Fix it.", doneWhen: "Fixed." };
		const job = { bot, project, coordinator, asker: hidden, ...names };
		const { id: made } = await jobs.ask({ job, state: "asked" }, ctx);
		const closed = { outcome: "dropped", by: { kind: "agent", session: hidden }, note: "" } as const;
		await jobs.step({ id: made, from: ["asked"], to: { state: "closed", session: hidden, closed } }, ctx);
		const text = { role: "", soul: "" };
		const said = { id: "p1", session: hidden, at: epochNow(), why: "", now: text, next: { ...text, soul: "Kind." } };
		const proposal = { ...said, request: null, state: "closed", by: null, note: "" } as const;
		await jobs.propose({ thing: bot, coordinator: false, name: "App", rev: 0, proposal }, ctx);
	});
	const all = async (ctx: Call) => {
		const goat = withTicks(await goatOf(ctx), "read")!;
		const its = withTicks(await botHere(ctx), "read")!;
		const follow = withTicks(await botHere(ctx), "follow")!;
		const one = (now: readonly unknown[]) => now.length > 0;
		await until(follow.jobs, one, within("the job", ctx));
		return {
			sessions: await until(goat.sessions, (now) => now.includes(other), within("the sessions", ctx)),
			memory: its.memory.value,
			changes: await its.memoryChanges({}, ctx),
			dreams: await until(its.dreams, ({ runs }) => runs.length > 0, within("the dream", ctx)),
			jobs: follow.jobs.value,
			proposal: follow.proposal.value,
			roles: its.roles.value,
		};
	};
	assert.ok((await asOwner(all)).sessions.includes(hidden));
	const share = (on: boolean) =>
		asOwner(async (ctx) =>
			withTicks(await ctx.get(Workspace, { workspace: hidden }), "share")!.setPrivate({ private: on } as never, ctx),
		);
	const editor = await person(t, { name: "Edda", in: [pi], role: "editor" }, context);
	const viewer = await person(t, { name: "Vera", in: [pi], role: "viewer" }, context);
	const as = async <A>(who: PagePerson, act: (ctx: Call) => Promise<A>) =>
		(await t.client(who, context)).root(act, context);
	await as(viewer, async (ctx) => {
		const { sessions } = withTicks(await goatOf(ctx), "read")!;
		await until(sessions, (now) => now.includes(hidden), within("it while it is open", ctx));
		await share(true);
		await until(sessions, (now) => !now.includes(hidden), within("it gone once Private", ctx));
	});
	for (const who of [editor, viewer]) {
		const seen = await as(who, all);
		for (const [what, value] of Object.entries(seen))
			assert.ok(!JSON.stringify(value).includes(hidden), `${who.name} finds it in ${what}`);
		assert.deepEqual([seen.sessions, seen.dreams.runs[0]!.sessions.length], [[other], 2]);
	}
	// Another session's agent answers to whoever is there; its own agent knows itself.
	const ofAgent = (session: SessionId) =>
		asServer(
			async (ctx) => {
				const goat = await ctx.get(CoordinatorKind.contract, { workspace: session, thing: coordinator });
				const { sessions } = withTicks(goat, "read")!;
				return until(sessions, (now) => now.includes(session), within("its own", ctx));
			},
			{ kind: "worker", session },
		);
	assert.deepEqual([...(await ofAgent(other))], [other]);
	assert.deepEqual([...(await ofAgent(hidden))].toSorted(), [hidden, other].toSorted());
	await as(editor, async (ctx) => {
		const goat = withTicks(await goatOf(ctx), "edit")!;
		const its = withTicks(await botHere(ctx), "edit")!;
		await assert.rejects(goat.letGo({ session: hidden }, ctx), /no such session/);
		await assert.rejects(its.removeRole({ session: hidden }, ctx), /no such session/);
		const change = (await its.memoryChanges({}, ctx)).find(({ added }) => added[0]?.text.startsWith("A hidden"))!;
		await its.undoMemory({ change: change.id }, ctx);
	});
	const last = await asOwner(all);
	assert.ok(last.sessions.includes(hidden) && last.roles.some(({ name }) => name === "Hider"), "nothing went");
	assert.ok(!last.memory.entries.some(({ text }) => text.startsWith("A hidden")), "undone by the id they read");
	await asOwner(async (ctx) => {
		await withTicks(await goatOf(ctx), "edit")!.letGo({ session: hidden }, ctx);
		await withTicks(await goatOf(ctx), "edit")!.letGo({ session: other }, ctx);
		await withTicks(await botHere(ctx), "edit")!.removeRole({ session: hidden }, ctx);
	});
});

it("counts a role however many archived sessions kept theirs", async () => {
	const bot = await asOwner(async (ctx) => idOf(BotKind, (await rowsOf(ctx))[0]!)!);
	const by = { kind: "person", person: owner.person } as const;
	const role = (name: string) => ({ ...ROLE, name, rev: 0, by, at: 1 as EpochMs });
	await t.host.root(async (ctx) => {
		const store = await ctx.get(BotsStore, {});
		for (let at = 0; at < 210; at++) {
			const one = { ...role(`Old ${at}`), session: `0000-${String(at).padStart(3, "0")}` as SessionId };
			await store.setRole({ bot, role: one, away: [] }, ctx);
		}
	}, context);
	await asOwner(async (ctx) => {
		const edit = withTicks(await botOf(ctx), "edit")!;
		await edit.setRole({ session: other, ...ROLE, name: "Late" }, ctx);
		await until(edit.roles, (now) => now.some(({ name }) => name === "Late"), within("the role", ctx));
		// The name of one that is away is free, the last one's too.
		const { rev } = edit.roles.value.find(({ name }) => name === "Late")!;
		await edit.setRole({ session: other, rev, ...ROLE, name: "Old 209" }, ctx);
		await edit.removeRole({ session: other }, ctx);
	});
});

it("forgets the role of a session that is removed", () =>
	asOwner(async (ctx) => {
		const edit = withTicks(await botOf(ctx), "edit")!;
		await edit.setRole({ session: other, ...ROLE }, ctx);
		await until(edit.roles, (roles) => roles.length === 2, within("both roles", ctx));
		const place = withTicks(await ctx.get(Workspace, { workspace: project }), "move")!;
		await place.removeWorkspace({ workspace: other }, ctx);
		await until(edit.roles, (roles) => roles.length === 1, within("the role gone", ctx));
	}));

it("starts with everything off, and keeps it all through a restart", async () => {
	t = await t.restart(context);
	await asOwner(async (ctx) => {
		const read = withTicks(await botOf(ctx), "read")!;
		await until(read.profile, ({ soul }) => soul === "Terse.", within("the soul", ctx));
		await until(read.memory, ({ entries }) => entries.length === 1, within("the memory", ctx));
		await until(read.roles, ([one]) => one?.name === "Critic", within("the role", ctx));
	});
	await t.host.root(async (ctx) => {
		const { thing } = await ctx.get(OneThing, { kind: SettingsKind.name });
		const id = (await until(thing, (one) => one !== "", within("the settings", ctx))) as never;
		const { settings } = withTicks(await ctx.get(SettingsKind.contract, { workspace: pi, thing: id }), "read")!;
		assert.deepEqual(settings.value, FIRST_SETTINGS);
	}, context);
	assert.deepEqual(t.errors, []);
});

it("opens what is about one person to people alone, not to an agent", async () => {
	for (const Mine of [AboutMe, Talks, Today, Voice]) {
		await asOwner((ctx) => ctx.get(Mine as typeof AboutMe, {}));
		const asAgent = t.host.root((ctx) => ctx.get(Mine as typeof AboutMe, {}), context, {
			principal: { kind: "worker", session },
		});
		await assert.rejects(asAgent, /people only/, Mine.name);
	}
});

it("changes only the settings' fields it is given", async () => {
	const id = await t.host.root(async (ctx) => {
		const { thing } = await ctx.get(OneThing, { kind: SettingsKind.name });
		return (await until(thing, (one) => one !== "", within("the settings", ctx))) as never;
	}, context);
	await asOwner(async (ctx) => {
		const edit = withTicks(await ctx.get(SettingsKind.contract, { workspace: pi, thing: id }), "edit")!;
		const model = { provider: "p" as never, model: "m" as never, thinking: "off" } as const;
		await Promise.all([
			edit.set({ dream: { everyHours: 6 } }, ctx),
			edit.set({ dream: { model } }, ctx),
			edit.set({ archive: { idleHours: 24 } }, ctx),
			edit.set({ paused: true }, ctx),
			edit.set({ looks: { quietTo: 8 } }, ctx),
			edit.set({ looks: { wakesPerDay: 2 } }, ctx),
			edit.set({ retries: 0 }, ctx),
			edit.set({ voice: { language: "vi" } }, ctx),
			edit.set({ quietJobs: false }, ctx),
			edit.set({ freeHand: true }, ctx),
		]);
		const { dream, archive, looks, voice } = FIRST_SETTINGS;
		const changed = {
			paused: true,
			looks: { ...looks, quietTo: 8, wakesPerDay: 2 },
			retries: 0,
			voice: { ...voice, language: "vi" },
			dream: { ...dream, everyHours: 6, model },
			archive: { ...archive, idleHours: 24 },
			quietJobs: false,
			freeHand: true,
		};
		const isAll = (now: Settings) => now.voice.language === "vi" && now.paused && !now.quietJobs && now.freeHand;
		await until(edit.settings, isAll, within("the settings", ctx));
		assert.deepEqual(edit.settings.value, changed);
		await edit.set({ dream: { model: null } }, ctx);
		await until(edit.settings, ({ dream: now }) => now.model === null, within("no model", ctx));
		assert.deepEqual(edit.settings.value, { ...changed, dream: { ...changed.dream, model: null } });
		await edit.set(FIRST_SETTINGS, ctx);
	});
});

it("makes the bots of new projects also after one that somebody gave a bot first", async () => {
	const by = { kind: "person", person: owner.person } as const;
	await t.host.root(async (ctx) => {
		const things = await ctx.get(Things, {});
		const machine = await until((await ctx.get(OneThing, { kind: ThisDevice.name })).thing, (id) => id !== "", ctx);
		const input = { machine, folder: join(t.home, "app") as FolderPath } as never;
		const made = async (name: string) =>
			(await makeWorkspace(things, Project, { workspace: pi, name, input, by }, ctx)).workspace;
		const first = await made("Given");
		await makeThing(things, BotKind, { workspace: first, name: "Own", input: {}, by }, ctx);
		for (const workspace of [first, await made("After")]) {
			const { list } = await ctx.get(ThingsList, { workspace, kind: BotKind.name, from: "" });
			await until(list, ({ rows }) => rows.length === 1, within("the bot", ctx));
		}
	}, context);
});

it("doesn't make a bot again that a person deleted", async () => {
	await asOwner(async (ctx) => {
		const [row] = await rowsOf(ctx);
		const place = withTicks(await ctx.get(Workspace, { workspace: project }), "move")!;
		await place.removeThing({ thing: row!.thing }, ctx);
	});
	t = await t.restart(context);
	const by = { kind: "person", person: owner.person } as const;
	const next = await t.host.root(async (ctx) => {
		const things = await ctx.get(Things, {});
		const machine = await until((await ctx.get(OneThing, { kind: ThisDevice.name })).thing, (id) => id !== "", ctx);
		const input = { machine, folder: join(t.home, "app") as FolderPath } as never;
		return (await makeWorkspace(things, Project, { workspace: pi, name: "Next", input, by }, ctx)).workspace;
	}, context);
	await asOwner(async (ctx) => {
		// The next project's bot is there: the plugin went through all projects.
		const { list } = await ctx.get(ThingsList, { workspace: next, kind: BotKind.name, from: "" });
		await until(list, ({ rows }) => rows.length === 1, within("the next bot", ctx));
		const own = await ctx.get(ThingsList, { workspace: project, kind: BotKind.name, from: "" });
		assert.equal((await until(own.list, () => true, ctx)).rows.length, 0);
	});
});
