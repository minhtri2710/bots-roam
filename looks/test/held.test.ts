// An answer that can still be taken back, on a real server: sent once after 3 seconds, also when its page or the server is
// gone by then, and never for who may not answer.
import assert from "node:assert/strict";
import { it } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	type EpochMs,
	type PiRoamPrincipal,
	Request,
	type RequestId,
	sessionOf,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { makeWorkspace, raiseAsServer, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { owner as machineOwner, type PagePerson, person, testServer } from "@earendil-works/pi-roam/v1/testing";
import { PersonRequest } from "../contract.ts";
import { HeldStore } from "../held.ts";
import { HeldAnswers } from "../held-contract.ts";

type Call = Ctx<PiRoamPrincipal>;
const ROOT = fileURLToPath(new URL("../../", import.meta.url));

async function world(test: { after: (act: () => Promise<void>) => void }) {
	let t = await testServer({ plugins: [ROOT] }, context);
	test.after(() => t.close(context));
	const owner = await machineOwner(t, context);
	const asServer = <A>(act: (ctx: Call) => Promise<A>): Promise<A> => t.host.root(act, context);
	const asks = (what: string): Promise<RequestId> =>
		asServer(async (ctx) => {
			const things = await ctx.get(Things, {});
			const pi = await things.pi({}, ctx);
			const by = { kind: "person", person: owner.person } as const;
			const made = { workspace: pi, name: what, input: {}, by };
			const session = sessionOf((await makeWorkspace(things, SessionWorkspace, made, ctx)).workspace);
			const input = { coordinator: "Goat", matter: what, what, why: "So.", choices: ["Red", "Blue"] };
			const asker = { kind: "agent", session } as const;
			const ask = { workspace: session as unknown as WorkspaceId, input, why: "So.", by: asker, key: what };
			return (await raiseAsServer(things, PersonRequest, ask as never, ctx)).request;
		});
	/** On a link of its own, which is closed behind it, as a page's is. */
	const onPage = async <A>(act: (ctx: Call) => Promise<A>, who: PagePerson = owner): Promise<A> => {
		const client = await t.client(who, context);
		try {
			return await client.root(act, context);
		} finally {
			await client.close(context);
		}
	};
	const hold = (request: RequestId, choice: string, who?: PagePerson) =>
		onPage(async (ctx) => (await ctx.get(HeldAnswers, {})).hold({ request, answer: { choice } }, ctx), who);
	const outcome = (request: RequestId) =>
		onPage(async (ctx) => {
			const view = withTicks(await ctx.get(Request, { request }), "view")!;
			return (await view.read({}, ctx)).outcome;
		});
	const choices = async (request: RequestId) => {
		const end = await outcome(request);
		return end?.kind === "resolved"
			? (end.answers ?? []).map(({ answer }) => (answer as { choice: string }).choice)
			: [];
	};
	const answered = async (request: RequestId, withinMs: number) => {
		const until = Date.now() + withinMs;
		while ((await outcome(request)) === null) {
			assert.ok(Date.now() < until, "not sent in time");
			await sleep(50);
		}
		return choices(request);
	};
	const kept = () => asServer(async (ctx) => (await (await ctx.get(HeldStore, {})).rows.all.page({}, 10, ctx)).items);
	const noneKept = async () => {
		for (let tries = 0; (await kept()).length > 0; tries++) {
			assert.ok(tries < 100, "still kept");
			await sleep(50);
		}
	};
	const restart = async () => {
		t = await t.restart(context);
	};
	return { server: () => t, owner, asServer, asks, onPage, hold, outcome, choices, answered, kept, noneKept, restart };
}

it("sends it 3 seconds later without its page, and takes back one that is not sent yet", async (test) => {
	const at = await world(test);
	const [sent, back] = [await at.asks("Which cart?"), await at.asks("Which wheel?")];
	const began = Date.now();
	assert.deepEqual([await at.hold(sent, "Red"), await at.hold(back, "Red")], [true, true]);
	assert.equal(await at.hold(sent, "Blue"), true, "the first one stays");
	const takeBack = (request: RequestId) =>
		at.onPage(async (ctx) => (await ctx.get(HeldAnswers, {})).takeBack({ request }, ctx));
	assert.equal(await takeBack(back), true);
	assert.equal(await at.outcome(sent), null);
	assert.deepEqual(await at.answered(sent, 8_000), ["Red"]);
	assert.ok(Date.now() - began >= 3_000);
	await at.noneKept();
	assert.equal(await takeBack(sent), false, "too late");
	assert.equal(await at.outcome(back), null);
	assert.equal(await at.hold(back, "Blue"), true);
	assert.deepEqual(await at.answered(back, 8_000), ["Blue"]);
	assert.deepEqual(at.server().errors, []);
});

it("sends it at once when its page says so", async (test) => {
	const at = await world(test);
	const request = await at.asks("Which cart?");
	await at.hold(request, "Red");
	await at.onPage(async (ctx) => (await ctx.get(HeldAnswers, {})).sendNow({ request }, ctx));
	assert.deepEqual(await at.answered(request, 1_500), ["Red"]);
});

it("sends it after a restart of the server, and nothing twice after one in the middle of sending", async (test) => {
	const at = await world(test);
	const [waits, cut, done] = [
		await at.asks("Which cart?"),
		await at.asks("Which wheel?"),
		await at.asks("Which bell?"),
	];
	await at.hold(done, "Red");
	assert.deepEqual(await at.answered(done, 8_000), ["Red"]);
	await at.noneKept();
	const before = await at.outcome(done);
	await at.hold(waits, "Red");
	// The server stopped just before Pi had the one, and just after it had the other.
	const mine = { person: at.owner.person, due: 0 as EpochMs, sending: true };
	await at.asServer(async (ctx) => {
		const store = await ctx.get(HeldStore, {});
		await store.put({ row: { ...mine, request: cut, answer: { choice: "Blue" } } }, ctx);
		await store.put({ row: { ...mine, request: done, answer: { choice: "Blue" } } }, ctx);
	});
	await at.restart();
	assert.deepEqual(await at.answered(cut, 8_000), ["Blue"]);
	assert.deepEqual(await at.answered(waits, 8_000), ["Red"]);
	await at.noneKept();
	assert.deepEqual(await at.outcome(done), before);
	assert.deepEqual(at.server().errors, []);
});

it("sends nothing that was taken back and answered anew while it was due", async (test) => {
	const at = await world(test);
	const whose = { request: "r1" as RequestId, person: at.owner.person };
	const row = (choice: string, due: number) => ({ ...whose, answer: { choice }, due: due as EpochMs, sending: false });
	await at.asServer(async (ctx) => {
		const store = await ctx.get(HeldStore, {});
		await store.put({ row: row("Red", Date.now() + 60_000) }, ctx);
		assert.equal(await store.claim(whose, ctx), null, "not due");
		assert.equal(await store.takeBack(whose, ctx), true);
		assert.equal(await store.claim(whose, ctx), null, "gone");
		await store.put({ row: row("Blue", Date.now() - 1) }, ctx);
		assert.deepEqual(await store.claim(whose, ctx), { choice: "Blue" }, "the one that is there now");
		assert.equal(await store.takeBack(whose, ctx), false, "it is being sent");
		await store.drop(whose, ctx);
	});
});

it("keeps nothing for who may not answer, and drops what somebody else settled first", async (test) => {
	const at = await world(test);
	const request = await at.asks("Which cart?");
	const guest = await person(at.server(), { name: "Gast" }, context);
	assert.equal(await at.hold(request, "Blue", guest), false);
	assert.equal(await at.hold("none" as RequestId, "Blue"), false);
	assert.deepEqual(await at.kept(), []);
	await assert.rejects(
		at
			.server()
			.host.root(async (ctx) => (await ctx.get(HeldAnswers, {})).hold({ request, answer: {} }, ctx), context),
	);
	await at.hold(request, "Blue");
	await at.onPage(async (ctx) => {
		await withTicks(await ctx.get(Request, { request }), "respond")!.answer({ answer: { choice: "Red" } }, ctx);
	});
	await at.noneKept();
	assert.deepEqual(await at.choices(request), ["Red"]);
	assert.deepEqual(at.server().errors, []);
});
