// The Bots app on page stand-ins: who is there and what they do, and every change a person can make.
import assert from "node:assert/strict";
import { afterEach, it } from "node:test";
import {
	allow,
	constant,
	BACKGROUND_CONTEXT as context,
	type EpochMs,
	invalid,
	type PersonId,
	RequestInbox,
	sessionOf,
} from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import {
	type PageStandIns,
	pageStandIns,
	type StandIn,
	standIn,
	standInValue,
} from "@earendil-works/pi-roam/v1/testing/page";
import type { AppProps, Target } from "@earendil-works/pi-roam/v1/web";
import { waitFor, within } from "@testing-library/dom";
import {
	BotKind,
	BotProjects,
	BotSessions,
	CoordinatorKind,
	type DreamRun,
	type Entry,
	FIRST_JOB_SETTINGS,
	FIRST_SETTINGS,
	type Job,
	JobsForMe,
	type Look,
	type MemoryChange,
	PERSONAL,
	type Profile,
	ProfileRequest,
	type Proposal,
	SettingsKind,
	type SpecialRole,
} from "../contract.ts";
import { CallRequest } from "../gate/contract.ts";
import { NO_LOOKS } from "../looks/contract.ts";
import { BotsAppView, type BotsRoute, botsRoute } from "../view/app.tsx";
import { dreamsIdle, lookOf } from "../view/data.ts";
import { lookFrom } from "../view/look.ts";
import { RAIL_ACTIONS } from "../view/rail.tsx";
import { JobForm, ProfileForm } from "../view/requests.tsx";
import { Settings } from "../view/settings.tsx";
import web from "../web.tsx";

const pi = ids.workspace("pi");
const shop = ids.workspace("shop");
const docs = ids.workspace("docs");
const fix = ids.workspace("fix");
const land = ids.workspace("land");
const bot = ids.thing("b1", BotKind);
const otto = ids.thing("c1", CoordinatorKind);
const all = ids.thing("s1", SettingsKind);
const PI = ids.kind("pi.things.pi");
const DAY = 86_400_000;
const person = { kind: "person", person: "kim" as PersonId } as const;
const LOOK: Look = { color: "#e44f67", shape: "cloud", expression: "happy", motion: "calm" };
const PROFILE: Profile = { rev: 4, edited: true, role: "Keeper of the shop", soul: "Terse.", look: LOOK };
const entry = (id: string, fields: Partial<Entry>): Entry => ({
	id,
	rev: 2,
	section: "facts",
	text: id,
	confidence: "high",
	at: Date.now() as EpochMs,
	by: person,
	...fields,
});
const FRESH = entry("fresh", { text: "Prices are in cents." });
const OLD = entry("old", { text: "Use a fresh cart.", section: "lessons", at: (Date.now() - 20 * DAY) as EpochMs });
const ROLE: SpecialRole = {
	session: sessionOf(land),
	rev: 3,
	name: "Lander",
	icon: "merge",
	color: "#f59e0b",
	instruction: "Ask Lander to merge.",
	prompt: "You land.",
	by: person,
	at: 1 as EpochMs,
};
const CHANGE: MemoryChange = {
	id: "m1",
	at: 5 as EpochMs,
	by: { kind: "plugin" },
	note: "",
	removed: [],
	added: [FRESH],
	undone: false,
};

/** An open question of the session "Fix the cart", and a request of the project. */
const ASKS = [
	{
		request: "q1",
		type: "pi.things.question",
		description: "Which cart?",
		place: "Root › Shop › Fix the cart",
		workspace: fix,
		conversation: { session: fix, key: "1" },
	},
	{ request: "q2", description: "May Otto open a job?", place: "Shop", workspace: shop },
];
const inboxOf = (rows: object[]): StandIn => ({
	serve: (host) =>
		host.serve(
			RequestInbox,
			() => {
				const actionablePage = async () => ({ rows });
				return {
					revision: constant("1"),
					count: async () => 1,
					page: actionablePage,
					actionablePage,
				} as never;
			},
			{ admit: () => constant(allow({})) },
		),
});

/** Members that only log their calls. */
const answers = (names: string[], answer: (name: string, args: never, ctx: never) => unknown) =>
	Object.fromEntries(names.map((name) => [name, (args: never, ctx: never) => answer(name, args, ctx)]));

