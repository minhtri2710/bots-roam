// Notices on a real server: what brings one, once, and what never does; whose devices they are, and what ends them. The
// push services are a stand-in. The time is given to each step, so that hours pass at once.
import assert from "node:assert/strict";
import { mkdir, readdir, readFile, rename } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { after, before, beforeEach, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	AllPeople,
	type Ctx,
	BACKGROUND_CONTEXT as context,
	type EpochMs,
	epochNow,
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
	uuidv7,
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
import { giveBriefs } from "../../brief/brief.ts";
import { BriefStore, storedOf } from "../../brief/store.ts";
import { dayAt } from "../../brief/time.ts";
import { note } from "../../calendar/mark.ts";
import { CalendarStore } from "../../calendar/store.ts";
import {
	type BotId,
	BotKind,
	BotsApp,
	type CoordinatorId,
	CoordinatorKind,
	JobsForMe,
	SettingsKind,
} from "../../contract.ts";
import { rowNow } from "../../dream/places.ts";
import { followJob, followProposal } from "../../jobs/follow.ts";
import { JobStore, type Step } from "../../jobs/store.ts";
import { inboxOf } from "../../remind/remind.ts";
import { StopAll } from "../../stopall/contract.ts";
import { hasEnded, StopStore, stopNow } from "../../stopall/store.ts";
import { answerKey, jobKey, MyNotices, OnScreen, requestKey } from "../contract.ts";
import {
	answersOf,
	coordinatorSessions,
	eachApart,
	isReadByAny,
	mayName,
	mayTell,
	readUpTo,
	type Server,
	waitingFor,
} from "../matters.ts";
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
async function newTalk(input = {}, where = pi): Promise<{ coordinator: CoordinatorId; session: SessionId }> {
	const session = await newSession(where, input);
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

/** Such a session whose model says `script`, an answer for each run. */
async function newTeller(script: string[], where = pi) {
	const provider = await testModelProvider(t, { workspace: pi, by: owner, script }, context);
	return newTalk({ model: { provider, model: ids.model("faux-1"), thinking: "off" } }, where);
}
/** One more run that nobody is there for; the time of its answer. */
async function run(session: SessionId): Promise<EpochMs> {
	const answered = async () => (await asServer((ctx) => rowNow(session, ctx)))!;
	const last = (await answered()).summary?.answeredAt ?? 0;
	const author = { kind: "plugin", plugin: "beowulf.bots", name: "Bots" } as never;
	const sent = { text: "Go on.", author, requestId: `run-${++made}`, whenBusy: "followUp" } as const;
	await asServer(async (ctx) => (await ctx.get(SessionControl, { session })).send(sent, ctx));
	for (let tries = 0; tries < 400; tries++) {
		const { summary } = await answered();
		if (summary?.run === "idle" && summary.busy === 0 && summary.answeredAt > last) return summary.answeredAt;
		await new Promise((resolve) => setTimeout(resolve, 50));
	}
	return assert.fail("no answer came");
}
/** `who` has read `session` up to `value`, as its page tells. */
const reads = (who: Who, session: SessionId, value: EpochMs) =>
	as(who, async (ctx) => {
		const row = session as unknown as WorkspaceId;
		await (await ctx.get(MyMarks, {})).set({ workspace: row, row, mark: ReadAt.name, value }, ctx);
	});
const guestOf = async (name: string, workspace: WorkspaceId, role: "viewer" | "editor" = "viewer") =>
	signedIn(await person(t, { name, in: [workspace], role }, context));
const storeOf = <A>(act: (store: Awaited<ReturnType<typeof getStore>>, ctx: Call) => Promise<A>) =>
	asServer(async (ctx) => act(await getStore(ctx), ctx));
const getStore = (ctx: Call) => ctx.get(NoticeStore, {});

let shop: { project: WorkspaceId; bot: BotId };
async function newJob(
	talk: Awaited<ReturnType<typeof newTalk>>,
	title: string,
	to?: Step,
	own = false,
): Promise<string | null> {
	return asServer(async (ctx) => {
		const store = await ctx.get(JobStore, {});
		const job = {
			...{ ...shop, projectName: "Shop", coordinator: talk.coordinator, coordinatorName: "Goat" },
			...{ asker: talk.session, title, goal: "Make it fast.", doneWhen: "It opens at once." },
		};
		const { id } = await store.ask({ job, state: "asked", max: 99 }, ctx);
		if (to === undefined) await followJob(id, t.host, ctx);
		else await store.step({ id, from: ["asked"], to }, ctx);
		return own ? id : (await store.jobs.one.page({ id }, 1, ctx)).items[0]!.request;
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
		"without a session: the page that has the job",
	);
});

it("leads from a job that ended to its session", async () => {
	const phone = await device(owner);
	const session = await newSession(shop.project);
	await newJob(await newTalk(), "Fix the total", { state: "failed", why: "run-failed", session });
	await step(Date.now() + 11 * MINUTE);
	assert.deepEqual(
		phone.notices().map(({ path }) => path),
		[`/at/w/${session}?app=${CodingApp}`],
	);
});

it("tells nothing of a job while it is stopping, nor who pressed Stop of the stop", async () => {
	const other = await guestOf("Eda", shop.project, "editor");
	const [phone, theirs] = [await device(owner), await device(other)];
	const count = () => [phone, theirs].map((one) => one.notices().length);
	const talk = await newTalk();
	const stopping = { state: "stopping", why: "run-stopped", stopAt: Date.now() as EpochMs } as const;
	const jobOf = async (title: string, to: Step) => (await newJob(talk, title, to, true))!;
	const mineId = await jobOf("Stopped by me", { ...stopping, stoppedBy: owner.person });
	const going = await jobOf("Still stopping", { ...stopping, stoppedBy: other.person, left: "helper" });
	await step(Date.now() + HOUR);
	assert.deepEqual(count(), [0, 0], "while they are stopping");

	const rested = (id: string) =>
		asServer(async (ctx) => (await ctx.get(JobStore, {})).rested({ id, at: stopping.stopAt }, ctx));
	await rested(mineId);
	await step(Date.now() + HOUR);
	assert.deepEqual(count(), [0, 1], "the other editor alone");
	const at = { workspace: talk.session as unknown as WorkspaceId, thing: talk.coordinator };
	await as({ kind: "worker", session: talk.session }, async (ctx) => {
		const work = withTicks(await ctx.get(CoordinatorKind.contract, at), "work")!;
		await work.askPerson({ matter: mineId, what: "Shall I go on?", why: "You stopped it." }, ctx);
	});
	await step(Date.now() + HOUR);
	assert.equal(count()[0], 1, "what is asked about it is new");

	const byNobody = await jobOf("Stopped in its session", { ...stopping, stoppedBy: null });
	await rested(byNobody);
	await step(Date.now() + 2 * HOUR);
	assert.equal(count()[0], 2, "whose stop it was isn't known");
	// Else it ends by itself a minute later, and brings a later test its notice.
	assert.equal((await rested(going))?.state, "stopped");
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
	const { session } = await newTeller(["The cart is fast now.", "The prices are right.", "All is quiet."]);
	const phone = await device(owner);
	const reader = await guestOf("Rita", pi);
	await run(session);
	await step(Date.now() + MINUTE);
	await step(Date.now() + HOUR);
	assert.deepEqual(
		phone.notices().map(({ body, path }) => [body, path]),
		[["Something waits for you.", `/at/w/${session}?app=${CodingApp}`]],
	);
	await run(session);
	await step(Date.now() + MINUTE);
	assert.equal(phone.notices().length, 2);
	await reads(reader, session, await run(session));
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

it("tells the owner whoever else is signed in, and each what they may open alone", async () => {
	const guest = await guestOf("Gil", shop.project, "editor");
	const nobody = await signedIn(await person(t, { name: "Nia" }, context));
	const [phone, theirs, none] = [await device(owner), await device(guest), await device(nobody)];
	const { session } = await newTeller(["Done.", "Done again."]);
	await run(session);
	await step(Date.now() + MINUTE);
	assert.equal(phone.notices().length, 1, "the answer");
	const row = (await asServer((ctx) => rowNow(session, ctx)))!;
	const upTo = (who: Who) => asServer((ctx) => readUpTo(who.person, { session, place: row.parent }, t.host, ctx));
	assert.deepEqual([await upTo(owner), await upTo(guest), await upTo(nobody)], [0, undefined, undefined]);
	await ask((await newTalk()).session);
	await step(Date.now() + 2 * MINUTE);
	assert.equal(phone.notices().length, 2, "a later question");
	assert.deepEqual([theirs.notices(), none.notices()], [[], []]);
	await ask((await newTalk({}, shop.project)).session);
	await step(Date.now() + 3 * MINUTE);
	assert.deepEqual(
		[phone, theirs, none].map((one) => one.notices().length),
		[3, 1, 0],
	);
});

it("counts what a guest read where they may open it, and tells them of an answer there", async () => {
	const guest = await guestOf("Gem", shop.project);
	const { session } = await newTeller(["Done.", "Done again."], shop.project);
	const [phone, theirs] = [await device(owner), await device(guest)];
	await run(session);
	await step(Date.now() + MINUTE);
	assert.deepEqual(
		[phone, theirs].map((one) => one.notices().length),
		[1, 1],
	);
	await reads(guest, session, await run(session));
	await step(Date.now() + MINUTE);
	assert.deepEqual(
		[phone, theirs].map((one) => one.notices().length),
		[1, 1],
	);
});

it("tells of an answer who was given that session alone", async () => {
	const { session } = await newTeller(["Done."]);
	const guest = await guestOf("Sol", session as unknown as WorkspaceId);
	const theirs = await device(guest);
	await run(session);
	await step(Date.now() + MINUTE);
	assert.equal(theirs.notices().length, 1);
});

it("tells a device nothing of before it was turned on, also beside an older one", async () => {
	const phone = await device(owner);
	const { session } = await newTalk();
	await ask(session);
	const mac = await device(owner, "Chrome · Mac");
	await step(Date.now() + MINUTE);
	assert.deepEqual(
		[phone, mac].map((one) => one.notices().length),
		[1, 0],
	);
	await ask((await newTalk()).session);
	await step(Date.now() + 2 * MINUTE);
	assert.deepEqual(
		[phone, mac].map((one) => one.notices().length),
		[2, 1],
	);
});

it("sends again to the one device whose service refused, eight times at most", async () => {
	const [phone, mac] = [await device(owner), await device(owner, "Chrome · Mac")];
	const count = () => [phone, mac].map((one) => one.notices().length);
	statuses.set(mac.device.endpoint, 503);
	await ask((await newTalk()).session);
	const now = Date.now() + MINUTE;
	await step(now);
	await step(now + 1_000);
	assert.deepEqual(count(), [1, 1], "not at once");
	statuses.delete(mac.device.endpoint);
	await step(now + MINUTE);
	await step(now + HOUR);
	assert.deepEqual(count(), [1, 2], "once more, and to that one alone");
	assert.deepEqual(mac.notices()[1], mac.notices()[0]);

	statuses.set(mac.device.endpoint, 503);
	await ask((await newTalk()).session);
	for (let hour = 2; hour < 12; hour++) await step(now + hour * HOUR);
	assert.deepEqual(count(), [2, 10]);
});

it("sends no more to that device once it is answered or seen, nor in the quiet hours", async () => {
	const [, mac] = [await device(owner), await device(owner, "Chrome · Mac")];
	const at = (hour: number) => new Date().setHours(24 + hour, 0, 0, 0);
	await setLooks({ quietFrom: 22, quietTo: 7 });
	statuses.set(mac.device.endpoint, 503);
	const asked: RequestId[] = [];
	for (let one = 0; one < 3; one++) asked.push(await ask((await newTalk()).session));
	await step(at(21));
	assert.equal(mac.notices().length, 1);
	statuses.delete(mac.device.endpoint);
	await step(at(23));
	assert.equal(mac.notices().length, 1);
	await answer(owner, asked[0]!);
	await mine(owner, (held, ctx) => held.saw({ keys: [requestKey(asked[1]!)] }, ctx));
	await step(at(24 + 8));
	assert.equal(mac.notices().length, 2);
	assert.match(mac.notices()[1]!.path!, /^\/at\/w\//, "one matter is left, so it leads there");
});

it("still owes that device what the quiet hours of one place held back when it takes something else", async () => {
	const [, mac] = [await device(owner), await device(owner, "Chrome · Mac")];
	const by = { kind: "person", person: owner.person } as const;
	const settings = await asServer(async (ctx) => {
		const own = { workspace: shop.project, name: "Bots", input: {}, by };
		const { thing } = await makeThing(await ctx.get(Things, {}), SettingsKind, own, ctx);
		const held = await ctx.get(SettingsKind.contract, { workspace: shop.project, thing });
		await withTicks(held, "edit")!.set({ looks: { quietFrom: 22, quietTo: 7 } }, ctx);
		return thing;
	});
	const at = (hour: number) => new Date().setHours(24 + hour, 0, 0, 0);
	statuses.set(mac.device.endpoint, 503);
	await ask((await newTalk({}, shop.project)).session);
	await step(at(21));
	statuses.delete(mac.device.endpoint);
	await ask((await newTalk()).session);
	await step(at(23));
	assert.equal(mac.notices().length, 2, "the other place's");
	await step(at(24 + 8));
	assert.equal(mac.notices().length, 3, "and in the morning what it lacked");
	await as(owner, async (ctx) => {
		const place = withTicks(await ctx.get(Workspace, { workspace: shop.project }), "move")!;
		await place.removeThing({ thing: settings as never }, ctx);
	});
});

it("says nothing of what a session with a calendar's mark wrote or is called, also where details are on", async () => {
	const phone = await device(owner);
	await mine(owner, (held, ctx) => held.showDetails({ details: true }, ctx));
	const marks = (session: SessionId, mark: "full" | "light") => asServer((ctx) => note(session, mark, ctx));
	const failed = { state: "failed", why: "run-failed" } as const;
	const removed = (session: SessionId) =>
		asServer(async (ctx) => {
			const above = withTicks(await ctx.get(Workspace, { workspace: pi }), "move")!;
			await above.removeWorkspace({ workspace: session as unknown as WorkspaceId }, ctx);
		});
	const asks = async (session: SessionId, coordinator: CoordinatorId, matter: string) => {
		const at = { workspace: session as unknown as WorkspaceId, thing: coordinator };
		await as({ kind: "worker", session }, async (ctx) => {
			const work = withTicks(await ctx.get(CoordinatorKind.contract, at), "work")!;
			await work.askPerson({ matter, what: "Dentist at nine?", why: "W." }, ctx);
		});
	};
	const cases: [string, (mark: "full" | "light" | null) => Promise<unknown>, RegExp][] = [
		[
			"a question",
			async (mark) => {
				const { session } = await newTalk();
				if (mark) await marks(session, mark);
				await ask(session, "Dentist at nine?");
			},
			/Dentist/,
		],
		[
			"what the coordinator asks its person",
			async (mark) => {
				const { session, coordinator } = await newTalk();
				if (mark) await marks(session, mark);
				await asks(session, coordinator, "x");
			},
			/Dentist/,
		],
		[
			"an answer, by the session's name",
			async (mark) => {
				const { session } = await newTeller(["Done."]);
				await asServer(async (ctx) => {
					const place = await ctx.get(Workspace, { workspace: session as unknown as WorkspaceId });
					await withTicks(place, "rename")!.setName({ name: "Dentist at nine" }, ctx);
				});
				if (mark) await marks(session, mark);
				await run(session);
			},
			/Dentist/,
		],
		[
			"a job to approve",
			async (mark) => {
				const talk = await newTalk();
				if (mark) await marks(talk.session, mark);
				await newJob(talk, "Dentist at nine");
			},
			/Dentist/,
		],
		[
			"a job that failed, by who asked",
			async (mark) => {
				const talk = await newTalk();
				if (mark) await marks(talk.session, mark);
				await newJob(talk, "Dentist at nine", failed);
			},
			/Dentist/,
		],
		[
			"a job that failed, by who worked on it and was deleted",
			async (mark) => {
				const session = await newSession();
				if (mark) await marks(session, mark);
				await newJob(await newTalk(), "Dentist at nine", { ...failed, session });
				await removed(session);
				await new Promise((resolve) => setTimeout(resolve, 500));
			},
			/Dentist/,
		],
		[
			"a question about a job, by who closed it",
			async (mark) => {
				const [talk, closer] = [await newTalk(), await newSession()];
				if (mark) await marks(closer, mark);
				const closed = { outcome: "dropped", by: { kind: "agent", session: closer }, note: "" } as const;
				const job = await newJob(talk, "T", { state: "closed", closed }, true);
				await asks(talk.session, talk.coordinator, job!);
			},
			/Dentist/,
		],
	];
	for (const [what, happens, words] of cases)
		for (const mark of [null, "light", "full"] as const) {
			const before = phone.notices().length;
			await happens(mark);
			// Past what a job's end is held back, and before the next case.
			await step(Date.now() + 11 * MINUTE);
			const [notice, ...more] = phone.notices().slice(before);
			assert.deepEqual(more, [], what);
			const said = JSON.stringify(notice);
			if (mark === null) assert.match(said, words, what);
			else {
				assert.deepEqual([notice!.title, notice!.body], ["Bots", "Something waits for you."], `${what}: ${mark}`);
				assert.doesNotMatch(said, words, what);
			}
			assert.match(notice!.path!, /^\/at\/w\//, what);
		}
});

it("says how many things wait where details are on, a marked session's among them", async () => {
	const phone = await device(owner);
	await mine(owner, (held, ctx) => held.showDetails({ details: true }, ctx));
	const [one, two] = [await newTalk(), await newTalk()];
	await asServer((ctx) => note(one.session, "full", ctx));
	for (const { session } of [one, two]) await ask(session, "Dentist at nine?");
	await step(Date.now() + MINUTE);
	assert.deepEqual(
		phone.notices().map(({ title, body }) => [title, body]),
		[["Bots", "2 things wait for you."]],
	);
});

it("leaves the details out when it can't be read whether there is a mark", async () => {
	const { session } = await newTalk();
	await ask(session, "Dentist at nine?");
	await asServer(async (ctx) => {
		const talks = (await coordinatorSessions(t.host, ctx)).filter((one) => one.session === session);
		const [matter] = (await waitingFor(owner.person, talks, t.host, ctx)).filter(({ shownAt }) =>
			shownAt.includes(session),
		);
		assert.equal(await mayTell(matter!, t.host, ctx), true);
		const broken: Server = {
			root: ((act: (own: Call) => Promise<unknown>, at: Call) =>
				t.host.root((own: Call) => {
					const get = own.get.bind(own) as (contract: { name: string }, params: object) => unknown;
					const value = (contract: { name: string }, params: object) => {
						if (contract.name === CalendarStore.name) throw new Error("broken");
						return get(contract, params);
					};
					return act(Object.defineProperty(own, "get", { value }));
				}, at)) as Server["root"],
		};
		assert.equal(await mayTell(matter!, broken, ctx), false);
	});
});

it("names no request to apply a text that was replaced since, whoever proposed the one in its place", async () => {
	const { coordinator } = await newTalk();
	const [marked, clean] = [await newSession(), await newSession()];
	await asServer((ctx) => note(marked, "full", ctx));
	/** Has `session` propose, and gives the request a person gets. */
	const propose = (session: SessionId) =>
		asServer(async (ctx) => {
			const proposal = {
				...{
					id: uuidv7(),
					session,
					at: epochNow(),
					why: "W.",
					request: null,
					state: "open" as const,
					by: null,
					note: "",
				},
				...{ now: { role: "", soul: "" }, next: { role: "", soul: "Dentist at nine." } },
			} as const;
			const store = await ctx.get(JobStore, {});
			await store.propose({ thing: coordinator, coordinator: true, name: "Goat", rev: 0, proposal }, ctx);
			const now = async () => (await store.proposals.of.page({ thing: coordinator }, 1, ctx)).items[0]!;
			await followProposal(await now(), ctx);
			return (await now()).proposal.request!;
		});
	const named = (request: RequestId) =>
		asServer(async (ctx) => {
			const view = (await inboxOf(owner.person, t.host, ctx)).find((one) => one.request === request);
			assert.ok(view, "it is still open");
			return mayName(view, t.host, ctx);
		});
	const first = await propose(marked);
	assert.equal(await named(first), false, "a marked session's");
	const second = await propose(clean);
	assert.deepEqual(
		[await named(first), await named(second)],
		[false, true],
		"replaced by one of a session without a mark",
	);
	const third = await propose(marked);
	assert.deepEqual(
		[await named(second), await named(third)],
		[false, false],
		"whose a replaced one was can't be told",
	);
});

it("cuts a long question between whole characters", async () => {
	const phone = await device(owner);
	await mine(owner, (held, ctx) => held.showDetails({ details: true }, ctx));
	const family = "👨‍👩‍👧‍👦";
	await ask((await newTalk()).session, `${"a".repeat(155)}${family} and more`);
	await step(Date.now() + MINUTE);
	const { body } = phone.notices()[0]!;
	assert.match(body!, /^.*a+…$/u);
	assert.ok(body!.length > 100 && body!.length <= 161, String(body!.length));
});

it("lets a notice wait at its service until the quiet hours only", async () => {
	await device(owner);
	await setLooks({ quietFrom: 22, quietTo: 7 });
	await ask((await newTalk()).session);
	await step(new Date().setHours(24 + 21, 30, 0, 0));
	assert.equal(got.at(-1)!.headers.TTL, "1800");
});

it("makes one notice of an answer and the question that came with it", async () => {
	const phone = await device(owner);
	const { session } = await newTeller(["I have a question."]);
	const answeredAt = await run(session);
	const request = await ask(session);
	await step(Date.now() + MINUTE);
	assert.deepEqual(
		phone.notices().map(({ path }) => path),
		[`/at/w/${session}?app=${CodingApp}`],
	);
	// By what is stored: a reply has the session answer anew, and that answer may get a notice of its own.
	const told = await storeOf(
		async (store, ctx) => (await store.told.of.page({ person: owner.person }, 100, ctx)).items,
	);
	const sentOf = (key: string) => told.find((one) => one.key === key)?.sent;
	assert.equal(sentOf(requestKey(request)), true, "the notice is the question's");
	assert.equal(sentOf(answerKey(session, answeredAt)), false, "the answer is told with it");
	await step(Date.now() + HOUR);
	assert.equal(phone.notices().length, 1);
});

it("tells of the answer after all when its question was answered before a notice went", async () => {
	const phone = await device(owner);
	const { session } = await newTeller(["I have a question."]);
	await run(session);
	const request = await ask(session);
	await step(Date.now());
	await answer(owner, request);
	await step(Date.now() + HOUR);
	assert.equal(phone.notices().length, 1);
});

it("makes one notice of a job that ended and what its coordinator asks about it", async () => {
	const phone = await device(owner);
	const talk = await newTalk();
	const id = await newJob(talk, "Fix the tax", { state: "failed", why: "run-failed" }, true);
	const at = { workspace: talk.session as unknown as WorkspaceId, thing: talk.coordinator };
	await as({ kind: "worker", session: talk.session }, async (ctx) => {
		const work = withTicks(await ctx.get(CoordinatorKind.contract, at), "work")!;
		await work.askPerson({ matter: id!, what: "Try again?", why: "It failed." }, ctx);
	});
	await step(Date.now() + MINUTE);
	await step(Date.now() + HOUR);
	const [notice, ...more] = phone.notices();
	assert.deepEqual(more, []);
	assert.ok(notice!.path!.startsWith(`/at/w/${talk.session}/-/~inbox/`), "to the question, not the job");
});

it("waits with an answer while its session is still busy", async () => {
	const { session } = await newTeller(["Done."]);
	await run(session);
	const row = (await asServer((ctx) => rowNow(session, ctx)))!;
	assert.equal(answersOf([row]).length, 1);
	assert.equal(answersOf([{ ...row, summary: { ...row.summary!, busy: 1 } }]).length, 0);
	assert.equal(answersOf([{ ...row, summary: { ...row.summary!, run: "busy" } }]).length, 0);
});

it("counts a notice of several matters as one of the day's", async () => {
	const phone = await device(owner);
	await setLooks({ wakesPerDay: 2 });
	for (let one = 0; one < 3; one++) await ask((await newTalk()).session);
	const now = Date.now() + MINUTE;
	await step(now);
	await ask((await newTalk()).session);
	await step(now + MINUTE);
	assert.equal(phone.notices().length, 2);
	await ask((await newTalk()).session);
	await step(now + 2 * MINUTE);
	assert.equal(phone.notices().length, 2);
});

it("takes a browser that somebody else signs in with as a new device of theirs", async () => {
	const shared = await device(owner);
	const other = await guestOf("Ora", pi, "editor");
	const early = requestKey(await ask((await newTalk()).session));
	const waiting = await asServer(async (ctx) =>
		waitingFor(other.person, await coordinatorSessions(t.host, ctx), t.host, ctx),
	);
	assert.ok(
		waiting.some(({ keys }) => keys.includes(early)),
		"it waits for them too",
	);
	await mine(other, (held, ctx) => held.add(shared.device, ctx));
	assert.deepEqual([(await devicesOf(owner)).length, (await devicesOf(other)).length], [0, 1]);
	await step(Date.now() + MINUTE);
	assert.deepEqual(shared.notices(), []);
	await ask((await newTalk()).session);
	await step(Date.now() + 2 * MINUTE);
	assert.equal(shared.notices().length, 1);
});

it("keeps ten devices of a person at most, and none signed up with another key", async () => {
	for (let one = 0; one < 10; one++) await device(owner, String(one));
	await assert.rejects(device(owner, "eleventh"), /too many devices/);
	const [first] = await storeOf(
		async (store, ctx) => (await store.devices.of.page({ person: owner.person }, 10, ctx)).items,
	);
	const { device: _id, addedAt: _at, problem: _none, ...again } = first!;
	await storeOf((store, ctx) => store.add(again, ctx));
	assert.equal((await devicesOf(owner)).length, 10, "one of them again is no other");
	await storeOf(async (store, ctx) => store.setKey((await store.key({}, ctx))!, ctx));
	assert.deepEqual(await devicesOf(owner), []);
});

it("keeps no one's notice back for a device, a coordinator or a list that fails", async () => {
	const phone = await device(owner);
	const { signIn } = owner as { signIn: string };
	const bad = { ...testBrowser("bad").device, p256dh: "AAAA", person: owner.person, contact: "", signIn };
	await storeOf((store, ctx) => store.add(bad, ctx));
	const [one, two] = [await newTalk(), await newTalk()];
	const request = await ask(one.session);
	await step(Date.now() + MINUTE);
	assert.equal(phone.notices().length, 1);

	const { session: read } = await newTeller(["Done."]);
	const reader = await guestOf("Rob", pi);
	await reads(reader, read, await run(read));

	/** The server, whose reads fail where `fails` says. */
	const but = (fails: (params: { thing?: string }, name: string) => boolean): Server => ({
		root: ((act: (ctx: Call) => Promise<unknown>, at: Call, options: object) =>
			t.host.root(
				(ctx: Call) => {
					const get = ctx.get.bind(ctx) as (contract: { name: string }, params: object) => unknown;
					const value = (contract: { name: string }, params: object) => {
						if (fails(params, contract.name)) throw new Error("broken");
						return get(contract, params);
					};
					return act(Object.defineProperty(ctx, "get", { value }));
				},
				at,
				options,
			)) as Server["root"],
	});
	await asServer(async (ctx) => {
		const talks = await coordinatorSessions(
			but(({ thing }) => thing === one.coordinator),
			ctx,
		);
		const sessions = talks.map(({ session }) => session);
		assert.deepEqual([sessions.includes(one.session), sessions.includes(two.session)], [false, true]);
		const all = await coordinatorSessions(t.host, ctx);
		const noJobs = but((_params, name) => name === JobsForMe.name);
		const [answer] = answersOf(all.filter(({ session }) => session === read));
		const [mine, theirs] = [owner.person, reader.person];
		assert.equal(await isReadByAny([mine, theirs], answer!, t.host, ctx), true);
		const noMarks = but((_params, name) => name === Workspace.name);
		assert.equal(await isReadByAny([mine, theirs], answer!, noMarks, ctx), false, "in doubt it is unread");
		const waiting = await waitingFor(owner.person, all, noJobs, ctx);
		assert.ok(waiting.some(({ keys }) => keys.includes(requestKey(request))));
	});
});

it("lets nobody but a person say what is on screen", async () => {
	const { session } = await newTalk();
	const at = { workspace: session as unknown as WorkspaceId, inbox: false };
	await as(owner, (ctx) => ctx.get(OnScreen, at));
	await assert.rejects(as({ kind: "worker", session }, (ctx) => ctx.get(OnScreen, at)));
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
		// SQLite takes its own passing files away while we read.
		const bytes = await readFile(join(file.parentPath, file.name)).catch((error: NodeJS.ErrnoException) => {
			if (error.code !== "ENOENT") throw error;
		});
		if (bytes === undefined) continue;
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

it("tells each device once when the vault that failed works again", async () => {
	const devices = [await device(owner), await device(owner, "Chrome · Mac")];
	const count = () => devices.map((one) => one.notices().length);
	// The key is read from the vault anew after a start.
	t = await t.restart(context);
	await ask((await newTalk()).session);
	const { dataDir } = t;
	const beside = await readdir(dirname(dataDir));
	const vaults = beside.filter((name) => name.startsWith(`.${basename(dataDir)}.secrets-key-`));
	assert.ok(vaults.length > 0);
	const move = async (from: string, to: string) => {
		for (const vault of vaults) await rename(join(dirname(dataDir), vault, from), join(dirname(dataDir), vault, to));
	};
	const now = Date.now() + MINUTE;
	await move("key", "away");
	try {
		await step(now);
	} finally {
		await move("away", "key");
	}
	assert.deepEqual(count(), [0, 0]);
	await step(now + 1_000);
	assert.deepEqual(count(), [0, 0], "each rests as after any failure");
	await step(now + MINUTE);
	await step(now + HOUR);
	assert.deepEqual(count(), [1, 1]);
	assert.equal((await devicesOf(owner)).length, 2);
});

it("gives no notice of a daily brief that came", async () => {
	const phone = await device(owner);
	const { coordinator, session } = await newTalk();
	// The brief goes only where its owner alone reads.
	await as(owner, async (ctx) => {
		const place = await ctx.get(Workspace, { workspace: session as unknown as WorkspaceId });
		await withTicks(place, "share")!.setPrivate({ private: true }, ctx);
	});
	await newJob({ coordinator, session }, "Finished one", {
		state: "closed",
		closed: { outcome: "accepted", by: { kind: "plugin" }, note: "" },
	});
	const now = Date.now();
	await asServer(async (ctx) => {
		const since = (now - DAY) as EpochMs;
		const row = { coordinator, person: owner.person, on: true, minute: 0, zone: "UTC", language: "en" } as const;
		const last = { day: dayAt(now - DAY, "UTC"), since, last: null, broken: "", pending: null };
		await (await ctx.get(BriefStore, {})).put({ ...row, ...last }, ctx);
		await giveBriefs(now, t.host, ctx);
	});
	assert.ok((await asServer((ctx) => storedOf(coordinator, ctx)))!.last, "it was given");
	for (const later of [MINUTE, HOUR]) await step(Date.now() + later);
	// Another test's job may be told.
	assert.deepEqual(
		phone.notices().filter(({ path }) => path!.includes(session)),
		[],
	);
	const told = await storeOf(
		async (store, ctx) => (await store.told.of.page({ person: owner.person }, 100, ctx)).items,
	);
	assert.deepEqual(
		told.filter(({ key }) => key.includes(session)),
		[],
	);
});

it("gives who pressed Stop all work no notice of any job that this ends", async () => {
	await device(owner);
	const states = ["running", "waiting", "opening"] as const;
	const made: string[] = [];
	for (const state of states) {
		const session = await newSession(shop.project);
		made.push((await newJob(await newTalk(), `Was ${state}`, { state, session }, true))!);
	}
	const press = (what: "stop" | "goOn") => as(owner, async (ctx) => (await ctx.get(StopAll, {}))[what](ctx));
	await press("stop");
	// Stored here, it is seen by the server's own loop within a minute only.
	await asServer((ctx) => followJob(made[2]!, t.host, ctx));
	for (let tries = 0; ; tries++) {
		const stop = await asServer(stopNow);
		if (stop !== undefined && hasEnded(stop)) break;
		assert.ok(tries < 400, "it never ended");
		await new Promise((resolve) => setTimeout(resolve, 50));
	}
	const ended = await asServer(async (ctx) => {
		const { jobs } = await ctx.get(JobStore, {});
		return Promise.all(made.map(async (id) => (await jobs.one.page({ id }, 1, ctx)).items[0]!));
	});
	for (const { title, state } of ended) assert.ok(state === "stopped" || state === "failed", `${title}: ${state}`);
	await step(Date.now() + HOUR);
	await press("goOn");
	await step(Date.now() + 2 * HOUR);
	// Another test's job, which somebody else stopped, may be told.
	const told = await storeOf(
		async (store, ctx) => (await store.told.of.page({ person: owner.person }, 100, ctx)).items,
	);
	assert.deepEqual(
		told.filter(({ key }) => made.some((id) => key.includes(id))),
		[],
	);
});

it("keeps the mark of Stop all work to the job it kept from opening, and tells of one asked for anew", async () => {
	const other = await guestOf("Ola", shop.project, "editor");
	await device(owner);
	const talk = await newTalk();
	const rowOf = (id: string) =>
		asServer(async (ctx) => (await (await ctx.get(JobStore, {})).jobs.one.page({ id }, 1, ctx)).items[0]!);
	const follow = (id: string) => asServer((ctx) => followJob(id, t.host, ctx));
	const pause = (paused: boolean) =>
		as(other, async (ctx) => {
			const bot = await ctx.get(BotKind.contract, { workspace: shop.project, thing: shop.bot });
			await withTicks(bot, "edit")!.pause({ paused }, ctx);
		});
	const first = (await newJob(talk, "Kept from opening", { state: "opening" }, true))!;
	const press = (what: "stop" | "goOn") => as(owner, async (ctx) => (await ctx.get(StopAll, {}))[what](ctx));
	await press("stop");
	await follow(first);
	await press("goOn");
	const kept = await rowOf(first);
	assert.deepEqual([kept.state, kept.why, kept.stoppedBy], ["failed", "paused", owner.person]);

	// Nothing opens it again: neither the loop, nor an approval, nor a Stop.
	await follow(first);
	assert.equal(await asServer(async (ctx) => (await ctx.get(JobStore, {})).begin({ id: first, max: 99 }, ctx)), null);
	await assert.rejects(
		as(owner, async (ctx) => {
			const bot = await ctx.get(BotKind.contract, { workspace: shop.project, thing: shop.bot });
			await withTicks(bot, "edit")!.stopJob({ job: first }, ctx);
		}),
		/isn't running/,
	);
	const { tell: _told, ...still } = await rowOf(first);
	const { tell: _tell, ...then } = kept;
	assert.deepEqual(still, then);

	// So it is asked for anew, as another job.
	const paused = (await newJob(talk, "Kept from opening", { state: "opening" }, true))!;
	await pause(true);
	await follow(paused);
	await pause(false);
	const broken = (await newJob(talk, "Kept from opening", { state: "failed", why: "run-failed" }, true))!;
	for (const [id, why] of [
		[paused, "paused"],
		[broken, "run-failed"],
	] as const) {
		const row = await rowOf(id);
		assert.deepEqual([row.state, row.why, row.stoppedBy, row.stopAt], ["failed", why, null, null]);
	}
	await step(Date.now() + HOUR);
	const told = await storeOf(
		async (store, ctx) => (await store.told.of.page({ person: owner.person }, 100, ctx)).items,
	);
	assert.deepEqual(
		[first, paused, broken].map((id) => told.some(({ key }) => key.includes(id))),
		[false, true, true],
	);
});

it("marks no job asked for after Go on, while what was stopped before still ends", async () => {
	const talk = await newTalk();
	const pause = (paused: boolean) =>
		as(owner, async (ctx) => {
			const bot = await ctx.get(BotKind.contract, { workspace: shop.project, thing: shop.bot });
			await withTicks(bot, "edit")!.pause({ paused }, ctx);
		});
	await asServer(async (ctx) => {
		const store = await ctx.get(StopStore, {});
		await store.begin({ by: owner.person, held: [shop.bot, talk.coordinator] as never }, ctx);
		await store.lift({ opened: [] }, ctx);
	});
	const id = (await newJob(talk, "Asked for after Go on", { state: "opening" }, true))!;
	await pause(true);
	const before = await asServer(stopNow);
	await asServer((ctx) => followJob(id, t.host, ctx));
	await pause(false);
	assert.equal(before?.lifted, true, "it is still ending");
	const row = await asServer(
		async (ctx) => (await (await ctx.get(JobStore, {})).jobs.one.page({ id }, 1, ctx)).items[0]!,
	);
	assert.deepEqual([row.state, row.why, row.stoppedBy, row.stopAt], ["failed", "paused", null, null]);
});

/** What the coordinator of `talk` asks its person about `matter`. */
const askAbout = (talk: Awaited<ReturnType<typeof newTalk>>, matter: string) =>
	as({ kind: "worker", session: talk.session }, async (ctx) => {
		const at = { workspace: talk.session as unknown as WorkspaceId, thing: talk.coordinator };
		const work = withTicks(await ctx.get(CoordinatorKind.contract, at), "work")!;
		await work.askPerson({ matter, what: "Try again?", why: "It failed." }, ctx);
	});
const FAILED = { state: "failed", why: "run-failed" } as const;
const passing = () => new Promise((resolve) => setTimeout(resolve, 5));

it("tells of a question about a job that was seen or told before", async () => {
	for (const how of ["seen", "told"]) {
		const phone = await device(owner);
		const talk = await newTalk();
		const id = (await newJob(talk, `Fix the cart, ${how}`, FAILED, true))!;
		if (how === "told") await step(Date.now() + 11 * MINUTE);
		else {
			const row = await asServer(
				async (ctx) => (await (await ctx.get(JobStore, {})).jobs.one.page({ id }, 1, ctx)).items[0]!,
			);
			await mine(owner, (held, ctx) => held.saw({ keys: [jobKey(row)] }, ctx));
		}
		const before = phone.notices().length;
		assert.equal(before, how === "told" ? 1 : 0);
		await askAbout(talk, id);
		await step(Date.now() + 12 * MINUTE);
		await step(Date.now() + HOUR);
		assert.equal(phone.notices().length, before + 1, how);
		assert.ok(phone.notices().at(-1)!.path!.startsWith(`/at/w/${talk.session}/-/~inbox/`), "to the question");
	}
});

it("tells each device of a question about a job that ended before the device was turned on", async () => {
	const phone = await device(owner);
	const talk = await newTalk();
	const id = (await newJob(talk, "Fix the cart", FAILED, true))!;
	await passing();
	const mac = await device(owner, "Chrome · Mac");
	await passing();
	await askAbout(talk, id);
	await step(Date.now() + MINUTE);
	await step(Date.now() + HOUR);
	assert.deepEqual([phone.notices().length, mac.notices().length], [1, 1]);
});

it("tells the only device of a question about a job that ended before it was turned on", async () => {
	const talk = await newTalk();
	const id = (await newJob(talk, "Fix the tax", FAILED, true))!;
	await passing();
	const phone = await device(owner);
	await passing();
	await askAbout(talk, id);
	await step(Date.now() + HOUR);
	assert.equal(phone.notices().length, 1);
});

it("tells of an answer though its session asked something before the device was turned on", async () => {
	const { session } = await newTeller(["Done."]);
	await ask(session);
	await passing();
	await device(owner);
	await passing();
	const key = answerKey(session, await run(session));
	await step(Date.now() + HOUR);
	const told = await storeOf(
		async (store, ctx) => (await store.told.of.page({ person: owner.person }, 100, ctx)).items,
	);
	assert.ok(told.some((one) => one.key === key));
});

it("doesn't tell of a job whose question was seen, also once that is answered", async () => {
	const phone = await device(owner);
	const talk = await newTalk();
	const id = (await newJob(talk, "Fix the cart", FAILED, true))!;
	await askAbout(talk, id);
	const [asked] = (
		await asServer(async (ctx) => waitingFor(owner.person, await coordinatorSessions(t.host, ctx), t.host, ctx))
	).filter(({ path }) => path.startsWith(`/at/w/${talk.session}/-/~inbox/`));
	await mine(owner, (held, ctx) => held.saw({ keys: asked!.keys.filter((key) => key.startsWith("request:")) }, ctx));
	await step(Date.now() + MINUTE);
	const request = asked!.keys[0]!.slice("request:".length) as RequestId;
	await as(owner, async (ctx) =>
		(await ctx.get(Request, { request })).answer!({ answer: { text: "No" } } as never, ctx),
	);
	const left = await asServer(async (ctx) =>
		waitingFor(owner.person, await coordinatorSessions(t.host, ctx), t.host, ctx),
	);
	assert.ok(
		left.some(({ keys }) => keys[0]!.includes(id)),
		"the job itself still waits",
	);
	await step(Date.now() + HOUR);
	assert.equal(phone.notices().length, 0);
});

it("waits twice as long after each refusal", async () => {
	const phone = await device(owner);
	statuses.set(phone.device.endpoint, 503);
	await ask((await newTalk()).session);
	const now = Date.now() + MINUTE;
	const counts: number[] = [];
	for (const seconds of [0, 31, 70, 92, 160, 213]) {
		await step(now + seconds * 1_000);
		counts.push(phone.notices().length);
	}
	assert.deepEqual(counts, [1, 2, 2, 3, 3, 4]);
});

it("tells once however many steps come at once", async () => {
	const [phone, mac] = [await device(owner), await device(owner, "Chrome · Mac")];
	await ask((await newTalk()).session);
	const now = Date.now() + MINUTE;
	await Promise.all([0, 0, 1, 2, 3].map((ms) => step(now + ms)));
	assert.deepEqual([phone.notices().length, mac.notices().length], [1, 1]);
});

it("tells of a job only once it has stopped, not while it is stopping", async () => {
	const phone = await device(owner);
	const talk = await newTalk();
	const id = (await newJob(talk, "Fix the cart", { state: "stopping", why: "run-stopped" }, true))!;
	await step(Date.now() + HOUR);
	assert.equal(phone.notices().length, 0);
	// Else it ends by itself a little later, and brings a later test its notice.
	const ended = await asServer(async (ctx) => (await ctx.get(JobStore, {})).rested({ id, at: null }, ctx));
	assert.equal(ended?.state, "stopped");
});

it("gives an agent nobody's devices", async () => {
	const { session } = await newTalk();
	await assert.rejects(
		as({ kind: "worker", session }, (ctx) => ctx.get(MyNotices, {})),
		/people only/,
	);
});

it("makes the signing key anew when the vault lost it", async () => {
	const key = await mine(owner, (held, ctx) => held.key({}, ctx));
	await asServer(async (ctx) => {
		const { thing, token } = (await (await ctx.get(NoticeStore, {})).key({}, ctx))!;
		await (await ctx.get(Secrets, {})).remove({ thing, token }, ctx);
	});
	t = await t.restart(context);
	const next = await mine(owner, (held, ctx) => held.key({}, ctx));
	assert.notEqual(next, key);
	const phone = await device(owner);
	await ask((await newTalk()).session);
	await step(Date.now() + MINUTE);
	assert.equal(phone.notices().length, 1);
	assert.equal(checkVapid(got.at(-1)!.headers.Authorization!).key, next);
});

it("keeps no one's notices back for another person's error", async () => {
	const done: string[] = [];
	await asServer((ctx) =>
		eachApart(
			["one", "broken", "two"],
			async (who) => {
				if (who === "broken") throw new Error("broken");
				await passing();
				done.push(who);
			},
			ctx,
		),
	);
	assert.deepEqual(done, ["one", "two"]);
});

/** The job `id`, which failed, runs again and ends as `to`. */
const endAgain = async (id: string, to: Step) => {
	await passing();
	await asServer(async (ctx) => {
		const store = await ctx.get(JobStore, {});
		await store.step({ id, from: ["failed"], to: { state: "running" } }, ctx);
		assert.ok(await store.step({ id, from: ["running"], to }, ctx));
	});
};
/** Answers what the coordinator of `talk` asks. */
const settle = async ({ session }: Awaited<ReturnType<typeof newTalk>>) => {
	const open = await asServer(async (ctx) =>
		waitingFor(owner.person, await coordinatorSessions(t.host, ctx), t.host, ctx),
	);
	const its = open.filter(({ path }) => path.startsWith(`/at/w/${session}/-/~inbox/`));
	assert.equal(its.length, 1);
	await answer(owner, its[0]!.keys[0]!.slice("request:".length) as RequestId);
};

it("tells of a job that ended again though a question about it is open, once, also after a restart", async () => {
	const other = await guestOf("Ivo", shop.project, "editor");
	const ends: Step[] = [
		FAILED,
		{ state: "reported", report: { outcome: "done", summary: "Fast.", evidence: "Timed." } },
		{ state: "stopped", why: "run-stopped", stoppedBy: other.person },
	];
	for (const how of ["told", "seen"])
		for (const to of ends) {
			const phone = await device(owner);
			const count = () => phone.notices().length;
			const talk = await newTalk();
			const id = (await newJob(talk, `Fix the cart, ${how}`, FAILED, true))!;
			await askAbout(talk, id);
			if (how === "seen") {
				const waits = await asServer(async (ctx) =>
					waitingFor(owner.person, await coordinatorSessions(t.host, ctx), t.host, ctx),
				);
				const keys = waits.filter(({ path }) => path.includes(talk.session)).flatMap((one) => one.keys);
				await mine(owner, (held, ctx) => held.saw({ keys }, ctx));
			}
			await step(Date.now() + 12 * MINUTE);
			const first = how === "told" ? 1 : 0;
			assert.equal(count(), first);
			await endAgain(id, to);
			await step(Date.now() + 15 * MINUTE);
			assert.equal(count(), first + 1, `${how}, then ${to.state}`);
			assert.match(phone.notices().at(-1)!.path!, new RegExp(shop.project), "to the job, not the question");
			if (to.state === "reported") t = await t.restart(context);
			await step(Date.now() + HOUR);
			await settle(talk);
			await step(Date.now() + 2 * HOUR);
			assert.equal(count(), first + 1, "told once");
			await storeOf((store, ctx) => store.forget({ persons: [owner.person] }, ctx));
		}
});

it("makes one notice of a question and its job's new end while both are new, for each device", async () => {
	const phone = await device(owner);
	const talk = await newTalk();
	const id = (await newJob(talk, "Fix the cart", FAILED, true))!;
	await askAbout(talk, id);
	await passing();
	const mac = await device(owner, "Chrome · Mac");
	await endAgain(id, FAILED);
	await step(Date.now() + 12 * MINUTE);
	assert.deepEqual([phone.notices().length, mac.notices().length], [1, 1]);
	await settle(talk);
	await step(Date.now() + HOUR);
	assert.deepEqual([phone.notices().length, mac.notices().length], [1, 1]);
});

it("doesn't tell of a job whose question was on screen, but of its new end", async () => {
	const phone = await device(owner);
	const talk = await newTalk();
	const id = (await newJob(talk, "Fix the cart", FAILED, true))!;
	await askAbout(talk, id);
	await as(owner, async (ctx) => {
		await ctx.get(OnScreen, { workspace: talk.session as unknown as WorkspaceId, inbox: true });
		await new Promise((resolve) => setTimeout(resolve, 200));
	});
	await step(Date.now() + MINUTE);
	await settle(talk);
	await step(Date.now() + HOUR);
	assert.equal(phone.notices().length, 0);
	await endAgain(id, FAILED);
	await step(Date.now() + HOUR);
	assert.equal(phone.notices().length, 1);
});

it("doesn't tell of a job whose question was told and answered before the next step", async () => {
	const phone = await device(owner);
	const talk = await newTalk();
	await askAbout(talk, (await newJob(talk, "Fix the cart", FAILED, true))!);
	await step(Date.now() + MINUTE);
	await settle(talk);
	await step(Date.now() + HOUR);
	assert.equal(phone.notices().length, 1);
});

it("owes a device no job whose question it got", async () => {
	const [phone, mac] = [await device(owner), await device(owner, "Chrome · Mac")];
	const talk = await newTalk();
	const id = (await newJob(talk, "Fix the cart", FAILED, true))!;
	statuses.set(mac.device.endpoint, 503);
	await step(Date.now() + 11 * MINUTE);
	statuses.delete(mac.device.endpoint);
	await askAbout(talk, id);
	await step(Date.now() + 13 * MINUTE);
	const count = () => [phone, mac].map((one) => one.notices().length);
	assert.deepEqual(count(), [2, 2]);
	await settle(talk);
	await step(Date.now() + HOUR);
	assert.deepEqual(count(), [2, 2]);
});

it("gives others their notice on a real server while one person's step fails", async () => {
	const other = await guestOf("Una", pi, "editor");
	const [hers, phone] = [await device(other), await device(owner)];
	await ask((await newTalk()).session);
	const files = await readdir(t.dataDir, { recursive: true, withFileTypes: true });
	const file = files.find((one) => one.name === "store.sqlite")!;
	const db = new DatabaseSync(join(file.parentPath, file.name));
	const named = "SELECT name FROM sqlite_master WHERE type = 'table' AND name LIKE '%notice-told'";
	const { name } = db.prepare(named).get() as { name: string };
	// Her rows alone break the table's own rule for numbers, which ends that one write and not the store.
	db.exec(`CREATE TRIGGER broken AFTER INSERT ON "${name}" WHEN NEW.person = '${other.person}'
		BEGIN UPDATE "${name}" SET "at" = 9007199254740992 WHERE person = NEW.person; END`);
	try {
		await step(Date.now() + MINUTE);
	} finally {
		db.exec("DROP TRIGGER broken");
		db.close();
	}
	const told = (person: Who["person"]) =>
		storeOf(async (store, ctx) => (await store.told.of.page({ person }, 1, ctx)).items.length);
	assert.deepEqual([await told(other.person), await told(owner.person)], [0, 1], "hers failed");
	assert.deepEqual([hers.notices().length, phone.notices().length], [1, 1]);
});

const everyQuestion = (who: Who, every: boolean) => mine(who, (held, ctx) => held.tellEvery({ every }, ctx));
const setPrivate = (session: SessionId) =>
	as(owner, async (ctx) => {
		const place = await ctx.get(Workspace, { workspace: session as unknown as WorkspaceId });
		await withTicks(place, "share")!.setPrivate({ private: true }, ctx);
	});

it("tells of a question in any session only while that is on, once, and of none from before", async () => {
	const phone = await device(owner);
	assert.equal(await mine(owner, async (held) => held.every.value), false, "off at first");
	await ask(await newSession());
	await step(Date.now() + MINUTE);
	assert.deepEqual(phone.notices(), [], "off");
	await passing();
	await everyQuestion(owner, true);
	await step(Date.now() + MINUTE);
	assert.deepEqual(phone.notices(), [], "it waited before");
	await passing();
	const session = await newSession();
	await ask(session);
	await everyQuestion(owner, true);
	await step(Date.now());
	assert.deepEqual(phone.notices(), [], "half a minute to see it first");
	for (const later of [MINUTE, HOUR, 3 * DAY]) await step(Date.now() + later);
	assert.deepEqual(
		phone.notices().map(({ path }) => path),
		[`/at/w/${session}?app=${CodingApp}`],
	);
	await everyQuestion(owner, false);
	await ask(await newSession());
	await step(Date.now() + 4 * DAY);
	assert.equal(phone.notices().length, 1, "off again");
});

it("never says what a session without a coordinator asks, Private, marked or neither, also where details are on", async () => {
	const phone = await device(owner);
	await mine(owner, (held, ctx) => held.showDetails({ details: true }, ctx));
	await everyQuestion(owner, true);
	const cases: [string, (session: SessionId) => Promise<unknown>][] = [
		["neither", async () => {}],
		["Private", setPrivate],
		["a light mark", (session) => asServer((ctx) => note(session, "light", ctx))],
		["a full mark", (session) => asServer((ctx) => note(session, "full", ctx))],
	];
	for (const [what, makes] of cases) {
		await passing();
		const before = phone.notices().length;
		const session = await newSession();
		await asServer(async (ctx) => {
			const place = await ctx.get(Workspace, { workspace: session as unknown as WorkspaceId });
			await withTicks(place, "rename")!.setName({ name: "Dentist at nine" }, ctx);
		});
		await makes(session);
		await ask(session, "Dentist at nine?");
		await step(Date.now() + MINUTE);
		const [notice, ...more] = phone.notices().slice(before);
		assert.deepEqual(more, [], what);
		assert.deepEqual([notice!.title, notice!.body], ["Bots", "Something waits for you."], what);
		assert.doesNotMatch(JSON.stringify(notice), /Dentist/, what);
	}
	await ask(await newSession(), "Dentist at nine?");
	await ask((await newTalk()).session, "Dentist at ten?");
	await step(Date.now() + MINUTE);
	assert.deepEqual([phone.notices().at(-1)!.title, phone.notices().at(-1)!.body], ["Bots", "2 things wait for you."]);
});

it("tells nobody of a question in a session they can't open, also once they no longer can", async () => {
	const guest = await guestOf("Gro", shop.project, "editor");
	const theirs = await device(guest);
	await everyQuestion(guest, true);
	await passing();
	await ask(await newSession());
	const closed = await newSession(shop.project);
	await setPrivate(closed);
	await ask(closed);
	await step(Date.now() + MINUTE);
	assert.deepEqual(theirs.notices(), []);
	await ask(await newSession(shop.project));
	await step(Date.now() + 2 * MINUTE);
	assert.equal(theirs.notices().length, 1, "one they can open");
	await ask(await newSession(shop.project));
	await as(owner, async (ctx) => {
		const share = withTicks(await ctx.get(Workspace, { workspace: shop.project }), "share")!;
		await share.setRole({ party: { kind: "person", person: guest.person }, role: "none" }, ctx);
	});
	await step(Date.now() + 3 * MINUTE);
	assert.equal(theirs.notices().length, 1, "the access ended before the notice");
});

it("counts questions of any session apart, so a coordinator's still comes when theirs are used up", async () => {
	await setLooks({ wakesPerDay: 2 });
	const phone = await device(owner);
	const count = () => phone.notices().length;
	await everyQuestion(owner, true);
	await passing();
	const now = Date.now();
	for (let one = 1; one <= 3; one++) {
		await ask(await newSession());
		await step(now + one * MINUTE);
		assert.equal(count(), Math.min(one, 2));
	}
	for (let one = 1; one <= 3; one++) {
		await ask((await newTalk()).session);
		await step(now + (3 + one) * MINUTE);
		assert.equal(count(), 2 + Math.min(one, 2), "the coordinators' own");
	}
	await step(now + DAY + HOUR);
	assert.equal(count(), 5, "both that were held back, in one");
	assert.equal(phone.notices().at(-1)!.path, `/?app=${BotsApp}`);
});

it("tells nothing of a question in any session that was answered, seen or on screen before the notice", async () => {
	const phone = await device(owner);
	await everyQuestion(owner, true);
	await passing();
	await answer(owner, await ask(await newSession()));
	const listed = await ask(await newSession());
	await mine(owner, (held, ctx) => held.saw({ keys: [requestKey(listed)] }, ctx));
	const open = await newSession();
	await ask(open);
	await as(owner, async (ctx) => {
		await ctx.get(OnScreen, { workspace: open as unknown as WorkspaceId, inbox: false });
		await new Promise((resolve) => setTimeout(resolve, 200));
	});
	for (const later of [MINUTE, HOUR]) await step(Date.now() + later);
	assert.deepEqual(phone.notices(), []);
	await ask(await newSession());
	await step(Date.now() + HOUR);
	assert.equal(phone.notices().length, 1, "one that still waits");
});

it("holds a question of any session back in the quiet hours, and ends with the sign-in and the person", async () => {
	const at = (hour: number) => new Date().setHours(24 + hour, 0, 0, 0);
	await setLooks({ quietFrom: 22, quietTo: 7 });
	const eve = await guestOf("Evi", pi, "editor");
	const again = await signedIn(eve);
	const phone = await device(again);
	await everyQuestion(eve, true);
	await passing();
	await ask(await newSession());
	await step(at(23));
	assert.deepEqual(phone.notices(), []);
	await step(at(24 + 8));
	assert.equal(phone.notices().length, 1);
	await asServer(async (ctx) =>
		(await ctx.get(SignIns, {})).revoke({ person: eve.person, signIn: again.signIn as SignInId }, ctx),
	);
	await ask(await newSession());
	await step(at(24 + 9));
	assert.equal(phone.notices().length, 1, "signed out");
	assert.equal(await mine(eve, async (held) => held.every.value), true);
	await storeOf((store, ctx) => store.forget({ persons: [eve.person] }, ctx));
	assert.equal(await mine(eve, async (held) => held.every.value), false);
});
