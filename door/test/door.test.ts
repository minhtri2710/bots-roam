// What the door lists on a real server, each person only what they may see.
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { after, before, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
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
import { type BotId, BotKind, type CoordinatorId, CoordinatorKind } from "../../contract.ts";
import { JobStore, type Step } from "../../jobs/store.ts";
import { Faces } from "../../rail/faces.ts";
import { Talks, Today } from "../contract.ts";

type Call = Ctx<PiRoamPrincipal>;
const ROOT = fileURLToPath(new URL("../../", import.meta.url));

let t: TestServer;
let owner: PagePerson;
let pi: WorkspaceId;
let shop: { project: WorkspaceId; bot: BotId };
let docs: typeof shop;
let goat: { coordinator: CoordinatorId; session: SessionId };

const asServer = <A>(act: (ctx: Call) => Promise<A>): Promise<A> => t.host.root(act, context);
const as = async <A>(who: PagePerson, act: (ctx: Call) => Promise<A>): Promise<A> =>
	(await t.client(who, context)).root(act, context);
const by = () => ({ kind: "person", person: owner.person }) as const;

const newProject = async (name: string) => {
	const folder = join(t.home, name);
	await mkdir(folder);
	return asServer(async (ctx) => {
		const machine = await until((await ctx.get(OneThing, { kind: ThisDevice.name })).thing, (id) => id !== "", ctx);
		const input = { machine, folder: folder as FolderPath } as never;
		const things = await ctx.get(Things, {});
		const project = (await makeWorkspace(things, Project, { workspace: pi, name, input, by: by() }, ctx)).workspace;
		const bots = await ctx.get(ThingsList, { workspace: project, kind: BotKind.name, from: "" });
		const [row] = (await until(bots.list, (now) => now.rows.length > 0, within("the bot", ctx))).rows;
		return { project, bot: idOf(BotKind, row!)! };
	});
};
const newSession = (workspace: WorkspaceId, name: string) =>
	asServer(async (ctx) => {
		const args = { workspace, name, input: {}, by: by() };
		return sessionOf((await makeWorkspace(await ctx.get(Things, {}), SessionWorkspace, args, ctx)).workspace);
	});
const newCoordinator = (name: string) =>
	asServer(async (ctx) => {
		const args = { workspace: pi, name, input: {}, by: by() };
		return (await makeThing(await ctx.get(Things, {}), CoordinatorKind, args, ctx)).thing;
	});

before(async () => {
	t = await testServer({ plugins: [ROOT] }, context);
	owner = await machineOwner(t, context);
	pi = await asServer(async (ctx) => (await ctx.get(Things, {})).pi({}, ctx));
	[shop, docs] = [await newProject("Shop"), await newProject("Docs")];
	const [coordinator, session] = [await newCoordinator("Goat"), await newSession(pi, "Goat's")];
	await as(owner, async (ctx) => {
		const held = await ctx.get(CoordinatorKind.contract, { workspace: pi, thing: coordinator });
		await withTicks(held, "edit")!.takeOn({ session }, ctx);
	});
	goat = { coordinator, session };
});
after(() => t?.close(context));

const add = ({ project, bot }: typeof shop, title: string, to: Step) =>
	asServer(async (ctx) => {
		const store = await ctx.get(JobStore, {});
		const job = {
			...{ bot, coordinator: goat.coordinator, coordinatorName: "Goat", project, projectName: "P" },
			...{ asker: goat.session, title, goal: "A goal.", doneWhen: "It is met." },
		};
		const { id } = await store.ask({ job, state: "opening" }, ctx);
		await store.step({ id, from: ["opening"], to }, ctx);
		return id;
	});
const accepted = () => ({ state: "closed", closed: { outcome: "accepted", by: by(), note: "" } }) as const;
const titles = (jobs: readonly { title: string }[]) => jobs.map(({ title }) => title);

it("lists the jobs of all projects at work and closed, the last changed first, and follows them", async () => {
	const first = await add(shop, "Cart", { state: "running" });
	await add(docs, "Guide", { state: "running" });
	await add(shop, "Broken", { state: "failed", why: "run-failed" });
	await add(docs, "Index", accepted());
	await as(owner, async (ctx) => {
		const today = await ctx.get(Today, {});
		await until(today.running, (jobs) => titles(jobs).join() === "Guide,Cart", within("the running ones", ctx));
		await until(today.done, (jobs) => titles(jobs).join() === "Index", within("the closed one", ctx));
		await asServer(async (server) =>
			(await server.get(JobStore, {})).step({ id: first, from: ["running"], to: accepted() }, server),
		);
		await until(today.running, (jobs) => titles(jobs).join() === "Guide", within("one running", ctx));
		await until(today.done, (jobs) => titles(jobs).join() === "Cart,Index", within("two closed", ctx));
	});
});

it("names the coordinators with their sessions, also one that has none", async () => {
	const idle = await newCoordinator("Ann");
	await as(owner, async (ctx) => {
		const { talks } = await ctx.get(Talks, {});
		const seen = await until(talks, (now) => now.length === 2, within("both", ctx));
		assert.deepEqual(seen, [
			{ coordinator: idle, name: "Ann", place: pi, session: null, sessionName: "" },
			{ coordinator: goat.coordinator, name: "Goat", place: pi, session: goat.session, sessionName: "Goat's" },
		]);
	});
});

it("shows a person only the projects, sessions and coordinators they may see", async () => {
	const inside = await newSession(shop.project, "Secret");
	await as(owner, async (ctx) => {
		const held = await ctx.get(Workspace, { workspace: inside as unknown as WorkspaceId });
		await withTicks(held, "share")!.setPrivate({ private: true }, ctx);
	});
	const report = { outcome: "none", summary: "A secret.", evidence: "" } as const;
	await add(shop, "Hidden", { state: "running", session: inside, detail: "A secret.", report });
	const viewer = await person(t, { name: "Vic", in: [shop.project], role: "viewer" }, context);
	const outsider = await person(t, { name: "Olaf" }, context);
	await as(owner, async (ctx) => {
		const { running } = await ctx.get(Today, {});
		const [job] = await until(running, (jobs) => jobs.some(({ title }) => title === "Hidden"), within("it", ctx));
		assert.equal(job!.coordinatorName, "Goat");
	});
	await as(viewer, async (ctx) => {
		const today = await ctx.get(Today, {});
		const [job] = await until(today.running, (jobs) => jobs.length > 0, within("the shop's", ctx));
		assert.deepEqual([job!.title, job!.hidden, job!.detail, job!.report], ["Hidden", true, "", null]);
		assert.equal(job!.coordinatorName, "", "a coordinator above the project is not named");
		await until(today.done, (jobs) => titles(jobs).join() === "Cart", within("the shop's closed one", ctx));
		assert.deepEqual(titles(today.running.value), ["Hidden"]);
		assert.deepEqual((await ctx.get(Talks, {})).talks.value, []);
	});
	await as(outsider, async (ctx) => {
		const { talks } = await ctx.get(Talks, {});
		const { running, done } = await ctx.get(Today, {});
		assert.deepEqual([talks.value, running.value, done.value], [[], [], []]);
	});
});

it("gives the rail the faces of the bots its reader may open, and follows them", async () => {
	const viewer = await person(t, { name: "Val", in: [shop.project], role: "viewer" }, context);
	const outsider = await person(t, { name: "Oda" }, context);
	const pause = (paused: boolean) =>
		as(owner, async (ctx) => {
			const held = await ctx.get(BotKind.contract, { workspace: shop.project, thing: shop.bot });
			await withTicks(held, "edit")!.pause({ paused }, ctx);
		});
	await as(owner, async (ctx) => {
		const { faces } = await ctx.get(Faces, {});
		await until(faces, (now) => now.length === 2, within("both", ctx));
	});
	await as(viewer, async (ctx) => {
		const { faces } = await ctx.get(Faces, {});
		const now = await until(faces, (all) => all.length > 0, within("the shop's", ctx));
		assert.deepEqual(
			now.map(({ project, bot, paused }) => [project, bot, paused]),
			[[shop.project, shop.bot, false]],
		);
		await pause(true);
		await until(faces, ([face]) => face?.paused === true, within("its pause", ctx));
		await pause(false);
		await until(faces, ([face]) => face?.paused === false, within("its end", ctx));
	});
	await as(outsider, async (ctx) => assert.deepEqual((await ctx.get(Faces, {})).faces.value, []));
});

it("names every coordinator, also those made while it is read", async () => {
	await as(owner, async (ctx) => {
		const { talks } = await ctx.get(Talks, {});
		const had = (await until(talks, (now) => now.length > 0, within("the first", ctx))).length;
		// A list comes 50 at a time.
		for (let at = 0; at < 60; at++) await newCoordinator(`C${at}`);
		await until(talks, (now) => now.length === had + 60, within("60 more", ctx));
		for (let at = 60; at < 110; at++) await newCoordinator(`C${at}`);
		await until(talks, (now) => now.length === had + 110, within("110 more", ctx));
	});
	await as(owner, async (ctx) => {
		const { talks } = await ctx.get(Talks, {});
		await until(talks, (now) => now.length > 110, within("all at once", ctx));
	});
});

it("lets a guest of the coordinator's session talk there", async () => {
	const place = goat.session as unknown as WorkspaceId;
	const guest = await person(t, { name: "Gil", in: [place], role: "editor" }, context);
	await as(guest, async (ctx) => {
		const { talks } = await ctx.get(Talks, {});
		const [talk, ...rest] = await until(talks, (now) => now.length > 0, within("the coordinator", ctx));
		assert.deepEqual([talk!.session, talk!.place, rest], [goat.session, place, []]);
	});
});