const job = (id: string, fields: Partial<Job>): Job => ({
	id,
	coordinator: otto,
	coordinatorName: "Otto",
	project: shop,
	projectName: "Shop",
	bot,
	session: sessionOf(land),
	asker: sessionOf(docs),
	title: `Job ${id}`,
	goal: "Make the cart fast.",
	doneWhen: "The cart opens within a second.",
	state: "running",
	request: null,
	report: null,
	why: "none",
	detail: "",
	askedAt: 1 as EpochMs,
	openedAt: 2 as EpochMs,
	changedAt: 3 as EpochMs,
	closed: null,
	canAct: true,
	hidden: false,
	...fields,
});
const REPORTED = job("done", {
	state: "reported",
	report: { outcome: "done", summary: "The cart is fast.", evidence: "npm test: 12 passed" },
});
const STOPPED = job("cut", {
	state: "stopped",
	why: "no-report",
	report: { outcome: "none", summary: "I think it works.", evidence: "" },
});
const CLOSED = job("old", { state: "closed", closed: { outcome: "accepted", by: person, note: "Good." } });
const ASKED = job("new", { state: "asked", session: null, request: "q2" as never });
const jobsForMe = (jobs: Job[]): StandIn => ({
	serve: (host) =>
		host.serve(JobsForMe, () => ({ jobs: constant(jobs) }) as never, { admit: () => constant(allow({})) }),
});

let page: PageStandIns | undefined;
/** What another person changes while the page is open. */
let theirs: {
	profile: ReturnType<typeof standInValue<Profile>>;
	roles: ReturnType<typeof standInValue<SpecialRole[]>>;
};
/** The method the server refuses, as when the place was archived meanwhile. */
let refused: string | undefined;
afterEach(() => {
	refused = undefined;
	return page?.close(context);
});

type Place = { focus?: Target | null; path?: AppProps["path"]; route?: BotsRoute };
const row = (workspace: typeof pi, kind: AppProps["path"][number]["kind"], name: string) =>
	({ workspace, kind, name, present: true, opensWith: null }) as AppProps["path"][number];
const PI_ROW = row(pi, PI, "Pi");
const SHOP_ROW = row(shop, Project.name, "Shop");
const IN_SHOP: Place = { focus: { kind: "workspace", workspace: shop }, path: [PI_ROW, SHOP_ROW] };

