// A call held by the version before this one, still open: read and allowed by this one. Needs git and the whole history.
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
	type PiRoamPrincipal,
	Request,
	sessionOf,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { agentAsks, owner as machineOwner, testServer } from "@earendil-works/pi-roam/v1/testing";
import type * as now from "../contract.ts";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));

it("still shows and takes the answer to a call that waited before", { timeout: 120_000 }, async (test) => {
	const folder = await mkdtemp(join(tmpdir(), "bots-held-"));
	test.after(() => rm(folder, { recursive: true, force: true }));
	const before = join(folder, "before");
	const plugin = join(folder, "bots-roam");
	await mkdir(before);
	const tar = join(folder, "before.tar");
	execFileSync("git", ["archive", "-o", tar, "01995fe"], { cwd: ROOT });
	execFileSync("tar", ["-xf", tar, "-C", before]);
	await symlink(join(ROOT, "node_modules"), join(before, "node_modules"));
	await symlink(before, plugin);
	const old: typeof now = await import(join(before, "gate", "contract.ts"));
	assert.equal(old.CallRequest.version, 1);

	let t = await testServer({ plugins: [plugin] }, context);
	test.after(() => t.close(context));
	const owner = await machineOwner(t, context);
	const by = { kind: "person", person: owner.person } as const;
	const session = await t.host.root(async (ctx: Ctx<PiRoamPrincipal>) => {
		const things = await ctx.get(Things, {});
		const args = { workspace: await things.pi({}, ctx), name: "Boss", input: {}, by };
		return sessionOf((await makeWorkspace(things, SessionWorkspace, args, ctx)).workspace);
	}, context);
	const input = { tool: "bash", arguments: "{}" };
	const request = await agentAsks(t.host, session, old.CallRequest, { input, why: "It asks." }, context);

	await rm(plugin);
	await symlink(ROOT, plugin);
	t = await t.restart(context);
	const asOwner = async <A>(act: (ctx: Ctx<PiRoamPrincipal>) => Promise<A>) =>
		(await t.client(owner, context)).root(act, context);
	const view = await asOwner(async (ctx) => (await ctx.get(Request, { request })).read!({}, ctx));
	assert.deepEqual(view.input, input);
	assert.equal(view.canAnswer, true);
	await asOwner(async (ctx) => withTicks(await ctx.get(Request, { request }), "respond")!.answer({ answer: {} }, ctx));
	const after = await asOwner(async (ctx) => (await ctx.get(Request, { request })).read!({}, ctx));
	assert.equal(after.canAnswer, false);
});
