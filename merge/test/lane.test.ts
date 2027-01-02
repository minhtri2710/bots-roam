// With the Heavy lane plugin itself, whose folder LANE_ROAM names: Pi compares the contract that the worker holds with the
// lane's own, so a made-up lane would prove nothing.
import assert from "node:assert/strict";
import { cpSync } from "node:fs";
import { join } from "node:path";
import { after, before, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	arr,
	bool,
	BACKGROUND_CONTEXT as context,
	EpochMs,
	int,
	method,
	obj,
	opt,
	plugin,
	Server,
	SessionId,
	str,
	until,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { MachineId } from "@earendil-works/pi-roam/v1/environments";
import { ServerRuntime } from "@earendil-works/pi-roam/v1/server";
import {
	owner as machineOwner,
	type PagePerson,
	TEST_MODEL_PROVIDER,
	type TestServer,
	testServer,
} from "@earendil-works/pi-roam/v1/testing";
import { type Hub, hub as newHub } from "./shop.node.ts";
import { world } from "./world.node.ts";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const LANE = process.env.LANE_ROAM;
const lane = plugin("beowulf.lane");
const Lane = lane.remote("lane", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	admission: obj({}),
	state: {
		seats: arr(
			obj({
				...{ seat: str({ min: 1, max: 64 }), session: SessionId, machine: MachineId },
				...{ ahead: int(), stopped: bool(), startedAt: opt(EpochMs) },
			}),
		),
	},
});
const SeatCommand = lane.remote("seat-command", {
	version: 1,
	params: { session: SessionId, seat: str({ min: 1, max: 64 }) },
	hostAddress: () => Server(),
	admission: obj({}),
	state: { command: str() },
	methods: { end: method(obj({})) },
	ticks: { read: { gives: ["command"] }, stop: { gives: ["end"] } },
});
const only = { skip: LANE === undefined ? "LANE_ROAM names no folder of lane-roam" : false };

let t: TestServer;
let owner: PagePerson;
let hub: Hub;
const w = world(
	() => t,
	() => owner,
	() => hub,
);
before(async () => {
	if (LANE === undefined) return;
	hub = await newHub();
	t = await testServer({ plugins: [ROOT, TEST_MODEL_PROVIDER] }, context);
	// Installed as a person's own, which a person can switch off.
	const isCode = (path: string) => !path.startsWith(join(LANE, "test"));
	cpSync(LANE, join(t.userRoot, "lane-roam"), { recursive: true, verbatimSymlinks: true, filter: isCode });
	await t.apply(context);
	owner = await machineOwner(t, context);
});
after(async () => {
	await t?.close(context);
	await hub?.close();
});

it("runs one suite at a time in the heavy lane", only, async () => {
	const shops = [await w.shop(), await w.shop()];
	const jobs = [];
	for (const shop of shops) {
		await w.set(shop, { repo: shop.repo, command: "sleep 4; node --test" });
		jobs.push(await w.job(shop));
	}
	const ends = await Promise.all(jobs.map((job) => w.over(job)));
	assert.deepEqual(
		ends.map(({ state }) => state),
		["merged", "merged"],
	);
	const suites = await Promise.all(shops.map(async ({ repo }) => (await w.runs(repo))[0]!.suite));
	const [first, second] = suites.sort((one, other) => one.startedAt! - other.startedAt!);
	assert.ok(second!.startedAt! >= first!.endedAt!);
});

it("merges nothing once a person stopped its suite in the lane", only, async () => {
	const shop = await w.shop();
	await w.set(shop, { repo: shop.repo, command: "sleep 20; node --test" });
	const job = await w.job(shop);
	const main = await w.main(shop.repo);
	const end = w.over(job);
	await w.asPerson(owner, async (ctx) => {
		const { seats } = await ctx.get(Lane, {});
		const { seat } = (await until(seats, (now) => now.some(({ startedAt }) => startedAt !== undefined), ctx))[0]!;
		const command = await ctx.get(SeatCommand, { session: job.session, seat });
		await withTicks(command, "stop")!.end({}, ctx);
	});
	assert.equal((await end).state, "refused");
	assert.equal((await w.runs(shop.repo))[0]!.suite.state, "cancelled");
	assert.equal(await w.main(shop.repo), main);
});

// Last: no lane is left after it.
it("goes on without the lane once that is switched off", only, async () => {
	const shops = [await w.shop(), await w.shop()];
	const jobs = [];
	for (const shop of shops) {
		await w.set(shop, { repo: shop.repo, command: "sleep 15; node --test" });
		jobs.push(await w.job(shop));
	}
	const ends = jobs.map((job) => w.over(job));
	await w.asPerson(owner, async (ctx) => {
		const { seats } = await ctx.get(Lane, {});
		await until(seats, (now) => now.length === 2 && now.some(({ startedAt }) => startedAt !== undefined), ctx);
	});
	const { plugins } = (await t.host.registry(ServerRuntime, context)).value;
	await plugins.change(
		{ kind: "switch", request: { plugins: ["beowulf.lane"], on: false, others: "leave" } } as never,
		context,
	);
	assert.deepEqual(
		(await Promise.all(ends)).map(({ state }) => state),
		["merged", "merged"],
	);
});