async function opened(
	{ focus = null, path = [PI_ROW], route = "bot" }: Place = {},
	{
		ticks = ["read", "edit", "follow"],
		withBot = true,
		runs = [],
		jobs = [],
		proposal = null,
		mine = [],
		asks = ASKS,
		jobsFail = false,
	}: {
		/** The open requests, the newest first. */
		asks?: object[];
		jobsFail?: boolean;
		ticks?: string[];
		withBot?: boolean;
		runs?: DreamRun[];
		jobs?: Job[];
		proposal?: Proposal | null;
		mine?: Job[];
	} = {},
) {
	const roles = standInValue<SpecialRole[]>([ROLE]);
	const paused = standInValue<boolean>(false);
	const profile = standInValue(PROFILE);
	theirs = { profile, roles };
	const shared = {
		memory: { rev: 7, entries: [FRESH, OLD] },
		dreams: { open: null, runs },
	};
	const facts = (attention: "none" | "working" | "needs-you" | "failed", summary: object | null = null) =>
		({ attention, touchedAt: 1, summary }) as never;
	page = await pageStandIns(
		{
			builtIns: ["things", "transcript", "mentions", "preferences", "sessions", "providers", "coding"],
			facets: [{ name: "beowulf.bots", facet: web }],
			tree: {
				workspace: pi,
				kind: PI,
				name: "Pi",
				makes: [CoordinatorKind.name],
				things: [
					{ thing: otto, kind: CoordinatorKind.name, name: "Otto", ticks },
					{ thing: all, kind: SettingsKind.name, name: "Bots", ticks: ["read"] },
				],
				children: [
					{
						workspace: shop,
						kind: Project.name,
						name: "Shop",
						makes: [BotKind.name, SessionWorkspace.name],
						things: withBot ? [{ thing: bot, kind: BotKind.name, name: "Mara", ticks }] : [],
						children: [
							{ workspace: fix, kind: SessionWorkspace.name, name: "Fix the cart", facts: facts("working") },
							{ workspace: land, kind: SessionWorkspace.name, name: "Landing", facts: facts("working") },
						],
					},
					{ workspace: docs, kind: Project.name, name: "Docs" },
				],
			},
			selections: [
				{ selection: BotProjects, workspace: pi, rows: [docs, shop] },
				{ selection: BotSessions, workspace: shop, rows: [fix, land] },
				{ selection: BotSessions, workspace: docs, rows: [] },
			],
			serve: [
				inboxOf(asks),
				jobsForMe(mine),
				standIn(
					BotKind,
					({ self, answer }) =>
						({
							profile: () => profile.watch(self),
							paused: () => paused.watch(self),
							memory: () => standInValue(shared.memory).watch(self),
							dreams: () => standInValue(shared.dreams).watch(self),
							roles: () => roles.watch(self),
							jobs: () => standInValue(jobs).watch(self),
							proposal: () => standInValue(proposal).watch(self),
							jobSettings: () => standInValue(FIRST_JOB_SETTINGS).watch(self),
							ownJob: () => standInValue(null).watch(self),
							...answers(["setJobs", "stopJob", "closeJob", "report", "propose"], answer),
							memoryChanges: async () => [CHANGE],
							editProfile: (args: never, ctx: never) => answer("editProfile", args, ctx),
							pause: async (args: { paused: boolean }, ctx: never) => {
								paused.set(args.paused);
								return answer("pause", args as never, ctx);
							},
							changeMemory: (args: never, ctx: never) => answer("changeMemory", args, ctx),
							undoMemory: (args: never, ctx: never) => answer("undoMemory", args, ctx),
							dreamNow: (args: never, ctx: never) => answer("dreamNow", args, ctx),
							setRole: (args: never, ctx: never) => answer("setRole", args, ctx),
							removeRole: (args: never, ctx: never) => answer("removeRole", args, ctx),
						}) as never,
				),
				standIn(
					SettingsKind,
					({ self }) =>
						({
							settings: () =>
								standInValue({
									...FIRST_SETTINGS,
									dream: { ...FIRST_SETTINGS.dream, on: true },
								}).watch(self),
						}) as never,
				),
				standIn(
					CoordinatorKind,
					({ self, answer }) =>
						({
							profile: () => profile.watch(self),
							paused: () => standInValue(true).watch(self),
							memory: () => standInValue({ rev: 0, entries: [] }).watch(self),
							dreams: () => standInValue(shared.dreams).watch(self),
							sessions: () => standInValue([sessionOf(fix)]).watch(self),
							jobs: () => standInValue(jobs).watch(self),
							proposal: () => standInValue(proposal).watch(self),
							looks: () => standInValue(NO_LOOKS).watch(self),
							...answers(["openJob", "seeJobs", "closeOwnJob", "propose", "mute", "askPerson"], answer),
							...answers(["lookAt", "aboutPerson", "rememberPerson"], answer),
							memoryChanges: async () => [],
							...Object.fromEntries(
								["editProfile", "pause", "changeMemory", "undoMemory", "dreamNow", "takeOn", "letGo"].map(
									(name) => [name, (args: never, ctx: never) => answer(name, args, ctx)],
								),
							),
						}) as never,
				),
			],
			// As the server does: an edit from an older revision than the one stored is refused.
			answers: ({ method, args }: { method: string; args: { rev?: number } }) => {
				if (method === refused) throw invalid("args", "bots: refused");
				const now = { editProfile: theirs.profile, setRole: theirs.roles }[method]?.value;
				const rev = Array.isArray(now) ? now[0]?.rev : now?.rev;
				if (args.rev !== undefined && args.rev !== rev) throw invalid("args", "bots: read it again");
				return null;
			},
		} as Parameters<typeof pageStandIns>[0],
		context,
	);
	if (jobsFail) page.behavior.failHolds(JobsForMe, "The jobs can't be read.");
	const nav = { value: route, inner: [], go: () => {}, replace: () => {} };
	page.render(<BotsAppView focus={focus} path={path} root={null} route={nav} />);
	return page;
}
const calls = (from: PageStandIns, method: string) =>
	from.log.calls.filter((call) => call.method === method).map((call) => call.args);
const rowOf = async (from: PageStandIns, name: string) =>
	within((await from.screen.findByRole("link", { name: new RegExp(`^${name}`) })).closest("li") as HTMLElement);
const button = (from: PageStandIns, name: string | RegExp) => from.screen.findByRole("button", { name });

it("lists coordinators and projects with what their sessions do, in words", async () => {
	const at = await opened();
	await (await rowOf(at, "Mara")).findByText("Shop · 1 waiting for you, 1 working");
	await (await rowOf(at, "Otto")).findByText("Paused · 1 session");
	await (await rowOf(at, "Docs")).findByText("No bot · No sessions");
	await at.user.click(await button(at, "Sessions of Mara"));
	const mara = await rowOf(at, "Mara");
	const sessions = mara.getAllByRole("link").slice(1);
	assert.match(sessions[0]!.textContent!, /Lander.*Landing · Working/);
	assert.equal(sessions[0]!.querySelectorAll("[data-role-icon=merge]").length, 1);
	assert.match(sessions[1]!.textContent!, /Fix the cart.*Waiting for you/);
	assert.match(sessions[1]!.getAttribute("href")!, /pi\.coding\.app/);
	assert.deepEqual(at.errors, []);
});

