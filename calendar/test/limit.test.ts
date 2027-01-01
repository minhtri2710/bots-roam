// What a session with a calendar's mark wrote stays in its own chat: what the server gives Bots' pages and the daily brief of
// it, on a real server.
import assert from "node:assert/strict";
import { after, before, it } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	type EpochMs,
	epochNow,
	idOf,
	type PiRoamPrincipal,
	Question,
	RequestInbox,
	type SessionId,
	SessionRequestWrites,
	sessionOf,
	ThingsList,
	until,
	uuidv7,
	Workspace,
	type WorkspaceId,
	withAbortSignal,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { makeThing, makeWorkspace, OneThing, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	agentAsks,
	owner as machineOwner,
	type PagePerson,
	type TestServer,
	testServer,
} from "@earendil-works/pi-roam/v1/testing";
import { briefOf, coordinatorAt } from "../../brief/brief.ts";
import { AsksForMe, BotKind, CoordinatorKind, JobsForMe } from "../../contract.ts";
import { Today } from "../../door/contract.ts";
import { BACK_UNSENT, JobBack, ONLY_THERE, STOPPED_IN_SESSION } from "../../jobs/contract.ts";
import { type JobRow, JobStore } from "../../jobs/store.ts";
import { saidOf, WITHHELD } from "../../jobs/words.ts";
import { asksOf } from "../../src/asks.ts";
import { StopAll } from "../../stopall/contract.ts";
import { StopStore, stopNow } from "../../stopall/store.ts";
import { clearLeft } from "../left.ts";
import { note } from "../mark.ts";
import { CalendarStore } from "../store.ts";

type Call = Ctx<PiRoamPrincipal>;
const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const SECRET = /entist/;
const REPORT = { outcome: "done", summary: "Paid the dentist.", evidence: "The dentist said so." } as const;

let t: TestServer;
let owner: PagePerson;
let pi: WorkspaceId;
let made = 0;
/** For what a mark alone brings about: later something else may have made the list read again. */
const atOnce = (ctx: Call) => withAbortSignal(AbortSignal.timeout(3000), ctx);
/** Stays open like a page, else the server lets it go and reads it anew, until nothing but a mark makes it read again. */
async function opened(
	ctx: Call,
	...lists: { watch: (ctx: Call) => Promise<{ start: (on: () => Promise<void>) => void }> }[]
) {
	for (const list of lists) (await list.watch(ctx)).start(async () => {});
	await sleep(1500);
}
const asServer = <A>(act: (ctx: Call) => Promise<A>): Promise<A> => t.host.root(act, context);
const asOwner = async <A>(act: (ctx: Call) => Promise<A>): Promise<A> =>
	(await t.client(owner, context)).root(act, context);
const by = () => ({ kind: "person", person: owner.person }) as const;
const mark = (session: SessionId, how: "full" | "light" = "full") => asServer((ctx) => note(session, how, ctx));

before(async () => {
	t = await testServer({ plugins: [ROOT] }, context);
	owner = await machineOwner(t, context);
	pi = await asServer(async (ctx) => (await ctx.get(Things, {})).pi({}, ctx));
});
after(() => t?.close(context));

const newSession = (workspace: WorkspaceId, name = `Session ${++made}`) =>
	asServer(async (ctx) => {
		const args = { workspace, name, input: {} as never, by: by() };
		return sessionOf((await makeWorkspace(await ctx.get(Things, {}), SessionWorkspace, args, ctx)).workspace);
	});
async function shop() {
	const asker = await newSession(pi);
	return asServer(async (ctx) => {
		const things = await ctx.get(Things, {});
		const machine = await until((await ctx.get(OneThing, { kind: ThisDevice.name })).thing, (id) => id !== "", ctx);
		const input = { machine, folder: t.home } as never;
		const args = { workspace: pi, name: `Shop ${++made}`, input, by: by() };
		const { workspace: project } = await makeWorkspace(things, Project, args, ctx);
		const { list } = await ctx.get(ThingsList, { workspace: project, kind: BotKind.name, from: "" });
		const { rows } = await until(list, (now) => now.rows.some(({ from }) => from === null), ctx);
		const bot = idOf(BotKind, rows.find(({ from }) => from === null)!)!;
		const goat = { workspace: pi, name: `Goat ${made}`, input: {}, by: by() };
		const { thing: coordinator } = await makeThing(things, CoordinatorKind, goat, ctx);
		const edit = withTicks(await ctx.get(CoordinatorKind.contract, { workspace: pi, thing: coordinator }), "edit")!;
		await edit.takeOn({ session: asker }, ctx);
		return { project, bot, coordinator, asker };
	});
}
type Shop = Awaited<ReturnType<typeof shop>>;
const ask = (session: SessionId, question: string) =>
	agentAsks(t.host, session, Question, { input: { question }, why: "It has to know." }, context);
