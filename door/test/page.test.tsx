// The door on page stand-ins: its button and key, its lists, the pick of a coordinator and the looks.
import assert from "node:assert/strict";
import { afterEach, it } from "node:test";
import {
	allow,
	constant,
	BACKGROUND_CONTEXT as context,
	type EpochMs,
	RequestInbox,
	sessionOf,
} from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import {
	type PageStandIns,
	pageStandIns,
	type StandIn,
	standIn,
	standInValue,
} from "@earendil-works/pi-roam/v1/testing/page";
import { componentOf } from "@earendil-works/pi-roam/v1/web";
import { TitleBarItem } from "@earendil-works/pi-roam/v1/web/chrome";
import { waitFor, within } from "@testing-library/dom";
import type { ReactNode } from "react";
import { BotKind, CoordinatorKind, FIRST_SETTINGS, type Job, JobsForMe, SettingsKind } from "../../contract.ts";
import web from "../../web.tsx";
import { type Talk, Talks, Today } from "../contract.ts";

const pi = ids.workspace("pi");
const shop = ids.workspace("shop");
const fix = ids.workspace("fix");
const otto = ids.thing("c1", CoordinatorKind);
const ann = ids.thing("c2", CoordinatorKind);
const all = ids.thing("s1", SettingsKind);
const PI = ids.kind("pi.things.pi");
const DAY = 86_400_000;
const now = Date.now() as EpochMs;
const job = (title: string, fields: Partial<Job>): Job => ({
	id: title,
	coordinator: otto,
	coordinatorName: "Otto",
	project: shop,
	projectName: "Shop",
	bot: ids.thing("b1", BotKind),
	session: null,
	asker: sessionOf(fix),
	title,
	goal: "Make the cart fast.",
	doneWhen: "The cart opens within a second.",
	state: "running",
	request: null,
	report: null,
	why: "none",
	detail: "",
	askedAt: now,
	openedAt: now,
	changedAt: now,
	closed: null,
	canAct: true,
	hidden: false,
	...fields,
});
const talk = (coordinator: typeof otto, name: string): Talk => ({
	...{ coordinator, name, place: pi, session: null, sessionName: "" },
});
const LOOKS = {
	next: null,
	wakes: 2,
	held: 1,
	projects: [
		{ project: shop, name: "Shop", last: now, broken: "gh is not signed in", muted: false },
		{ project: fix, name: "Docs", last: null, broken: "", muted: true },
	],
};
const LOOK = { color: "#e44f67", shape: "cloud", expression: "happy", motion: "calm" };
/** Every member of the kind must be there, though the door calls `mute` alone. */
const METHODS = [
	...["mute", "askPerson", "lookAt", "aboutPerson", "rememberPerson", "openJob", "seeJobs", "closeOwnJob", "propose"],
	...["memoryChanges", "editProfile", "pause", "changeMemory", "undoMemory", "dreamNow", "takeOn", "letGo"],
];
const inboxOf = (asks: boolean): StandIn => ({
	serve: (host) =>
		host.serve(
			RequestInbox,
			() => {
				const ask = { request: "q1", description: "Which cart?", place: "Root › Shop", workspace: shop };
				const rows = asks ? [ask] : [];
				const actionablePage = async () => ({ rows });
				return { revision: constant("1"), count: async () => 1, page: actionablePage, actionablePage } as never;
			},
			{ admit: () => constant(allow({})) },
		),
});

let page: PageStandIns | undefined;
afterEach(() => page?.close(context));

