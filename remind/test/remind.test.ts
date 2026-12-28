// The reminder on a real server: who is reminded of what, how often, and what keeps it back. The time is given to each check,
// so that days pass at once.
import assert from "node:assert/strict";
import { after, before, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	AllPeople,
	type Ctx,
	BACKGROUND_CONTEXT as context,
	idOf,
	type PiRoamPrincipal,
	Question,
	Request,
	type RequestId,
	type SessionId,
	sessionOf,
	ThingsList,
	until,
	Workspace,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	agentAsks,
	owner as machineOwner,
	type PagePerson,
	person,
	type TestServer,
	testServer,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import { note } from "../../calendar/mark.ts";
import { FIRST_SETTINGS, SettingsKind } from "../../contract.ts";
import { RemindMe } from "../contract.ts";
import { remindAll } from "../remind.ts";
import { RemindStore } from "../store.ts";

type Call = Ctx<PiRoamPrincipal>;
const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const HOUR = 3_600_000;

let t: TestServer;
let owner: PagePerson;
let pi: WorkspaceId;
let made = 0;

const asServer = <A>(act: (ctx: Call) => Promise<A>): Promise<A> => t.host.root(act, context);
const asPerson = async <A>(who: PagePerson, act: (ctx: Call) => Promise<A>): Promise<A> =>
	(await t.client(who, context)).root(act, context);

/** Of Pi's own settings; never quiet unless it says so. */
const setting = (looks: Partial<typeof FIRST_SETTINGS.looks> = {}) =>
	asPerson(owner, async (ctx) => {
		const { list } = await ctx.get(ThingsList, { workspace: pi, kind: SettingsKind.name, from: "" });
		const { rows } = await until(list, (all) => all.rows.length > 0, ctx);
		const held = await ctx.get(SettingsKind.contract, { workspace: pi, thing: idOf(SettingsKind, rows[0]!)! });
		const { wakesPerDay } = FIRST_SETTINGS.looks;
		await withTicks(held, "edit")!.set({ looks: { quietFrom: 0, quietTo: 0, wakesPerDay, ...looks } }, ctx);
	});
before(async () => {
	t = await testServer({ plugins: [ROOT] }, context);
	owner = await machineOwner(t, context);
	pi = await asServer(async (ctx) => (await ctx.get(Things, {})).pi({}, ctx));
	await setting();
});
after(async () => {
	await t?.close(context);
});

/** A new session, and a person who may answer there and nowhere else. */
async function newAsker(): Promise<{ session: SessionId; ann: PagePerson }> {
	const session = await asServer(async (ctx) => {
		const by = { kind: "person", person: owner.person } as const;
		const args = { workspace: pi, name: `Session ${++made}`, input: {}, by };
		return sessionOf((await makeWorkspace(await ctx.get(Things, {}), SessionWorkspace, args, ctx)).workspace);
	});
	const at = session as unknown as WorkspaceId;
	return { session, ann: await person(t, { name: `Ann ${made}`, in: [at] }, context) };
}
const ask = (session: SessionId, question = "Which cart?"): Promise<RequestId> =>
	agentAsks(t.host, session, Question, { input: { question }, why: "It has to know." }, context);
const pick = (who: PagePerson, hours: number) =>
	asPerson(who, async (ctx) => (await ctx.get(RemindMe, {})).set({ hours }, ctx));
const close = (who: PagePerson, requests: RequestId[]) =>
	asPerson(who, async (ctx) => (await ctx.get(RemindMe, {})).close({ requests }, ctx));
/** What `who` is reminded of once a check ran `later` than now. */
async function reminded(who: PagePerson, later: number): Promise<RequestId[]> {
	await asServer((ctx) => remindAll(Date.now() + later, t.host, ctx));
	return shown(who);
}
const shown = (who: PagePerson) =>
	asPerson(who, async (ctx) => [...(await ctx.get(RemindMe, {})).requests.value].sort());

it("is off at first, and then reminds once of a request that waited as long as was picked", async () => {
	const { session, ann } = await newAsker();
	const request = await ask(session);
	assert.equal(await asPerson(ann, async (ctx) => (await ctx.get(RemindMe, {})).hours.value), 0);
	assert.deepEqual(await reminded(ann, 100 * HOUR), []);
	await pick(ann, 4);
	assert.deepEqual(await reminded(ann, 3.9 * HOUR), []);
	assert.deepEqual(await reminded(ann, 4.1 * HOUR), [request]);
	assert.deepEqual(await shown(owner), [], "each person picks for themselves");
	await close(ann, [request]);
	assert.deepEqual(await reminded(ann, 5 * HOUR), []);
	assert.deepEqual(await reminded(ann, 100 * HOUR), [], "never again");
	await pick(ann, 0);
	await pick(ann, 1);
	assert.deepEqual(await reminded(ann, 200 * HOUR), [], "nor after it was off");
	t = await t.restart(context);
	assert.deepEqual(await reminded(ann, 300 * HOUR), [], "nor after a restart");
});

it("keeps a reminder that nobody closed over a restart, and takes it away when it is turned off", async () => {
	const { session, ann } = await newAsker();
	const request = await ask(session);
	await pick(ann, 1);
	assert.deepEqual(await reminded(ann, 2 * HOUR), [request]);
	t = await t.restart(context);
	assert.deepEqual(await reminded(ann, 3 * HOUR), [request]);
	await pick(ann, 0);
	assert.deepEqual(await shown(ann), []);
	await pick(ann, 1);
	assert.deepEqual(await reminded(ann, 4 * HOUR), []);
});

it("is silent in the quiet hours, and comes after them", async () => {
	const { session, ann } = await newAsker();
	const request = await ask(session);
	await pick(ann, 1);
	const at = new Date(Date.now() + 5 * HOUR).getHours();
	await setting({ quietFrom: at, quietTo: (at + 1) % 24 });
	try {
		assert.deepEqual(await reminded(ann, 5 * HOUR), []);
		assert.deepEqual(await reminded(ann, 6 * HOUR), [request]);
		assert.deepEqual(await reminded(ann, 29 * HOUR), [], "one still open is hidden too");
		assert.deepEqual(await reminded(ann, 30 * HOUR), [request]);
	} finally {
		await setting();
	}
});

it("makes no more reminders a day than the looks may wake, several requests in one", async () => {
	const { session, ann } = await newAsker();
	await pick(ann, 1);
	await setting({ wakesPerDay: 1 });
	try {
		const first = [await ask(session, "One?"), await ask(session, "Two?")].sort();
		assert.deepEqual(await reminded(ann, 2 * HOUR), first);
		const later = await ask(session, "Three?");
		assert.deepEqual(await reminded(ann, 10 * HOUR), first);
		assert.deepEqual(await reminded(ann, 27 * HOUR), [...first, later].sort());
	} finally {
		await setting();
	}
});

it("reminds only of what the person may answer at that time", async () => {
	const [open, hidden] = [await newAsker(), await newAsker()];
	const lee = await person(t, { name: "Lee", in: [pi] }, context);
	const viewer = await person(t, { name: "Vic", in: [pi], role: "viewer" }, context);
	await pick(lee, 1);
	await pick(viewer, 1);
	const answered = await ask(open.session, "Answered?");
	const waits = await ask(open.session, "Open?");
	const kept = await ask(hidden.session, "Hidden?");
	await asPerson(owner, async (ctx) =>
		(await ctx.get(Request, { request: answered })).answer!({ answer: { text: "Yes." } } as never, ctx),
	);
	const setPrivate = (on: boolean) =>
		asPerson(owner, async (ctx) => {
			const workspace = hidden.session as unknown as WorkspaceId;
			return withTicks(await ctx.get(Workspace, { workspace }), "share")!.setPrivate({ private: on }, ctx);
		});
	await setPrivate(true);
	const now = await reminded(lee, 2 * HOUR);
	assert.deepEqual(
		[answered, waits, kept].map((one) => now.includes(one)),
		[false, true, false],
	);
	assert.deepEqual(await reminded(viewer, 2 * HOUR), []);
	await setPrivate(false);
	assert.ok((await reminded(lee, 2 * HOUR)).includes(kept));
});

it("says which requests may be named: none of a session with a calendar's mark, also when that comes later", async () => {
	for (const mark of ["light", "full"] as const) {
		const { session, ann } = await newAsker();
		const request = await ask(session, "Dentist at nine?");
		await pick(ann, 1);
		assert.deepEqual(await reminded(ann, 2 * HOUR), [request]);
		await asPerson(ann, async (ctx) => {
			const { named, requests } = await ctx.get(RemindMe, {});
			await until(named, (all) => all.includes(request), within("a name", ctx));
			await asServer((root) => note(session, mark, root));
			await until(named, (all) => all.length === 0, within("no name", ctx));
			assert.deepEqual([...requests.value], [request], "it is reminded of all the same");
		});
	}
});

it("answers people alone, and forgets a person who is removed", async () => {
	const { session, ann } = await newAsker();
	await assert.rejects(
		t.host.root(async (ctx) => (await ctx.get(RemindMe, {})).set({ hours: 1 }, ctx), context, {
			principal: { kind: "worker", session },
		}),
	);
	await ask(session);
	await pick(ann, 1);
	assert.equal((await reminded(ann, 2 * HOUR)).length, 1);
	await asPerson(owner, async (ctx) => (await ctx.get(AllPeople, {})).removePerson({ person: ann.person }, ctx));
	await asServer(async (ctx) => {
		const store = await ctx.get(RemindStore, {});
		for (let tries = 0; tries < 200; tries++) {
			const left = [
				...(await store.who.of.page({ person: ann.person }, 1, ctx)).items,
				...(await store.told.open.page({ person: ann.person }, 1, ctx)).items,
			];
			if (left.length === 0) return;
			await new Promise((done) => setTimeout(done, 50));
		}
		assert.fail("what is kept of a removed person is still there");
	});
});