const subagentAsks = (session: SessionId, question: string) =>
	t.host.root(
		async (ctx) => {
			const origin = { conversation: "77", toolCall: "ask" };
			const asked = { type: Question.name, input: { question }, why: "Why.", origin, invocation: "77" };
			return (await (await ctx.get(SessionRequestWrites, { session })).raise(asked as never, ctx)).request;
		},
		context,
		{ principal: { kind: "worker", session } },
	);
const newJob = ({ project, bot, coordinator, asker }: Shop, session: SessionId | null, title: string, to: object) =>
	asServer(async (ctx) => {
		const of = { bot, project, projectName: "Shop", coordinator, coordinatorName: "Goat", asker };
		const store = await ctx.get(JobStore, {});
		const job = { ...of, title, goal: "G.", doneWhen: "D." };
		const { id } = await store.ask({ job, state: "opening" }, ctx);
		await store.step({ id, from: ["opening"], to: { session, ...to } as never }, ctx);
		return id;
	});
/** The server, whose marks can't be read, or which does `meanwhile` while it reads the Inbox. */
const serverWith = (meanwhile?: () => Promise<unknown>) => {
	let once: Promise<unknown> | undefined;
	return {
		root: ((act: (own: Call) => Promise<unknown>, at: Call, options?: object) =>
			t.host.root(
				(own: Call) => {
					const get = own.get.bind(own) as (contract: { name: string }, params: object) => Promise<unknown>;
					const value = async (contract: { name: string }, params: object) => {
						if (meanwhile === undefined && contract.name === CalendarStore.name) throw new Error("broken");
						if (meanwhile !== undefined && contract.name === RequestInbox.name) {
							once ??= meanwhile();
							await once;
						}
						return get(contract, params);
					};
					return act(Object.defineProperty(own, "get", { value }));
				},
				at,
				options as never,
			)) as typeof t.host.root,
	};
};
const asked = async (request: string, server: Pick<typeof t.host, "root"> = t.host) => {
	const one = (await asServer((ctx) => asksOf(owner.person, server, ctx))).find((ask) => ask.request === request);
	assert.ok(one, "it is still said that something waits");
	return one;
};

// The first: jobs that other tests leave open make this list read again by themselves.
it("names under Stop all work neither who is at work in a marked session nor a job it asks for", async () => {
	const [one, other] = [await shop(), await shop()];
	const [marked, free] = [await newSession(one.project), await newSession(other.project)];
	const ids = [
		await newJob(one, marked, "Allowed", { state: "running" }),
		await newJob(other, free, "Free", { state: "running" }),
		await newJob(one, null, "Dentist at nine", { state: "asked" }),
	];
	// As the server stores a stop. Its loop, which would end the jobs, isn't woken.
	const store = await asServer(async (ctx) => {
		const stops = await ctx.get(StopStore, {});
		await stops.begin({ by: owner.person, held: [] }, ctx);
		const { at } = (await stopNow(ctx))!;
		await stops.found({ at, jobs: ids, sessions: [] }, ctx);
		await stops.look({ at, to: { left: ids.slice(0, 2).map((job) => ({ job, left: "dentist helper" })) } }, ctx);
		return { at };
	});
	try {
		await asOwner(async (ctx) => {
			const { now } = await ctx.get(StopAll, {});
			const listed = () => now.value!.ending.map(({ title, left }) => [title, left]).sort();
			await until(now, (stop) => stop?.ending.length === 3, ctx);
			assert.deepEqual(listed(), [
				["Allowed", "dentist helper"],
				["Dentist at nine", ""],
				["Free", "dentist helper"],
			]);
			await opened(ctx, now);
			await mark(marked);
			await mark(one.asker);
			await until(now, (stop) => stop!.ending.some(({ title }) => title === WITHHELD.title), atOnce(ctx));
			assert.deepEqual(listed(), [
				[WITHHELD.title, ""],
				["Allowed", ""],
				["Free", "dentist helper"],
			]);
		});
	} finally {
		await asServer(async (ctx) => {
			const stops = await ctx.get(StopStore, {});
			await stops.look({ at: store.at, ended: ids, to: { uses: [] } }, ctx);
			await stops.lift({ opened: [] }, ctx);
		});
	}
});