it("edits a bot at the revision read, and pauses it", async () => {
	const at = await opened(IN_SHOP);
	await at.user.click(await button(at, "Edit"));
	const name = await at.screen.findByRole("textbox", { name: "Name" });
	await at.user.clear(name);
	await at.user.type(name, "Mia");
	await at.user.click(await button(at, "Hexagon"));
	await at.user.click(await button(at, "Teal"));
	await at.user.click(await button(at, "Save"));
	await waitFor(() =>
		assert.deepEqual(calls(at, "editProfile"), [
			{
				rev: 4,
				name: "Mia",
				role: "Keeper of the shop",
				soul: "Terse.",
				look: { ...LOOK, shape: "hexagon", color: "#168b75" },
			},
		]),
	);
	await at.user.click(await button(at, "Pause"));
	await at.screen.findByText(/^Paused\. /);
	assert.deepEqual(calls(at, "pause"), [{ paused: true }]);
});

const COORDINATOR: Place = { focus: { kind: "thing", workspace: pi, thing: otto } };
for (const [who, place] of [
	["a bot", IN_SHOP],
	["a coordinator", COORDINATOR],
] as const)
	it(`keeps what another person saved to ${who} meanwhile, and what was typed`, async () => {
		const at = await opened(place);
		await at.user.click(await button(at, "Edit"));
		const role = await at.screen.findByRole("textbox", { name: "Role" });
		await at.user.clear(role);
		await at.user.type(role, "Mine");
		theirs.profile.set({ ...PROFILE, rev: 5, soul: "Theirs." });
		await at.screen.findByText("Theirs.");
		await at.user.click(await button(at, "Save"));
		await at.screen.findByText(/changed while you were editing.*Nothing was saved.*open it again/);
		const sent = calls(at, "editProfile") as unknown as { rev: number; name?: string }[];
		assert.deepEqual(
			sent.map(({ rev, name }) => [rev, name]),
			[[4, undefined]],
		);
		assert.equal((at.screen.getByRole("textbox", { name: "Role" }) as HTMLInputElement).value, "Mine");
	});

it("forgets why a form was not saved once it is closed", async () => {
	const at = await opened(IN_SHOP);
	const cancelled = async (open: string | RegExp, method: string, fill?: () => Promise<void>) => {
		refused = method;
		await at.user.click(await button(at, open));
		await fill?.();
		await at.user.click(await button(at, "Save"));
		await at.screen.findByText(/refused/);
		await at.user.click(await button(at, "Cancel"));
		await waitFor(() => assert.ok(at.screen.queryByRole("dialog") === null));
		assert.ok(at.screen.queryByText(/refused/) === null, `${open}, closed`);
		await at.user.click(await button(at, open));
		await button(at, "Cancel");
		assert.ok(at.screen.queryByText(/refused/) === null, `${open}, opened again`);
		await at.user.click(await button(at, "Cancel"));
		await waitFor(() => assert.ok(at.screen.queryByRole("dialog") === null));
	};
	await cancelled("Edit", "editProfile");
	await cancelled("Add an entry", "changeMemory", async () =>
		at.user.type(await at.screen.findByRole("textbox", { name: "Text" }), "Ship."),
	);
	await cancelled("New coordinator", "makeThing", async () =>
		at.user.type(await at.screen.findByRole("textbox", { name: "Name" }), "Ann"),
	);
});

it("says so when another person changed the role that is being edited", async () => {
	const at = await opened(IN_SHOP);
	await at.user.click(await button(at, "Edit Lander"));
	await at.user.type(await at.screen.findByRole("textbox", { name: "Name" }), " two");
	theirs.roles.set([{ ...ROLE, rev: 4, instruction: "Theirs." }]);
	await at.screen.findByText("Theirs.");
	await at.user.click(await button(at, "Save"));
	await at.screen.findByText(/changed while you were editing/);
	assert.equal((at.screen.getByRole("textbox", { name: "Name" }) as HTMLInputElement).value, "Lander two");
});

it("adds, confirms, removes and clears memory, and takes a change back", async () => {
	const at = await opened(IN_SHOP);
	await at.screen.findByText(/Stale: check it/);
	await at.user.click(await button(at, "Still true"));
	await at.user.click((await at.screen.findAllByRole("button", { name: "Remove" }))[0]!);
	await at.user.click(await button(at, "Add an entry"));
	await at.user.type(await at.screen.findByRole("textbox", { name: "Text" }), "Ship on Monday.");
	await at.user.click(await button(at, "Save"));
	await at.user.click(await button(at, "Clear memory"));
	const ask = within(await at.screen.findByRole("dialog"));
	await at.user.click(ask.getByRole("button", { name: "Clear memory" }));
	await waitFor(() =>
		assert.deepEqual(calls(at, "changeMemory"), [
			{ update: [{ id: "old", rev: 2 }] },
			{ remove: [{ id: "fresh", rev: 2 }] },
			{ add: [{ text: "Ship on Monday.", section: "facts", confidence: "high" }] },
			{
				remove: [
					{ id: "fresh", rev: 2 },
					{ id: "old", rev: 2 },
				],
			},
		]),
	);
	await at.user.click(await button(at, "Changes"));
	await at.screen.findByText(/· Dream Mode$/);
	await at.user.click(await button(at, "Undo"));
	await waitFor(() => assert.deepEqual(calls(at, "undoMemory"), [{ change: "m1" }]));
});

