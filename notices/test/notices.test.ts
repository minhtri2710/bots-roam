// Notices on a real server: what brings one, once, and what never does; whose devices they are, and what ends them. The
// push services are a stand-in. The time is given to each step, so that hours pass at once.
import assert from "node:assert/strict";
import { mkdir, readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { after, before, beforeEach, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	AllPeople,
	type Ctx,
	BACKGROUND_CONTEXT as context,
	type FolderPath,
	idOf,
	MyMarks,
	type PiRoamPrincipal,
	Question,
	Request,
	type RequestId,
	type SessionId,
	type SignInId,
	sessionOf,
	ThingsList,
	until,
	Workspace,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { CodingApp, Project } from "@earendil-works/pi-roam/v1/coding";
import { ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { FileVaultKind } from "@earendil-works/pi-roam/v1/secrets";
import { makeThing, makeWorkspace, OneThing, Things } from "@earendil-works/pi-roam/v1/server";
import { Secrets } from "@earendil-works/pi-roam/v1/server/secrets";
import { SignIns } from "@earendil-works/pi-roam/v1/server/sign-in";
import { ReadAt, SessionControl, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	agentAsks,
	ids,
	owner as machineOwner,
	person,
	TEST_MODEL_PROVIDER,
	type TestServer,
	testModelProvider,
	testServer,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import { type BotId, BotKind, BotsApp, type CoordinatorId, CoordinatorKind, SettingsKind } from "../../contract.ts";
import { rowNow } from "../../dream/places.ts";
import { followJob } from "../../jobs/follow.ts";
import { JobStore, type Step } from "../../jobs/store.ts";
import { MyNotices, OnScreen, requestKey } from "../contract.ts";
import { NoticeStore } from "../store.ts";
import { NoticeWork } from "../work.ts";
import { checkVapid, got, STAND_IN, statuses, testBrowser } from "./stand-in.ts";

type Call = Ctx<PiRoamPrincipal>;
type Who = Extract<PiRoamPrincipal, { kind: "person" }>;
const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

let t: TestServer;
let owner: Who;
let pi: WorkspaceId;
let made = 0;

const asServer = <A>(act: (ctx: Call) => Promise<A>): Promise<A> => t.host.root(act, context);
const as = <A>(who: PiRoamPrincipal, act: (ctx: Call) => Promise<A>): Promise<A> =>
	t.host.root(act, context, { principal: who });
const mine = <A>(who: Who, act: (held: Awaited<ReturnType<typeof noticesOf>>, ctx: Call) => Promise<A>) =>
	as(who, async (ctx) => act(await noticesOf(ctx), ctx));
const noticesOf = (ctx: Call) => ctx.get(MyNotices, {});
const step = (now: number) => asServer(async (ctx) => (await ctx.get(NoticeWork, {})).step({ now }, ctx));

/** The person as a browser of theirs is signed in. */
const signedIn = ({ person, name }: Who): Promise<Who> =>
	asServer(async (ctx) => {
		const who = { person, name, provider: "test", subject: person, label: "test", kind: "browser" } as const;
		const { signIn } = await (await ctx.get(SignIns, {})).issue(who, ctx);
		return { kind: "person", person, name, signIn };
	});
/** A device of `who` with notices on. */
async function device(who: Who, name = "Safari · iPhone") {
	const browser = testBrowser(name);
	await mine(who, async (held, ctx) => {
		await held.key({}, ctx);
		await held.add(browser.device, ctx);
	});
	return browser;
}
const devicesOf = (who: Who) => mine(who, async (held) => held.devices.value);

const setLooks = (looks: { quietFrom?: number; quietTo?: number; wakesPerDay?: number }) =>
	asServer(async (ctx) => {
		const thing = await until((await ctx.get(OneThing, { kind: SettingsKind.name })).thing, (id) => id !== "", ctx);
		const held = await ctx.get(SettingsKind.contract, { workspace: pi, thing: thing as never });
		await withTicks(held, "edit")!.set({ looks }, ctx);
	});

async function newSession(workspace = pi, input = {}): Promise<SessionId> {
	return asServer(async (ctx) => {
		const by = { kind: "person", person: owner.person } as const;
		const args = { workspace, name: `Talk ${++made}`, input, by };
		return sessionOf((await makeWorkspace(await ctx.get(Things, {}), SessionWorkspace, args, ctx)).workspace);
	});
}
/** A coordinator in Pi, and a session that took it on. */
async function newTalk(input = {}): Promise<{ coordinator: CoordinatorId; session: SessionId }> {
	const session = await newSession(pi, input);
	return asServer(async (ctx) => {
		const by = { kind: "person", person: owner.person } as const;
		const args = { workspace: pi, name: "Goat", input: {}, by };
		const { thing } = await makeThing(await ctx.get(Things, {}), CoordinatorKind, args, ctx);
		const held = withTicks(await ctx.get(CoordinatorKind.contract, { workspace: pi, thing }), "edit")!;
		await held.takeOn({ session }, ctx);
		return { coordinator: thing, session };
	});
}
const ask = (session: SessionId, question = "Which branch?"): Promise<RequestId> =>
	agentAsks(t.host, session, Question, { input: { question }, why: "It has to know." }, context);
const answer = (who: Who, request: RequestId) =>
	as(who, async (ctx) => (await ctx.get(Request, { request })).answer!({ answer: { text: "main" } } as never, ctx));

let shop: { project: WorkspaceId; bot: BotId };
async function newJob(talk: Awaited<ReturnType<typeof newTalk>>, title: string, to?: Step): Promise<RequestId | null> {
	return asServer(async (ctx) => {
		const store = await ctx.get(JobStore, {});
		const job = {
			...{ ...shop, projectName: "Shop", coordinator: talk.coordinator, coordinatorName: "Goat" },
			...{ asker: talk.session, title, goal: "Make it fast.", doneWhen: "It opens at once." },
		};
		const { id } = await store.ask({ job, state: "asked", max: 99 }, ctx);
		if (to === undefined) await followJob(id, t.host, ctx);
		else await store.step({ id, from: ["asked"], to }, ctx);
		return (await store.jobs.one.page({ id }, 1, ctx)).items[0]!.request;
	});
}

before(async () => {
	t = await testServer({ plugins: [ROOT, STAND_IN, TEST_MODEL_PROVIDER] }, context);
	assert.deepEqual(t.errors, []);
	const { person, name } = await machineOwner(t, context);
	owner = await signedIn({ kind: "person", person, name });
	pi = await asServer(async (ctx) => (await ctx.get(Things, {})).pi({}, ctx));
	// Pi makes its file vault after its start: a key put before it is refused.
	await asServer(async (ctx) => {
		const vault = (await ctx.get(OneThing, { kind: FileVaultKind.name })).thing;
		await until(vault, (id) => id !== "", within("the file vault", ctx));
	});
	const folder = join(t.home, "shop");
	await mkdir(folder);
	shop = await asServer(async (ctx) => {
		const machine = await until((await ctx.get(OneThing, { kind: ThisDevice.name })).thing, (id) => id !== "", ctx);
		const input = { machine, folder: folder as FolderPath } as never;
		const args = { workspace: pi, name: "Shop", input, by: { kind: "person", person } as const };
		const project = (await makeWorkspace(await ctx.get(Things, {}), Project, args, ctx)).workspace;
		const { list } = await ctx.get(ThingsList, { workspace: project, kind: BotKind.name, from: "" });
		const own = ({ from }: { from: unknown }) => from === null;
		const { rows } = await until(list, (now) => now.rows.some(own), within("the bot", ctx));
		return { project, bot: idOf(BotKind, rows.find(own)!)! };
	});
});
// The devices of one test hear nothing of the next.
beforeEach(async () => {
	await setLooks({ quietFrom: 0, quietTo: 0, wakesPerDay: 24 });
	await asServer(async (ctx) => (await ctx.get(NoticeStore, {})).forget({ persons: [owner.person] }, ctx));
});
after(() => t?.close(context));

it("tells once of a question in a coordinator's session, without what it says, and leads there", async () => {
	const phone = await device(owner);
	const { session } = await newTalk();
	await ask(session, "Shall I delete the secret branch?");
	const now = Date.now();
	await step(now);
	assert.deepEqual(phone.notices(), [], "half a minute to see it first");
	await step(now + MINUTE);
	const [notice, ...more] = phone.notices();
	assert.deepEqual(more, []);
	assert.deepEqual([notice!.title, notice!.body], ["Bots", "Something waits for you."]);
	assert.equal(notice!.path, `/at/w/${session}?app=${CodingApp}`);
	const { headers } = got.at(-1)!;
	assert.equal(headers["Content-Encoding"], "aes128gcm");
	assert.equal(checkVapid(headers.Authorization!).claims.aud, "https://stand-in.push.apple.com");
	assert.equal(headers.Topic, undefined, "nothing in the clear says which matter it is");
	for (const later of [2 * MINUTE, HOUR, 3 * DAY]) await step(now + later);
	assert.equal(phone.notices().length, 1);
});

it("tells of a job that waits for approval, and says what it is where details are on", async () => {
	const phone = await device(owner);
	const request = await newJob(await newTalk(), "Speed up the cart");
	await mine(owner, (held, ctx) => held.showDetails({ details: true }, ctx));
	await step(Date.now() + MINUTE);
	const [notice, ...more] = phone.notices();
	assert.deepEqual(more, []);
	assert.equal(notice!.title, "Needs you");
	assert.equal(notice!.body, "Goat wants to open a job in Shop: Speed up the cart");
	assert.equal(notice!.path, `/at/w/${shop.project}/-/~inbox/${request}?app=${CodingApp}`);
});

it("tells of a job that ended after its coordinator had time to look at it", async () => {
	const phone = await device(owner);
	await newJob(await newTalk(), "Fix the total", { state: "failed", why: "run-failed" });
	const now = Date.now();
	await step(now + 5 * MINUTE);
	assert.deepEqual(phone.notices(), []);
	await step(now + 11 * MINUTE);
	assert.deepEqual(
		phone.notices().map(({ path }) => path),
		[`/at/w/${shop.project}?app=${BotsApp}`],
	);
});

it("tells nothing of a session without a coordinator, of what waited before, was answered, or was seen", async () => {
	const { session } = await newTalk();
	await ask(session, "Before the device?");
	const phone = await device(owner);
	await ask(await newSession());
	await answer(owner, await ask((await newTalk()).session));
	const listed = await ask((await newTalk()).session);
	await mine(owner, (held, ctx) => held.saw({ keys: [requestKey(listed)] }, ctx));
	// On screen for a moment, and left again.
	const { session: open } = await newTalk();
	await ask(open);
	await as(owner, async (ctx) => {
		const params = { workspace: open as unknown as WorkspaceId, inbox: false };
		await ctx.get(OnScreen, params);
		await new Promise((resolve) => setTimeout(resolve, 200));
	});
	const now = Date.now();
	for (const later of [0, MINUTE, HOUR]) await step(now + later);
	assert.deepEqual(phone.notices(), []);
});

it("tells of a coordinator's answer nobody read, and of the next one, never of one that somebody read", async () => {
	const script = ["The cart is fast now.", "The prices are right.", "All is quiet."];
	const provider = await testModelProvider(t, { workspace: pi, by: owner, script }, context);
	const { session } = await newTalk({ model: { provider, model: ids.model("faux-1"), thinking: "off" } });
	const phone = await device(owner);
	const reader = await signedIn(await person(t, { name: "Rita", in: [pi], role: "participant" }, context));
	let last = 0;
	/** One more run that nobody is there for; the time of its answer. */
	const run = async (text: string) => {
		const author = { kind: "plugin", plugin: "beowulf.bots", name: "Bots" } as never;
		await asServer(async (ctx) =>
			(await ctx.get(SessionControl, { session })).send(
				{ text, author, requestId: text, whenBusy: "followUp" },
				ctx,
			),
		);
		for (let tries = 0; tries < 400; tries++) {
			const row = await asServer((ctx) => rowNow(session, ctx));
			const { run, busy, answeredAt } = row!.summary!;
			if (run === "idle" && busy === 0 && answeredAt > last && row!.attention === "none") {
				last = answeredAt;
				return answeredAt;
			}
			await new Promise((resolve) => setTimeout(resolve, 50));
		}
		return assert.fail("no answer came");
	};
	await run("one");
	await step(Date.now() + MINUTE);
	await step(Date.now() + HOUR);
	assert.deepEqual(
		phone.notices().map(({ body, path }) => [body, path]),
		[["Something waits for you.", `/at/w/${session}?app=${CodingApp}`]],
	);
	await run("two");
	await step(Date.now() + MINUTE);
	assert.equal(phone.notices().length, 2);
	const answeredAt = await run("three");
	await as(reader, async (ctx) => {
		const row = session as unknown as WorkspaceId;
		await (await ctx.get(MyMarks, {})).set({ workspace: row, row, mark: ReadAt.name, value: answeredAt }, ctx);
	});
	await step(Date.now() + MINUTE);
	assert.equal(phone.notices().length, 2, "somebody read it");
});

it("keeps to the quiet hours and the day's most, and then tells of all in one notice", async () => {
	const phone = await device(owner);
	const start = new Date();
	start.setDate(start.getDate() + 1);
	const at = (day: number, hour: number) => new Date(start).setHours(hour, 0, 0, 0) + day * DAY;
	await setLooks({ quietFrom: 22, quietTo: 7, wakesPerDay: 1 });
	await ask((await newTalk()).session, "One?");
	await ask((await newTalk()).session, "Two?");
	await step(at(0, 23));
	await step(at(1, 6));
	assert.deepEqual(phone.notices(), []);
	await step(at(1, 7));
	const [notice, ...more] = phone.notices();
	assert.deepEqual(more, []);
	assert.equal(notice!.path, `/?app=${BotsApp}`);
	assert.equal(got.at(-1)!.headers.TTL, String(12 * 3_600), "gone before the next quiet hours");
	await ask((await newTalk()).session, "Three?");
	await step(at(1, 12));
	assert.equal(phone.notices().length, 1, "one a day");
	await step(at(2, 8));
	assert.equal(phone.notices().length, 2);
});

it("tries again while no push service takes it, and forgets a device that is gone", async () => {
	const phone = await device(owner);
	const old = await device(owner, "Chrome · Mac");
	statuses.set(phone.device.endpoint, 0);
	statuses.set(old.device.endpoint, 410);
	const { session } = await newTalk();
	const now = Date.now() + MINUTE;
	await ask(session);
	await step(now);
	assert.deepEqual(
		(await devicesOf(owner)).map(({ name, problem }) => [name, problem]),
		[["Safari · iPhone", "ENETDOWN"]],
	);
	await step(now + 1_000);
	assert.equal(phone.notices().length, 1, "not at once");
	statuses.delete(phone.device.endpoint);
	await step(now + MINUTE);
	await step(now + HOUR);
	assert.equal(phone.notices().length, 2);
	assert.equal((await devicesOf(owner))[0]!.problem, "");
});

it("keeps each person to their own devices and to what they may see", async () => {
	const guest = await signedIn(await person(t, { name: "Gus", in: [shop.project], role: "viewer" }, context));
	const phone = await device(owner);
	const theirs = await device(guest, "Firefox · Linux");
	const [own] = await devicesOf(owner);
	assert.deepEqual(
		(await devicesOf(guest)).map(({ name }) => name),
		["Firefox · Linux"],
	);
	await mine(guest, (held, ctx) => held.remove({ device: own!.device }, ctx));
	await assert.rejects(
		mine(guest, (held, ctx) => held.test({ device: own!.device }, ctx)),
		/no such device/,
	);
	assert.equal((await devicesOf(owner)).length, 1);
	assert.deepEqual(phone.notices(), []);
	// The address alone doesn't take a device over.
	const taken = { ...phone.device, auth: testBrowser("").device.auth };
	await assert.rejects(
		mine(guest, (held, ctx) => held.add(taken, ctx)),
		/another subscription/,
	);

	const talk = await newTalk();
	await ask(talk.session);
	await newJob(talk, "Only an Editor approves");
	await step(Date.now() + MINUTE);
	assert.equal(phone.notices().length, 1);
	assert.deepEqual(theirs.notices(), []);
	assert.deepEqual(await mine(guest, (held, ctx) => held.test({ device: held.devices.value[0]!.device }, ctx)), {
		kind: "sent",
	});
	assert.deepEqual(
		theirs.notices().map(({ body }) => body),
		["Notices work on this device."],
	);
	assert.ok(!JSON.stringify(await devicesOf(owner)).includes(phone.device.endpoint), "no page gets the address");
	await assert.rejects(as({ kind: "worker", session: talk.session }, noticesOf));
});

it("takes only a push service's address, from a sign-in that can end", async () => {
	const { device: good } = testBrowser("x");
	for (const endpoint of ["https://example.com/x", "http://web.push.apple.com/x", "https://127.0.0.1/x"])
		await assert.rejects(
			mine(owner, (held, ctx) => held.add({ ...good, endpoint }, ctx)),
			/not the address of a push service/,
		);
	await assert.rejects(
		mine(owner, (held, ctx) => held.add({ ...good, auth: "AAAA" }, ctx)),
		/not a subscription's keys/,
	);
	const { signIn: _none, ...without } = owner;
	await assert.rejects(
		mine(without, (held, ctx) => held.add(good, ctx)),
		/sign-in/,
	);
	assert.deepEqual(await devicesOf(owner), []);
});

it("ends with the sign-in, with the access and with the person", async () => {
	const ask1 = async () => ask((await newTalk()).session);
	const again = await signedIn(owner);
	const phone = await device(again);
	const signIns = <A>(act: (held: Awaited<ReturnType<typeof get>>, ctx: Call) => Promise<A>) =>
		asServer(async (ctx) => act(await get(ctx), ctx));
	const get = (ctx: Call) => ctx.get(SignIns, {});
	await ask1();
	await signIns((held, ctx) => held.revoke({ person: owner.person, signIn: again.signIn as SignInId }, ctx));
	await step(Date.now() + MINUTE);
	assert.deepEqual([phone.notices(), await devicesOf(owner)], [[], []]);

	const eve = await signedIn(await person(t, { name: "Eve", in: [pi], role: "admin" }, context));
	const hers = await device(eve);
	await ask1();
	await step(Date.now() + MINUTE);
	assert.equal(hers.notices().length, 1);
	await as(owner, async (ctx) => {
		const share = withTicks(await ctx.get(Workspace, { workspace: pi }), "share")!;
		await share.setRole({ party: { kind: "person", person: eve.person }, role: "none" }, ctx);
	});
	await ask1();
	await step(Date.now() + 2 * MINUTE);
	assert.equal(hers.notices().length, 1, "she sees nothing there any more");
	await as(owner, async (ctx) => (await ctx.get(AllPeople, {})).removePerson({ person: eve.person }, ctx));
	const left = () =>
		asServer(async (ctx) => (await (await ctx.get(NoticeStore, {})).devices.all.page({}, 9, ctx)).items);
	for (let tries = 0; tries < 100 && (await left()).some((row) => row.person === eve.person); tries++)
		await new Promise((resolve) => setTimeout(resolve, 50));
	assert.ok(!(await left()).some((row) => row.person === eve.person));
});

it("keeps the signing key in the vault alone, and devices and what was told over a restart", async () => {
	const phone = await device(owner);
	const { session } = await newTalk();
	await ask(session);
	const now = Date.now() + MINUTE;
	await step(now);
	assert.equal(phone.notices().length, 1);
	const key = await mine(owner, (held, ctx) => held.key({}, ctx));
	const { d } = await asServer(async (ctx) => {
		const { thing, token } = (await (await ctx.get(NoticeStore, {})).key({}, ctx))!;
		const value = await (await ctx.get(Secrets, {})).get({ thing, token }, ctx);
		return JSON.parse(new TextDecoder().decode(value)) as { d: string };
	});
	assert.ok(d.length > 40);
	assert.ok(!key.includes(d));
	const files = await readdir(t.dataDir, { recursive: true, withFileTypes: true });
	let read = 0;
	for (const file of files) {
		if (!file.isFile()) continue;
		const bytes = await readFile(join(file.parentPath, file.name));
		read++;
		assert.ok(!bytes.includes(d), `${file.name} holds the key`);
	}
	assert.ok(read > 0);
	t = await t.restart(context);
	assert.equal(await mine(owner, (held, ctx) => held.key({}, ctx)), key);
	assert.equal((await devicesOf(owner)).length, 1);
	await step(now + HOUR);
	assert.equal(phone.notices().length, 1);
	assert.deepEqual(t.errors, []);
});