it("gives a page no word of what a marked session or its subagent asks, and says that it waits and where", async () => {
	const { project } = await shop();
	const [marked, light, free] = [await newSession(project), await newSession(project), await newSession(project)];
	await mark(marked);
	await mark(light, "light");
	const began = Date.now();
	for (const [request, session] of [
		[await ask(marked, "Dentist at nine?"), marked],
		[await subagentAsks(marked, "Which dentist?"), marked],
		[await ask(light, "Dentist at ten?"), light],
	] as const) {
		const { raisedAt, ...rest } = await asked(request);
		assert.deepEqual(rest, {
			...{ request, type: Question.name, session, workspace: session, named: false, description: "", place: "" },
		});
		assert.ok(raisedAt >= began && raisedAt <= Date.now(), "when it was asked");
	}
	const cart = await asked(await ask(free, "Which cart?"));
	assert.deepEqual([cart.named, cart.description], [true, "Which cart?"]);
	const all = await asOwner(async (ctx) => (await ctx.get(AsksForMe, {})).open({}, ctx));
	assert.ok(all.some(({ request }) => request === cart.request));
	assert.doesNotMatch(JSON.stringify(all), SECRET);
});

it("withholds a question whose mark can't be read, or is written while the question is read", async () => {
	const { project } = await shop();
	const session = await newSession(project);
	const request = await ask(session, "Dentist at nine?");
	assert.equal((await asked(request)).named, true);
	assert.equal((await asked(request, serverWith())).named, false);
	const late = await asked(
		request,
		serverWith(() => mark(session)),
	);
	assert.deepEqual([late.named, late.description, late.place], [false, "", ""]);
});

it("tells an open page that a session got a mark", async () => {
	const session = await newSession(pi);
	await asOwner(async (ctx) => {
		const { marks } = await ctx.get(AsksForMe, {});
		const was = marks.value;
		await mark(session);
		await until(marks, (now) => now !== was, ctx);
	});
});

it("names nothing a marked session asks in the brief, but for the brief in that session itself", async () => {
	const one = await shop();
	const [marked, free] = [await newSession(one.project), await newSession(one.project)];
	await mark(marked);
	await mark(one.asker);
	const other = await ask(marked, "Dentist at nine?");
	const cart = await ask(free, "Which cart?");
	const own = await ask(one.asker, "Dentist at ten?");
	const needs = (inside?: SessionId, server: Pick<typeof t.host, "root"> = t.host) =>
		asServer(async (ctx) => {
			const bot = (await coordinatorAt(one.coordinator, ctx))!;
			const about = { person: owner.person, zone: "UTC", language: "en", since: 0, until: Date.now() + 1 } as const;
			const { brief } = await briefOf(bot, { ...about, session: one.asker, inside }, server, ctx);
			return new Map(brief!.needs.map((need) => [need.request, need]));
		});
	const inside = await needs(one.asker);
	assert.match(inside.get(own)!.title, /Dentist at ten/, "in its own chat");
	for (const [what, all] of [
		["in the session's chat", inside],
		["on the settings page", await needs()],
	] as const) {
		const { title, project, session, state } = all.get(other)!;
		assert.deepEqual([title, project, session, state], ["", "", marked, "request"], what);
		assert.match(all.get(cart)!.title, /Which cart/, what);
	}
	assert.equal((await needs()).get(own)!.title, "", "the settings page isn't its chat");
	assert.equal((await needs(one.asker, serverWith())).get(cart)!.title, "", "a mark that can't be read");
});