async function opened({
	talks = [],
	running = [],
	done = [],
	mine = [],
	inbox = false,
	jobsFail = false,
	todayFails = false,
	ticks = ["read", "edit", "follow"],
}: {
	jobsFail?: boolean;
	todayFails?: boolean;
	ticks?: string[];
	talks?: Talk[];
	running?: Job[];
	done?: Job[];
	mine?: Job[];
	inbox?: boolean;
}) {
	const open = { admit: () => constant(allow({})) };
	page = await pageStandIns(
		{
			builtIns: ["things", "transcript", "mentions", "preferences", "sessions", "providers", "coding"],
			// No title bar here: the button shows where it is declared.
			components: [componentOf(TitleBarItem, ({ children }: { children: ReactNode }) => children)],
			facets: [{ name: "beowulf.bots", facet: web }],
			tree: {
				workspace: pi,
				kind: PI,
				name: "Pi",
				things: [
					{ thing: otto, kind: CoordinatorKind.name, name: "Otto", ticks },
					{ thing: ann, kind: CoordinatorKind.name, name: "Ann", ticks: ["read"] },
					{ thing: all, kind: SettingsKind.name, name: "Bots", ticks: ["read"] },
				],
				children: [{ workspace: shop, kind: Project.name, name: "Shop" }],
			},
			serve: [
				inboxOf(inbox),
				{
					serve: (host) => {
						host.serve(JobsForMe, () => ({ jobs: constant(mine) }) as never, open);
						host.serve(Talks, () => ({ talks: constant(talks) }) as never, open);
						host.serve(Today, () => ({ running: constant(running), done: constant(done) }) as never, open);
					},
				},
				standIn(
					SettingsKind,
					({ self }) => ({ settings: () => standInValue(FIRST_SETTINGS).watch(self) }) as never,
				),
				standIn(
					CoordinatorKind,
					({ self, answer }) =>
						({
							...Object.fromEntries(
								METHODS.map((name) => [name, (args: never, ctx: never) => answer(name, args, ctx)]),
							),
							looks: () => standInValue(LOOKS).watch(self),
							profile: () => standInValue({ rev: 0, edited: false, role: "", soul: "", look: LOOK }).watch(self),
							paused: () => standInValue(false).watch(self),
							memory: () => standInValue({ rev: 0, entries: [] }).watch(self),
							dreams: () => standInValue({ open: null, runs: [] }).watch(self),
							sessions: () => standInValue([]).watch(self),
							jobs: () => standInValue([]).watch(self),
							proposal: () => standInValue(null).watch(self),
						}) as never,
				),
			],
			answers: () => null,
		} as Parameters<typeof pageStandIns>[0],
		context,
	);
	if (jobsFail) page.behavior.failHolds(JobsForMe, "The jobs can't be read.");
	if (todayFails) page.behavior.failHolds(Today, "Today can't be read.");
	// The door is there by itself, as on every page.
	page.render(null);
	return page;
}
const button = (at: PageStandIns, name: string | RegExp) => at.screen.findByRole("button", { name });

it("says how to make a coordinator, and opens and closes by key too", async () => {
	const at = await opened({});
	await at.user.click(await button(at, "Coordinator"));
	const sheet = within(await at.screen.findByRole("dialog", { name: "Coordinator" }));
	await sheet.findByText(/There is no coordinator yet/);
	assert.match((await sheet.findByRole("link", { name: "Open Bots" })).getAttribute("href")!, /beowulf\.bots/);
	await at.user.keyboard("{Escape}");
	await waitFor(() => assert.equal(at.screen.queryByRole("dialog"), null));
	await at.user.keyboard("{Control>}{Shift>}j{/Shift}{/Control}");
	await at.screen.findByRole("dialog", { name: "Coordinator" });
	await at.user.keyboard("{Control>}{Shift>}j{/Shift}{/Control}");
	await waitFor(() => assert.equal(at.screen.queryByRole("dialog"), null));
	assert.deepEqual(at.errors, []);
});