const run = (id: string, at: number): DreamRun => ({
	id,
	at: at as EpochMs,
	by: { kind: "plugin" },
	sessions: [sessionOf(fix)],
	tokens: 10,
	error: "",
});

it("says when the last five dreams changed nothing, and what to do", async () => {
	const at = await opened(IN_SHOP, { runs: [14, 13, 12, 11, 10].map((when) => run(`r${when}`, when)) });
	await at.screen.findByText(/^The last 5 dreams changed nothing\. To save tokens, turn Dream Mode off/);
});

it("says why a dream read nothing where sessions may hold what is known about a person", async () => {
	const none = [14, 13, 12, 11, 10].map((when) => ({ ...run(`r${when}`, when), sessions: [], error: PERSONAL }));
	const at = await opened(IN_SHOP, { runs: none });
	await at.screen.findByText(/Read nothing: every session with news may hold what is known about a person/);
	assert.equal(at.screen.queryByText(/changed nothing/), null);
});

it("counts a dream as idle only when that is sure", () => {
	const runs = [14, 13, 12, 11, 10].map((when) => run(`r${when}`, when));
	const change = (id: string, at: number, undone = false) => ({ id, at: at as EpochMs, undone });
	assert.equal(dreamsIdle(runs, [], 0), true);
	assert.equal(dreamsIdle(runs.slice(1), [], 0), false, "only four");
	assert.equal(dreamsIdle(runs, [change("r12", 12)], 1), false, "one changed the memory");
	assert.equal(dreamsIdle(runs, [change("r12", 12, true)], 2), false, "also when it was undone");
	assert.equal(dreamsIdle(runs, [change("other", 13)], 1), true, "someone else did");
	assert.equal(dreamsIdle(runs, [change("other", 13)], 9), false, "older changes are no longer kept");
	assert.equal(dreamsIdle(runs, [change("other", 9)], 9), true, "all since the first dream are");
});

it("puts what needs the reader on top: requests with their place, and jobs to accept or drop", async () => {
	const at = await opened({}, { mine: [REPORTED, STOPPED] });
	const needs = within(await at.screen.findByRole("region", { name: "Needs you" }));
	const which = await needs.findByRole("link", { name: "Which cart?" });
	assert.match(which.getAttribute("href")!, new RegExp(fix));
	// At its own place: a guest of that project can't open Pi's root.
	const may = needs.getByRole("link", { name: "May Otto open a job?" }).getAttribute("href")!;
	assert.match(may, new RegExp(`${shop}.*~inbox/q2`));
	needs.getByText("A question in Shop › Fix the cart");
	needs.getByText(/^Reported done, not accepted yet · Shop/);
	needs.getByText("The cart is fast.");
	needs.getByText("Its last answer, without evidence");
	await at.user.click((await needs.findAllByRole("button", { name: "Accept" }))[0]!);
	await waitFor(() => assert.deepEqual(calls(at, "closeJob"), [{ job: "done", outcome: "accepted" }]));
	await at.user.click(needs.getAllByRole("button", { name: "Drop" })[1]!);
	const ask = within(await at.screen.findByRole("dialog"));
	await at.user.click(ask.getByRole("button", { name: "Drop" }));
	await waitFor(() => assert.deepEqual(calls(at, "closeJob")[1], { job: "cut", outcome: "dropped" }));
	assert.deepEqual(at.errors, []);
});

it("lists a bot's jobs with what can be done, the closed ones folded, and the project's rule", async () => {
	const at = await opened(IN_SHOP, {
		jobs: [ASKED, job("busy", {}), job("theirs", { coordinatorName: "", canAct: false }), CLOSED],
	});
	const jobs = within(await at.screen.findByRole("region", { name: "Jobs" }));
	const answer = (await jobs.findByRole("link", { name: "Answer" })).getAttribute("href")!;
	assert.match(answer, new RegExp(`${shop}.*~inbox/q2`));
	jobs.getByText(/^Working · Otto/);
	jobs.getByText(/^Working · A coordinator/);
	await at.user.click(await jobs.findByRole("button", { name: "Stop" }));
	await waitFor(() => assert.deepEqual(calls(at, "stopJob"), [{ job: "busy" }]));
	assert.equal(jobs.queryByText("Job old"), null);
	await at.user.click(jobs.getByRole("button", { name: "1 closed job" }));
	jobs.getByText("Job old");
	jobs.getByText("Ask first");
});