it("takes a marked session's last answer, report, failure and earlier reports out of open lists of jobs", async () => {
	const one = await shop();
	const sessions = [await newSession(one.project), await newSession(one.project), await newSession(one.project)];
	const [last, back, dead] = sessions as [SessionId, SessionId, SessionId];
	const answer = { ...REPORT, outcome: "none" };
	await newJob(one, last, "Pay", { state: "stopped", why: "no-report", report: answer });
	const id = await newJob(one, back, "Ship", { state: "reported", report: REPORT });
	await newJob(one, dead, "Call", { state: "failed", why: "run-failed", detail: "The dentist hung up." });
	await asOwner(async (ctx) => {
		const held = await ctx.get(BotKind.contract, { workspace: one.project, thing: one.bot });
		await withTicks(held, "edit")!.setJobs({ mode: "ask", max: 3 }, ctx);
		const { jobs } = withTicks(held, "follow")!;
		const { earlier, send } = await ctx.get(JobBack, { job: id });
		const now = await until(jobs, (all) => all.length === 3, ctx);
		assert.equal(JSON.stringify(now).match(/entist/g)!.length, 5);
		await send({ reportedAt: now.find((job) => job.id === id)!.changedAt, note: "Go on." }, ctx);
		await until(earlier, ([first]) => first?.report?.summary === REPORT.summary, ctx);
		for (const session of sessions) await mark(session, "light");
		const then = await until(jobs, (all) => !SECRET.test(JSON.stringify(all)), ctx);
		assert.deepEqual(then.map(({ title }) => title).sort(), ["Call", "Pay", "Ship"], "what he allowed stays");
		assert.equal(then.find(({ title }) => title === "Pay")!.report!.summary, ONLY_THERE);
		const [first] = await until(earlier, ([first]) => first?.report === null, ctx);
		assert.equal(first!.note, "Go on.", "a person wrote that");
	});
});

it("takes a marked session's report out of the door's open list of what is done", async () => {
	const one = await shop();
	const session = await newSession(one.project);
	const closed = { outcome: "accepted", by: { kind: "plugin" }, note: "" };
	const id = await newJob(one, session, "Pay", { state: "closed", closed, report: REPORT });
	await asOwner(async (ctx) => {
		const { done } = await ctx.get(Today, {});
		const report = (now: typeof done.value) => now.find((job) => job.id === id)?.report?.summary;
		await until(done, (now) => report(now) === REPORT.summary, ctx);
		await mark(session);
		await until(done, (now) => report(now) === ONLY_THERE, ctx);
	});
});

it("keeps of what a marked session said in a job only Bots' own sentences, also where the mark can't be read", async () => {
	const [marked, free] = [await newSession(pi), await newSession(pi)];
	await mark(marked);
	const said = (session: SessionId, detail: string, server: Pick<typeof t.host, "root"> = t.host) =>
		server.root(
			(ctx) => saidOf({ session, report: REPORT, detail, left: "dentist helper" } as unknown as JobRow, ctx),
			context,
		);
	const none = { report: { ...REPORT, summary: ONLY_THERE, evidence: "" }, left: "" };
	for (const [detail, is] of [
		["", ""],
		["The dentist hung up.", ONLY_THERE],
		[`The dentist hung up.\n${BACK_UNSENT}`, `${ONLY_THERE}\n${BACK_UNSENT}`],
		[STOPPED_IN_SESSION, STOPPED_IN_SESSION],
	] as const)
		assert.deepEqual(await said(marked, detail), { ...none, detail: is });
	const whole = { report: REPORT, detail: "It hung up.", left: "dentist helper" };
	assert.deepEqual(await said(free, "It hung up."), whole);
	assert.deepEqual(await said(free, "It hung up.", serverWith()), { ...none, detail: ONLY_THERE });
});