it("counts and lists what needs the reader, what runs and what was done today", async () => {
	const waiting = job("Pay", { state: "waiting" });
	const closed = { state: "closed", closed: { outcome: "accepted", by: { kind: "plugin" }, note: "" } } as const;
	const at = await opened({
		inbox: true,
		mine: [waiting, job("Ship", { state: "failed", why: "run-failed" })],
		running: [waiting, ...["A", "B", "C", "D", "E", "F"].map((name) => job(`Run ${name}`, {}))],
		done: [job("Prices", closed), job("Old", { ...closed, changedAt: (now - DAY - 1) as EpochMs })],
	});
	await at.user.click(await button(at, "Coordinator: 3 waiting for you"));
	const part = async (name: string) => within(await at.screen.findByRole("region", { name }));
	const needs = await part("Needs you");
	needs.getByText("Which cart?");
	needs.getByText("Pay");
	needs.getByText("Ship");
	const running = await part("Running");
	assert.equal(running.queryByText("Pay"), null);
	assert.equal(running.queryByText("Run F"), null);
	await at.user.click(running.getByRole("button", { name: "1 more" }));
	running.getByText("Run F");
	const done = await part("Done today");
	done.getByText("1");
	assert.equal(done.queryByText("Prices"), null);
	await at.user.click(done.getByRole("button", { name: "Done today: 1" }));
	done.getByText("Prices");
	assert.equal(done.queryByText("Old"), null);
	assert.deepEqual(at.errors, []);
});

it("remembers the coordinator the person picked", async () => {
	const at = await opened({ talks: [talk(ann, "Ann"), talk(otto, "Otto")] });
	await at.user.click(await button(at, "Coordinator"));
	await at.screen.findByRole("region", { name: "Conversation with Ann" });
	await at.user.click(await at.screen.findByRole("combobox", { name: /Talk to/ }));
	await at.user.click(await at.screen.findByRole("option", { name: "Otto" }));
	await at.screen.findByRole("region", { name: "Conversation with Otto" });
	await at.user.keyboard("{Escape}");
	await waitFor(() => assert.equal(at.screen.queryByRole("dialog"), null));
	await at.user.click(await button(at, "Coordinator"));
	await at.screen.findByRole("region", { name: "Conversation with Otto" });
	assert.deepEqual(at.errors, []);
});

it("shows the looks, what is broken in them, and mutes a project", async () => {
	const at = await opened({ talks: [talk(otto, "Otto")] });
	await at.user.click(await button(at, "Coordinator"));
	await at.screen.findByText("1 look failed");
	await at.user.click(await button(at, "Looks at projects"));
	await at.screen.findByText("Off. An Admin turns looks on in the Bots settings.");
	await at.screen.findByText(`Woken 2 of at most ${FIRST_SETTINGS.looks.wakesPerDay} times in the last 24 hours.`);
	await at.screen.findByText("The last look failed: gh is not signed in");
	await at.user.click(await button(at, "Mute Shop"));
	await at.user.click(await button(at, "Unmute Docs"));
	const muted = () => at.log.calls.filter(({ method }) => method === "mute").map(({ args }) => args);
	await waitFor(() =>
		assert.deepEqual(muted(), [
			{ project: shop, muted: true },
			{ project: fix, muted: false },
		]),
	);
	assert.deepEqual(at.errors, []);
});

it("keeps the rest for a person who may not follow the coordinator, and when the jobs that wait can't be read", async () => {
	const at = await opened({
		...{ talks: [talk(otto, "Otto")], running: [job("Run A", {})] },
		...{ inbox: true, jobsFail: true, ticks: ["read"] },
	});
	await at.user.click(await button(at, "Coordinator: 1 waiting for you"));
	const needs = within(await at.screen.findByRole("region", { name: "Needs you" }));
	needs.getByText("Which cart?");
	needs.getByText("The jobs can't be read.");
	await at.screen.findByText("Run A");
	await at.screen.findByRole("region", { name: "Conversation with Otto" });
});

it("keeps what needs the reader and the conversation when today's jobs can't be read", async () => {
	const at = await opened({ talks: [talk(otto, "Otto")], inbox: true, todayFails: true });
	await at.user.click(await button(at, "Coordinator: 1 waiting for you"));
	await at.screen.findByRole("region", { name: "Conversation with Otto" });
	const part = (name: string) => within(at.screen.getByRole("region", { name }));
	part("Needs you").getByText("Which cart?");
	await at.user.click(await button(at, "Done today"));
	for (const name of ["Running", "Done today"]) part(name).getByText("Today can't be read.");
	await button(at, "Looks at projects");
});