it("keeps the requests in sight when the jobs can't be read, and says so", async () => {
	const at = await opened({}, { jobsFail: true });
	const needs = within(await at.screen.findByRole("region", { name: "Needs you" }));
	await needs.findByRole("link", { name: "Which cart?" });
	needs.getByText("The jobs can't be read.");
});

for (const [who, place, name] of [
	["a bot", IN_SHOP, "Mara"],
	["a coordinator", COORDINATOR, "Otto"],
] as const)
	it(`shows ${who} to a person who may not follow its jobs`, async () => {
		const at = await opened(place, { ticks: ["read", "edit"], jobs: [REPORTED] });
		await at.screen.findByRole("heading", { name });
		await button(at, "Edit");
		assert.ok(at.screen.queryByText(REPORTED.title) === null);
		assert.deepEqual(at.errors, []);
	});

it("lets a guest of one project go from its bot to the list, which a phone shows alone, and back", async () => {
	const guest: Place = { focus: { kind: "workspace", workspace: shop }, path: [SHOP_ROW] };
	const picked = () => document.querySelector("[data-picked]") !== null;
	const at = await opened(guest);
	const back = (await at.screen.findByText("All bots")).closest("a")!.getAttribute("href")!;
	const bot = (await rowOf(at, "Mara")).getAllByRole("link")[0]!.getAttribute("href")!;
	assert.ok(picked());
	assert.notEqual(back, bot);
	assert.match(back, /\/~list\?/);
	assert.deepEqual(botsRoute.parse(["~list"]), { value: "list", inner: [] });
	await at.close(context);
	const list = await opened({ ...guest, route: "list" });
	await list.screen.findByRole("region", { name: "Needs you" });
	assert.ok(!picked());
	await rowOf(list, "Mara");
	assert.ok(list.screen.queryByText("Otto") === null, "a coordinator above the project is not named");
});

it("leaves out only the question a job waits for, not what else its session asks", async () => {
	const [question, other] = ASKS;
	const more = (request: string, type: string) => ({ ...question, request, type, description: request });
	const call = more("a call", CallRequest.name);
	const text = more("a text", ProfileRequest.name);
	const asking = { asks: [call, question!, text, other!] };
	const waiting = job("wait", { state: "waiting", session: sessionOf(fix) });
	let at = await opened({}, { ...asking, mine: [waiting] });
	const shown = async () => {
		const needs = within(await at.screen.findByRole("region", { name: "Needs you" }));
		await needs.findByText(other!.description);
		return asking.asks.map(({ description }) => description).filter((one) => needs.queryByText(one) !== null);
	};
	await at.screen.findByText(waiting.title);
	assert.deepEqual(await shown(), ["a call", "a text", other!.description]);
	await at.close(context);
	at = await opened({}, { ...asking, mine: [{ ...waiting, state: "stopped" }] });
	await at.screen.findByText(waiting.title);
	assert.deepEqual(await shown(), ["a call", question!.description, "a text", other!.description]);
});

it("leads from the requests it has no room for to the whole Inbox", async () => {
	const asks = [1, 2, 3, 4, 5, 6, 7].map((at) => ({
		...ASKS[1]!,
		request: `r${at}`,
		workspace: at < 2 ? docs : shop,
	}));
	const at = await opened({}, { asks });
	const more = await at.screen.findByRole("link", { name: "2 more in the Inbox" });
	assert.match(more.getAttribute("href")!, /\/~inbox\?/);
});

it("shows no section when nothing needs the reader", async () => {
	const at = await opened({}, { asks: [] });
	await rowOf(at, "Mara");
	assert.equal(at.screen.queryByText("Needs you"), null);
});

const TEXT = { role: "Keeper", soul: "Kind." };
const PROPOSAL: Proposal = {
	id: "p1",
	session: sessionOf(fix),
	at: 1 as EpochMs,
	why: "Clearer.",
	now: TEXT,
	next: TEXT,
	request: "q3" as never,
	state: "open",
	by: null,
	note: "",
};

it("says that an agent proposes a text", async () => {
	const at = await opened(IN_SHOP, { proposal: PROPOSAL });
	const look = await at.screen.findByRole("link", { name: "Look at it" });
	assert.match(look.getAttribute("href")!, new RegExp(`${shop}.*~inbox/q3`));
});

it("says that a proposed text was not applied", async () => {
	const at = await opened(IN_SHOP, { proposal: { ...PROPOSAL, request: null, state: "changed" } });
	await at.screen.findByText(/not applied: the bot had changed meanwhile/);
});

