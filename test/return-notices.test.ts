// "Every question" of the notices beside the version before it: what that one stored reads as off, it starts on what is stored here
// and keeps the rest, and the choice counts again on the way back. Needs git and the whole history.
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
	type PiRoamPrincipal,
} from "@earendil-works/pi-roam/v1";
import { owner as machineOwner, testServer } from "@earendil-works/pi-roam/v1/testing";
import { MyNotices } from "../notices/contract.ts";
import { NoticeStore } from "../notices/store.ts";
import { NoticeWork } from "../notices/work.ts";

type Call = Ctx<PiRoamPrincipal>;
/** What ran before every question could bring a notice. */
const BEFORE = "473bb154f10fb5d6131065d1598258235a098ba5";
const ROOT = fileURLToPath(new URL("../", import.meta.url));

it(
	"reads what the version before stored, and lets it start again on what is stored here",
	{ timeout: 110_000 },
	async (test) => {
		const folder = await mkdtemp(join(tmpdir(), "bots-every-"));
		test.after(() => rm(folder, { recursive: true, force: true }));
		const [before, plugin, tar] = [join(folder, "before"), join(folder, "bots-roam"), join(folder, "before.tar")];
		await mkdir(before);
		execFileSync("git", ["archive", "-o", tar, BEFORE], { cwd: ROOT });
		execFileSync("tar", ["-xf", tar, "-C", before]);
		await symlink(join(ROOT, "node_modules"), join(before, "node_modules"));
		const load = async (code: string) => ({
			MyNotices: ((await import(join(code, "notices", "contract.ts"))) as { MyNotices: typeof MyNotices }).MyNotices,
			NoticeStore: ((await import(join(code, "notices", "store.ts"))) as { NoticeStore: typeof NoticeStore })
				.NoticeStore,
			NoticeWork: ((await import(join(code, "notices", "work.ts"))) as { NoticeWork: typeof NoticeWork }).NoticeWork,
		});
		const old = await load(before);
		const here = { MyNotices, NoticeStore, NoticeWork };
		const use = async (code: string) => {
			await rm(plugin, { force: true });
			await symlink(code, plugin);
		};
		await use(before);
		let t = await testServer({ plugins: [plugin] }, context);
		test.after(() => t.close(context));
		const owner = await machineOwner(t, context);
		const asOwner = async <A>(act: (ctx: Call) => Promise<A>) => (await t.client(owner, context)).root(act, context);
		const told = (code: typeof here) =>
			t.host.root(async (ctx) => {
				await (await ctx.get(code.NoticeWork, {})).step({ now: Date.now() }, ctx);
				const store = await ctx.get(code.NoticeStore, {});
				return (await store.told.of.page({ person: owner.person }, 9, ctx)).items.map(({ key, sent }) => [
					key,
					sent,
				]);
			}, context);
		const details = (code: typeof here) => asOwner(async (ctx) => (await ctx.get(code.MyNotices, {})).details.value);

		await asOwner(async (ctx) => (await ctx.get(old.MyNotices, {})).showDetails({ details: true }, ctx));

		await use(ROOT);
		t = await t.restart(context);
		assert.deepEqual(t.errors, []);
		const every = () => asOwner(async (ctx) => (await ctx.get(MyNotices, {})).every.value);
		assert.deepEqual([await details(here), await every()], [true, false]);
		await asOwner(async (ctx) => (await ctx.get(MyNotices, {})).tellEvery({ every: true }, ctx));
		const keys = ["others:request:x", "request:x"];
		await t.host.root(
			async (ctx) =>
				(await ctx.get(NoticeStore, {})).tell(
					{ person: owner.person, keys, at: Date.now() as EpochMs, sent: true },
					ctx,
				),
			context,
		);

		await use(before);
		t = await t.restart(context);
		assert.deepEqual(t.errors, []);
		assert.equal(await details(old), true);
		assert.deepEqual((await told(old)).sort(), [
			["others:request:x", true],
			["request:x", false],
		]);

		await use(ROOT);
		t = await t.restart(context);
		assert.deepEqual(t.errors, []);
		assert.deepEqual([await details(here), await every()], [true, true]);
		assert.equal((await told(here)).length, 2);
	},
);
