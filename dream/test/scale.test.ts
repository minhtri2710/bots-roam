// More bots and sessions than one page of a list holds: the server goes on answering, whatever Dream Mode reads.
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { after, before, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	type FolderPath,
	type PiRoamPrincipal,
	SelectionList,
	until,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { makeWorkspace, OneThing, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	owner as machineOwner,
	type PagePerson,
	type TestServer,
	testServer,
} from "@earendil-works/pi-roam/v1/testing";
import { FIRST_SETTINGS, type Settings, SettingsKind } from "../../contract.ts";
import { archiveIdle } from "../archive.ts";
import { startDue } from "../dream.ts";
import { botsNow, sessionsOf } from "../places.ts";

type Call = Ctx<PiRoamPrincipal>;
const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const MANY = 120;

let t: TestServer;
let owner: PagePerson;
let first: WorkspaceId;

const asServer = <A>(act: (ctx: Call) => Promise<A>): Promise<A> => t.host.root(act, context);

before(async () => {
	t = await testServer({ plugins: [ROOT] }, context);
	owner = await machineOwner(t, context);
	const by = { kind: "person", person: owner.person } as const;
	await asServer(async (ctx) => {
		const things = await ctx.get(Things, {});
		const pi = await things.pi({}, ctx);
		const machine = await until((await ctx.get(OneThing, { kind: ThisDevice.name })).thing, (id) => id !== "", ctx);
		for (let at = 0; at < MANY; at++) {
			const folder = join(t.home, `app-${at}`);
			await mkdir(folder);
			const input = { machine, folder: folder as FolderPath } as never;
			const made = await makeWorkspace(things, Project, { workspace: pi, name: `App ${at}`, input, by }, ctx);
			first ??= made.workspace;
		}
		for (let at = 0; at < MANY; at++)
			await makeWorkspace(things, SessionWorkspace, { workspace: first, name: `S ${at}`, input: {}, by }, ctx);
	});
});
after(() => t?.close(context));

const setSettings = (settings: Partial<Settings>) =>
	asServer(async (ctx) => {
		const pi = await (await ctx.get(Things, {})).pi({}, ctx);
		const thing = (await until(
			(
				await ctx.get(OneThing, { kind: SettingsKind.name })
			).thing,
			(id) => id !== "",
			ctx,
		)) as never;
		await withTicks(await ctx.get(SettingsKind.contract, { workspace: pi, thing }), "edit")!.set(settings, ctx);
	});

/** The longest the server's own timers waited while `act` ran. */
async function longestWait(act: () => Promise<unknown>): Promise<number> {
	let last = performance.now();
	let longest = 0;
	const look = () => {
		longest = Math.max(longest, performance.now() - last);
		last = performance.now();
	};
	const timer = setInterval(look, 10);
	try {
		await act();
	} finally {
		clearInterval(timer);
	}
	look();
	return longest;
}

it("reads all bots and all sessions of a project while the server answers", async () => {
	let bots: Awaited<ReturnType<typeof botsNow>> = [];
	let sessions: Awaited<ReturnType<typeof sessionsOf>> = [];
	const waited = await longestWait(() =>
		asServer(async (ctx) => {
			for (let tries = 0; bots.length < MANY && tries < 100; tries++) bots = await botsNow(ctx);
			sessions = await sessionsOf(bots.find(({ workspace }) => workspace === first)!, ctx);
		}),
	);
	assert.equal(new Set(bots.map(({ thing }) => thing)).size, MANY);
	assert.equal(new Set(sessions.map(({ session }) => session)).size, MANY);
	assert.ok(waited < 2_000, `${waited} ms`);
});

it("reads the settings and nothing else while everything is off", async () => {
	const read = (act: (ctx: Call) => Promise<void>) =>
		asServer(async (ctx) => {
			const lists: string[] = [];
			const get = (contract: never, params: { selection?: string }, ...rest: never[]) => {
				if ((contract as unknown) === SelectionList) lists.push(params.selection!.split(".").at(-1)!);
				return (ctx.get as (...all: unknown[]) => unknown)(contract, params, ...rest);
			};
			const spied = new Proxy(ctx, {
				get: (real, name) => {
					const member: unknown = name === "get" ? get : Reflect.get(real, name, real);
					return typeof member === "function" ? member.bind(real) : member;
				},
			});
			await act(spied);
			return [...new Set(lists)];
		});
	const both = () =>
		Promise.all([read((ctx) => startDue(Date.now(), ctx)), read((ctx) => archiveIdle(Date.now(), new Map(), ctx))]);
	assert.deepEqual(await both(), [["all-settings"], ["all-settings"]]);
	await setSettings({
		dream: { ...FIRST_SETTINGS.dream, on: true },
		archive: { ...FIRST_SETTINGS.archive, on: true },
	});
	const waited = await longestWait(async () => {
		const [dreams, archiving] = await both();
		assert.ok(dreams.includes("all-bots") && archiving.includes("all-bots"));
	});
	assert.ok(waited < 2_000, `${waited} ms`);
	assert.deepEqual(t.errors, []);
});