/** A form as Pi's Inbox shows it. */
const formProps = <P,>(input: unknown, sent: unknown[]) =>
	({
		input,
		canAnswer: true,
		compact: false,
		pending: false,
		refreshing: false,
		failed: false,
		answer: async (value: unknown) => void sent.push(value),
		decline: async () => void sent.push("declined"),
	}) as P;

const jobInput = () => {
	const { id, title, goal, doneWhen } = ASKED;
	return { job: id, workspace: shop, bot, coordinator: "Otto", project: "Shop", title, goal, doneWhen };
};

it("offers only Decline for a job that no longer waits for an answer", async () => {
	const dropped = { ...ASKED, state: "closed", request: null, closed: { outcome: "dropped", by: person, note: "" } };
	const at = await opened({}, { jobs: [dropped as Job] });
	const sent: unknown[] = [];
	at.render(<JobForm {...formProps<Parameters<typeof JobForm>[0]>(jobInput(), sent)} />);
	await at.screen.findByText("This job no longer waits for an answer. Approving it would open nothing.");
	for (const name of ["Approve", "Always allow in this project"])
		assert.equal(((await button(at, name)) as HTMLButtonElement).disabled, true, name);
	await at.user.click(await button(at, "Decline"));
	assert.deepEqual(sent, ["declined"]);
});

it("frames Open session, not Accept, for a job that nothing proves", async () => {
	const failed = job("bad", { state: "failed", why: "run-failed", request: "q2" as never });
	const at = await opened(IN_SHOP, { jobs: [STOPPED, failed, REPORTED] });
	const region = await at.screen.findByRole("region", { name: "Jobs" });
	const jobs = within(region);
	await waitFor(() => assert.equal(jobs.getAllByRole("button", { name: "Accept" }).length, 3));
	const order = [...region.querySelectorAll("[data-bot-job]")].map((row) =>
		[...row.querySelectorAll("a, button")].map((x) => x.textContent).filter((x) => /Accept|Open session/.test(x!)),
	);
	assert.equal(jobs.queryByRole("link", { name: "Answer" }), null, "its request was answered");
	const unproven = ["Open session", "Accept"];
	assert.deepEqual(order, [unproven, unproven, ["Accept", "Open session"]]);
});

it("asks whether a coordinator may open a job, with its goal and when it is done", async () => {
	const at = await opened({}, { jobs: [ASKED] });
	const sent: unknown[] = [];
	const input = jobInput();
	at.render(<JobForm {...formProps<Parameters<typeof JobForm>[0]>(input, sent)} />);
	await at.screen.findByText("Make the cart fast.");
	await at.screen.findByText("The cart opens within a second.");
	for (const name of ["Approve", "Always allow in this project", "Decline"])
		await at.user.click(await button(at, name));
	assert.deepEqual(sent, [{ choice: "approve" }, { choice: "always" }, "declined"]);
});

