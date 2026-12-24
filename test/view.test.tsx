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
	type Look,
	type MemoryChange,
	type Profile,
	SettingsKind,
	type SpecialRole,
} from "../contract.ts";
import { BotsAppView, type BotsRoute, botsRoute } from "../view/app.tsx";
import { dreamsIdle, lookOf } from "../view/data.ts";
import { lookFrom } from "../view/look.ts";
import { RAIL_ACTIONS } from "../view/rail.tsx";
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

/** One open question, asked by the session "Fix the cart". */
const INBOX: StandIn = {
	serve: (host) =>
		host.serve(
			RequestInbox,
			() => {
				const actionablePage = async () => ({
					rows: [{ workspace: pi, conversation: { session: fix, key: "1" } }],
				});
				return {
					revision: constant("1"),
					count: async () => 1,
					page: actionablePage,
					actionablePage,
				} as never;
			},
			{ admit: () => constant(allow({})) },
		),
};

/** Members that only log their calls. */
const answers = (names: string[], answer: (name: string, args: never, ctx: never) => unknown) =>
	Object.fromEntries(names.map((name) => [name, (args: never, ctx: never) => answer(name, args, ctx)]));

let page: PageStandIns | undefined;
/** What another person changes while the page is open. */
let theirs: {
	profile: ReturnType<typeof standInValue<Profile>>;
	roles: ReturnType<typeof standInValue<SpecialRole[]>>;
};
afterEach(() => page?.close(context));

type Place = { focus?: Target | null; path?: AppProps["path"]; route?: BotsRoute };
const row = (workspace: typeof pi, kind: AppProps["path"][number]["kind"], name: string) =>
	({ workspace, kind, name, present: true, opensWith: null }) as AppProps["path"][number];
const PI_ROW = row(pi, PI, "Pi");
const SHOP_ROW = row(shop, Project.name, "Shop");
const IN_SHOP: Place = { focus: { kind: "workspace", workspace: shop }, path: [PI_ROW, SHOP_ROW] };

async function opened(
	{ focus = null, path = [PI_ROW], route = "bot" }: Place = {},
	{
		ticks = ["read", "edit"],
		withBot = true,
		runs = [],
	}: { ticks?: string[]; withBot?: boolean; runs?: DreamRun[] } = {},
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
				INBOX,
				standIn(
					BotKind,
					({ self, answer }) =>
						({
							profile: () => profile.watch(self),
							paused: () => paused.watch(self),
							memory: () => standInValue(shared.memory).watch(self),
							dreams: () => standInValue(shared.dreams).watch(self),
							roles: () => roles.watch(self),
							jobs: () => standInValue([]).watch(self),
							proposal: () => standInValue(null).watch(self),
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
							jobs: () => standInValue([]).watch(self),
							proposal: () => standInValue(null).watch(self),
							...answers(["openJob", "seeJobs", "closeOwnJob", "propose"], answer),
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
				const now = { editProfile: theirs.profile, setRole: theirs.roles }[method]?.value;
				const rev = Array.isArray(now) ? now[0]?.rev : now?.rev;
				if (args.rev !== undefined && args.rev !== rev) throw invalid("args", "bots: read it again");
				return null;
			},
		} as Parameters<typeof pageStandIns>[0],
		context,
	);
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
	const at = await opened(IN_SHOP, { ticks: ["read"] });
	await at.screen.findByText("Prices are in cents.");
	const main = within(at.screen.getByRole("main"));
	assert.deepEqual(
		main.getAllByRole("button").map((one) => one.textContent),
		["Changes"],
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
	for (const name of [/^Pause every bot/, /^Dream Mode/, /^Use the model of/, /^Archive idle sessions/]) {
		const before = sent.length;
		await at.user.click(await at.screen.findByRole("switch", { name }));
		await waitFor(() => assert.equal(sent.length, before + 1));
	}
	assert.deepEqual(sent, [
		{ paused: true },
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
