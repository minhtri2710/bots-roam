// What Bots tells the plugin Voice of the speech it did, on a real server: where its settings begin, whether Hex was chosen, and
// to whom.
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
	sessionOf,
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
} from "@earendil-works/pi-roam/v1/testing";
import { FIRST_SETTINGS, type Settings, SettingsKind } from "../../contract.ts";
import { VoiceSettings } from "../aside.ts";
import { Voice } from "../contract.ts";
import { HearingStore } from "../store.ts";

type Call = Ctx<PiRoamPrincipal>;
const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const OFF = FIRST_SETTINGS.voice;
const VI = { listen: true, speak: true, language: "vi" } as const;
const EN = { listen: true, speak: false, language: "en" } as const;

let t: TestServer;
let owner: PagePerson;
let pi: WorkspaceId;
let seeded: string;
const asServer = <A>(act: (ctx: Call) => Promise<A>) => t.host.root(act, context);
const asPerson = async <A>(who: PagePerson, act: (ctx: Call) => Promise<A>): Promise<A> =>
	(await t.client(who, context)).root(act, context);
const by = () => ({ kind: "person", person: owner.person }) as const;
const told = (who: PagePerson = owner) =>
	asPerson(who, async (ctx) => (await (await ctx.get(VoiceSettings, {})).places({}, ctx)).places);

async function project(name: string, workspace = pi): Promise<WorkspaceId> {
	const folder = join(t.home, name);
	await mkdir(folder);
	return asServer(async (ctx) => {
		const machine = await until((await ctx.get(OneThing, { kind: ThisDevice.name })).thing, (id) => id !== "", ctx);
		const input = { machine, folder: folder as FolderPath } as never;
		return (await makeWorkspace(await ctx.get(Things, {}), Project, { workspace, name, input, by: by() }, ctx))
			.workspace;
	});
}
const session = (name: string, workspace: WorkspaceId) =>
	asServer(async (ctx) => {
		const args = { workspace, name, input: {}, by: by() };
		return (await makeWorkspace(await ctx.get(Things, {}), SessionWorkspace, args, ctx)).workspace;
	});
const own = (workspace: WorkspaceId, voice: Settings["voice"]) =>
	asServer(async (ctx) => {
		const input = { settings: { ...FIRST_SETTINGS, voice } };
		await makeThing(await ctx.get(Things, {}), SettingsKind, { workspace, name: "Bots", input, by: by() }, ctx);
	});
const hide = (workspace: WorkspaceId) =>
	asPerson(owner, async (ctx) =>
		withTicks(await ctx.get(Workspace, { workspace }), "hide")!.hideThing(
			{ thing: seeded as never, shown: false },
			ctx,
		),
	);

before(async () => {
	t = await testServer({ plugins: [ROOT] }, context);
	owner = await machineOwner(t, context);
	[pi, seeded] = await asServer(async (ctx) => [
		await (await ctx.get(Things, {})).pi({}, ctx),
		await until((await ctx.get(OneThing, { kind: SettingsKind.name })).thing, (id) => id !== "", ctx),
	]);
	await asPerson(owner, async (ctx) =>
		withTicks(await ctx.get(SettingsKind.contract, { workspace: pi, thing: seeded as never }), "edit")!.set(
			{ voice: VI },
			ctx,
		),
	);
});
after(() => t?.close(context));

it("tells each place where other settings begin, and none that only follows the one above", async () => {
	const [shop, quiet, plain] = [await project("Shop"), await project("Quiet"), await project("Plain")];
	await own(shop, EN);
	const inShop = await session("In the shop", shop);
	const apart = await session("Apart", shop);
	await own(apart, VI);
	await session("In plain", plain);
	await hide(quiet);
	await session("In quiet", quiet);
	const places = await told();
	const at = (workspace: WorkspaceId) => places.find((one) => one.workspace === workspace);
	assert.deepEqual(at(pi)?.voice, VI);
	assert.deepEqual(at(shop), { workspace: shop, name: "Shop", voice: EN });
	assert.deepEqual(at(apart), { workspace: apart, name: "Apart", voice: VI });
	assert.deepEqual(at(quiet), { workspace: quiet, name: "Quiet", voice: OFF }, "turned off there by Disable here");
	assert.equal(at(inShop), undefined);
	assert.equal(places.length, 4);
	assert.equal(places[0]!.workspace, pi, "from Pi down");
	assert.ok(places.findIndex((one) => one.workspace === shop) < places.findIndex((one) => one.workspace === apart));
});

it("tells people whether Hex was chosen before, as Voice asks it", async () => {
	const hex = () => asPerson(owner, async (ctx) => (await (await ctx.get(Voice, {})).hearing({}, ctx)).hex);
	assert.equal(await hex(), false);
	await asServer(async (ctx) => (await ctx.get(HearingStore, {})).setHex({ hex: true }, ctx));
	assert.equal(await hex(), true);
	const at = sessionOf(await session("Quiet now", pi));
	await assert.rejects(
		asPerson(owner, async (ctx) => (await ctx.get(Voice, {})).check({ session: at }, ctx)),
		/speech is in the plugin Voice/,
	);
	const principal = { kind: "worker", session: sessionOf(await session("Listens", pi)) } as const;
	await assert.rejects(
		t.host.root(async (ctx) => (await ctx.get(Voice, {})).hearing({}, ctx), context, { principal }),
		/people only/,
	);
});

it("tells an Admin of this Pi alone, also of what is Private", async () => {
	const secret = await project("Secret");
	await own(secret, EN);
	await asPerson(owner, async (ctx) =>
		withTicks(await ctx.get(Workspace, { workspace: secret }), "share")!.setPrivate({ private: true }, ctx),
	);
	const admin = await person(t, { name: "Ada", in: [pi], role: "admin" }, context);
	assert.ok((await told(admin)).some(({ workspace }) => workspace === secret));
	const onlyThem = await person(t, { name: "Tim" }, context);
	await asPerson(owner, async (ctx) => {
		const party = { kind: "person", person: onlyThem.person } as const;
		await withTicks(await ctx.get(Workspace, { workspace: pi }), "share")!.setRole(
			{ party, role: "admin", thing: seeded as never },
			ctx,
		);
	});
	const others = [
		await person(t, { name: "Olaf" }, context),
		await person(t, { name: "Eve", in: [pi], role: "editor" }, context),
		await person(t, { name: "Pat", in: [await project("Theirs")], role: "admin" }, context),
		onlyThem,
	];
	for (const who of others) await assert.rejects(told(who), /only an Admin of this Pi/, who.name);
	const agent = { kind: "worker", session: sessionOf(await session("Asks", pi)) } as const;
	await assert.rejects(
		t.host.root(async (ctx) => (await ctx.get(VoiceSettings, {})).places({}, ctx), context, { principal: agent }),
		/people only/,
	);
});