it("compares a proposed text with the one now, and offers no Apply once the bot changed", async () => {
	const now = { role: PROFILE.role, soul: PROFILE.soul };
	const next = { ...now, soul: "Kind." };
	const at = await opened({}, { proposal: PROPOSAL });
	const sent: unknown[] = [];
	const input = { proposal: "p1", workspace: shop, thing: { kind: "bot", id: bot }, name: "Mara", now, next };
	at.render(<ProfileForm {...formProps<Parameters<typeof ProfileForm>[0]>(input, sent)} />);
	const soul = within(await at.screen.findByRole("region", { name: "Soul" }));
	soul.getByText("Terse.");
	soul.getByText("Kind.");
	assert.equal(at.screen.queryByRole("region", { name: "Role" }), null, "only what changes");
	await at.user.click(await button(at, "Apply"));
	assert.deepEqual(sent, [{}]);
	theirs.profile.set({ ...PROFILE, rev: 5, soul: "Theirs." });
	await at.screen.findByText(/can't be applied any more/);
	assert.equal(((await button(at, "Apply")) as HTMLButtonElement).disabled, true);
});

it("offers no Apply once the bot changed, also to a person who may not follow its proposals", async () => {
	const now = { role: PROFILE.role, soul: PROFILE.soul };
	const at = await opened({}, { ticks: ["read", "edit"], proposal: PROPOSAL });
	theirs.profile.set({ ...PROFILE, rev: 5, soul: "Theirs." });
	const thing = { kind: "bot", id: bot };
	const input = { proposal: "p1", workspace: shop, thing, name: "Mara", now, next: { ...now, soul: "Kind." } };
	at.render(<ProfileForm {...formProps<Parameters<typeof ProfileForm>[0]>(input, [])} />);
	await at.screen.findByText(/can't be applied any more/);
});

it("opens the role form for the session the address asks for, and gives it a preset", async () => {
	const at = await opened({
		focus: { kind: "workspace", workspace: fix },
		path: [PI_ROW, SHOP_ROW, row(fix, SessionWorkspace.name, "Fix the cart")],
		route: "role",
	});
	await at.user.click(await button(at, "Reviewer"));
	await at.user.click(await button(at, "Save"));
	await waitFor(() => assert.equal(calls(at, "setRole").length, 1));
	const [role] = calls(at, "setRole") as unknown as [SpecialRole];
	assert.deepEqual([role.session, role.name, role.icon, role.rev], [fix, "Reviewer", "shield", undefined]);
});

it("changes a role at the revision read, and takes it away", async () => {
	const at = await opened(IN_SHOP);
	await at.user.click(await button(at, "Edit Lander"));
	await at.user.click(await button(at, "Crown"));
	await at.user.click(await button(at, "Save"));
	await waitFor(() => assert.equal(calls(at, "setRole").length, 1));
	const [role] = calls(at, "setRole") as unknown as [SpecialRole];
	assert.deepEqual([role.session, role.icon, role.rev], [land, "crown", 3]);
	await at.user.click(await button(at, "Remove the role Lander"));
	const ask = within(await at.screen.findByRole("dialog"));
	await at.user.click(ask.getByRole("button", { name: "Remove" }));
	await waitFor(() => assert.deepEqual(calls(at, "removeRole"), [{ session: land }]));
});

it("shows a coordinator and lets a session go", async () => {
	const at = await opened({ focus: { kind: "thing", workspace: pi, thing: otto } });
	await at.screen.findByRole("heading", { name: "Otto" });
	await at.user.click(await button(at, "Let Fix the cart go"));
	await waitFor(() => assert.deepEqual(calls(at, "letGo"), [{ session: fix }]));
});

it("shows a reader everything and offers no change", async () => {
	const at = await opened(IN_SHOP, { ticks: ["read", "follow"], jobs: [{ ...REPORTED, canAct: false }] });
	await at.screen.findByText("Prices are in cents.");
	const main = within(at.screen.getByRole("main"));
	assert.deepEqual(
		main.getAllByRole("button").map((one) => one.textContent),
		["Details", "Changes"],
	);
});

it("says that a project's bot was deleted, and offers a new one", async () => {
	const at = await opened(IN_SHOP, { withBot: false });
	await at.screen.findByText(/has no bot/);
	await button(at, "Make its bot");
});

it("gives an unedited bot a look of its own, the same each time, and keeps one that was picked", () => {
	const first: Look = { color: "#6366f1", shape: "round", expression: "curious", motion: "calm" };
	assert.deepEqual(lookOf("a", { edited: false, look: first }), lookFrom("a"));
	assert.notDeepEqual(lookFrom("a"), lookFrom("b"));
	assert.deepEqual(lookOf("a", { edited: false, look: LOOK }), LOOK);
	assert.deepEqual(lookOf("a", { edited: true, look: first }), first);
});

it("sends only the setting that was changed, not the ones beside it", async () => {
	const at = await opened();
	const sent: unknown[] = [];
	const held = {
		data: {
			settings: { ...FIRST_SETTINGS, dream: { ...FIRST_SETTINGS.dream, model: { provider: "p", model: "m" } } },
		},
		can: { edit: { set: async (next: unknown) => void sent.push(next) } },
	};
	at.render(<Settings {...({ held, readOnly: false, workspace: pi } as unknown as Parameters<typeof Settings>[0])} />);
	for (const name of [
		...[/^Pause every bot/, /^Look at projects/, /^Try a failed job/, /^Microphone/, /^Read answers/],
		...[/^Dream Mode/, /^Use the model of/, /^Archive idle sessions/],
	]) {
		const before = sent.length;
		await at.user.click(await at.screen.findByRole("switch", { name }));
		await waitFor(() => assert.equal(sent.length, before + 1));
	}
	assert.deepEqual(sent, [
		{ paused: true },
		{ looks: { on: true } },
		{ retries: 0 },
		{ voice: { listen: true } },
		{ voice: { speak: true } },
		{ dream: { on: true } },
		{ dream: { model: null } },
		{ archive: { on: true } },
	]);
});

it("reads its piece of the address, and offers the rail's items where they apply", () => {
	assert.deepEqual(botsRoute.parse(botsRoute.format("role")), { value: "role", inner: [] });
	assert.equal(botsRoute.parse(["else"]), undefined);
	const on = (workspaceKind: string, kind = "present") =>
		RAIL_ACTIONS.filter((one) =>
			one.appliesTo!({ kind: "workspace", workspaceKind, presence: { kind } } as never),
		).map(({ id }) => id);
	assert.deepEqual(on(Project.name), ["beowulf.bots.open-bot"]);
	assert.deepEqual(on(SessionWorkspace.name), ["beowulf.bots.set-role"]);
	assert.deepEqual(on(Project.name, "inert"), []);
});