it("takes a marked session's words out of every open list, though nothing else changes there", async () => {
	const one = await shop();
	const [needs, runs, back] = [
		await newSession(one.project),
		await newSession(one.project),
		await newSession(one.project),
	];
	const detail = "The dentist hung up.";
	const ids = [
		await newJob(one, needs, "Call", { state: "failed", why: "run-failed", detail }),
		await newJob(one, runs, "Busy", { state: "running", why: "run-failed", detail }),
		await newJob(one, back, "Ship", { state: "reported", report: REPORT }),
	];
	await asOwner(async (ctx) => {
		const held = await ctx.get(BotKind.contract, { workspace: one.project, thing: one.bot });
		await withTicks(held, "edit")!.setJobs({ mode: "ask", max: 3 }, ctx);
		const { jobs } = withTicks(held, "follow")!;
		const { jobs: forMe } = await ctx.get(JobsForMe, {});
		const { running } = await ctx.get(Today, {});
		const { earlier, send } = await ctx.get(JobBack, { job: ids[2]! });
		const all = await until(jobs, (now) => now.length === 3, ctx);
		await send({ reportedAt: all.find(({ id }) => id === ids[2])!.changedAt, note: "Go on." }, ctx);
		const its = (now: readonly { id: string }[], n: number) =>
			JSON.stringify(now.find(({ id }) => id === ids[n]) ?? "");
		const tells = (n: number) => (now: readonly { id: string }[]) => SECRET.test(its(now, n));
		const hides = (n: number) => (now: readonly { id: string }[]) => its(now, n) !== '""' && !tells(n)(now);
		await until(jobs, tells(0), ctx);
		await until(forMe, tells(0), ctx);
		await until(running, tells(1), ctx);
		await until(earlier, (now) => SECRET.test(JSON.stringify(now)), ctx);
		await opened(ctx, jobs, forMe, running, earlier);
		for (const session of [needs, runs, back]) await mark(session);
		const soon = atOnce(ctx);
		await until(jobs, hides(0), soon);
		await until(forMe, hides(0), soon);
		await until(running, hides(1), soon);
		await until(earlier, (now) => now.length === 1 && !SECRET.test(JSON.stringify(now)), soon);
	});
});

it("gives a page no word of a role or character that a marked session proposes", async () => {
	const one = await shop();
	const session = await newSession(pi);
	const text = { role: "", soul: "The dentist is at nine." };
	const proposal = {
		...{ id: uuidv7(), session, at: epochNow() as EpochMs, why: "The dentist said so.", now: { role: "", soul: "" } },
		...{ next: text, request: null, state: "open", by: null, note: "" },
	} as const;
	await asServer(async (ctx) =>
		(await ctx.get(JobStore, {})).propose(
			{ thing: one.coordinator, coordinator: true, name: "Goat", rev: 0, proposal } as never,
			ctx,
		),
	);
	await asOwner(async (ctx) => {
		const held = await ctx.get(CoordinatorKind.contract, { workspace: pi, thing: one.coordinator });
		const { proposal: shown } = withTicks(held, "follow")!;
		await until(shown, (now) => now?.next.soul === text.soul && now.request !== null, ctx);
		await opened(ctx, shown);
		await mark(session);
		const hides = (one: typeof shown.value) => one !== null && !SECRET.test(JSON.stringify(one));
		assert.equal((await until(shown, hides, ctx))!.id, proposal.id);
	});
	// The proposal stays stored once its session is deleted, and so must the mark.
	await asOwner(async (ctx) =>
		withTicks(await ctx.get(Workspace, { workspace: pi }), "move")!.removeWorkspace(
			{ workspace: session as unknown as WorkspaceId },
			ctx,
		),
	);
	await asServer(async (ctx) => {
		const { marks } = await ctx.get(CalendarStore, {});
		const isGone = async () => (await marks.gone.page({}, 100, ctx)).items.some((row) => row.session === session);
		for (let i = 0; i < 100 && !(await isGone()); i++) await sleep(50);
		assert.ok(await isGone(), "deleted, its mark kept until now");
		await clearLeft(ctx);
	});
	const after = await asOwner(async (ctx) => {
		const held = await ctx.get(CoordinatorKind.contract, { workspace: pi, thing: one.coordinator });
		return until(withTicks(held, "follow")!.proposal, (now) => now !== null, ctx);
	});
	assert.equal(after!.id, proposal.id);
	assert.doesNotMatch(JSON.stringify(after), SECRET, "its session deleted");
});
