// What else has a name like a call's target, on a real server: each reader is told only of what they may see.
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	type FolderPath,
	isChordError,
	type PiRoamPrincipal,
	sessionOf,
	type ThingId,
	ThingsList,
	until,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { makeThing, makeWorkspace, OneThing, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { owner as machineOwner, type PagePerson, person, testServer } from "@earendil-works/pi-roam/v1/testing";
import { BotKind, CoordinatorKind } from "../../contract.ts";
import { Lookalikes } from "../contract.ts";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));

it("tells a person what has a name like the target's, and never of what they may not see", async (test) => {
	const t = await testServer({ plugins: [ROOT] }, context);
	test.after(() => t.close(context));
	const owner = await machineOwner(t, context);
	const by = { kind: "person", person: owner.person } as const;
	const at = await t.host.root(async (ctx: Ctx<PiRoamPrincipal>) => {
		const things = await ctx.get(Things, {});
		const pi = await things.pi({}, ctx);
		const machine = await until((await ctx.get(OneThing, { kind: ThisDevice.name })).thing, (id) => id !== "", ctx);
		const project = async (name: string) => {
			const folder = join(t.home, name);
			await mkdir(folder);
			const input = { machine, folder: folder as FolderPath } as never;
			return (await makeWorkspace(things, Project, { workspace: pi, name, input, by }, ctx)).workspace;
		};
		const session = async (workspace: WorkspaceId, name: string) =>
			(await makeWorkspace(things, SessionWorkspace, { workspace, name, input: {}, by }, ctx)).workspace;
		const boss = async (workspace: WorkspaceId, name: string) =>
			(await makeThing(things, CoordinatorKind, { workspace, name, input: {}, by }, ctx)).thing;
		const [shop, office] = [await project("Shop"), await project("Office")];
		return {
			...{ shop, office },
			cart: await session(shop, "Fix the cart"),
			same: await session(office, "Fix the c\u0430rt"),
			unlike: await session(shop, "Write the news"),
			goat: await boss(shop, "Goat"),
			goats: await boss(office, "Goats"),
		};
	}, context);
	const guest = await person(t, { name: "Guest", in: [at.shop] }, context);
	const ask = async (who: PagePerson, workspace: WorkspaceId, thing?: string) =>
		(await t.client(who, context)).root(
			async (ctx) =>
				(await ctx.get(Lookalikes, {})).of({ workspace, ...(thing && { thing: thing as ThingId }) }, ctx),
			context,
		);

	const told = await ask(owner, at.cart);
	assert.equal(told.target?.name, "Fix the cart");
	assert.equal(told.target?.path.at(-1), "Shop");
	assert.deepEqual(
		told.others.map(({ id, path }) => [id, path.at(-1)]),
		[[at.same, "Office"]],
	);
	assert.equal(told.more, false);
	assert.deepEqual((await ask(owner, at.unlike)).others, []);

	// A project's bot has the project's name: what is of another kind is told apart by the sentence itself.
	await t.host.root(async (ctx) => {
		const bots = await ctx.get(ThingsList, { workspace: at.shop, kind: BotKind.name, from: "" });
		const { rows } = await until(bots.list, (now) => now.rows.length > 0, ctx);
		assert.equal(rows[0]!.name, "Shop");
	}, context);
	assert.deepEqual((await ask(owner, at.shop)).others, []);

	const thing = await ask(owner, at.shop, at.goat);
	assert.equal(thing.target?.name, "Goat");
	assert.deepEqual(
		thing.others.map(({ id, name }) => [id, name]),
		[[at.goats, "Goats"]],
	);
	assert.deepEqual((await ask(guest, at.shop, at.goat)).others, []);

	const seen = await ask(guest, at.cart);
	assert.equal(seen.target?.name, "Fix the cart");
	assert.deepEqual(seen.others, [], "there is another one, which the guest may not know of");
	const nothing = { others: [], more: false };
	assert.deepEqual(await ask(guest, at.same), nothing, "the target itself is hidden");
	assert.deepEqual(await ask(guest, "no-such-place" as WorkspaceId), nothing, "as one that isn't there");

	await assert.rejects(
		t.host.root(async (ctx) => (await ctx.get(Lookalikes, {})).of({ workspace: at.cart }, ctx), context, {
			principal: { kind: "worker", session: sessionOf(at.cart) },
		}),
		(error) => isChordError(error, "forbidden"),
	);
});
