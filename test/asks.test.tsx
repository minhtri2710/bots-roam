// What a session with a calendar's mark asks shows in its own chat alone: every other place says that something waits, with
// the way there, and answers nothing. On a page of a real browser with a real server.
import assert from "node:assert/strict";
import { it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	Request,
	type RequestId,
	type SessionId,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { type ComponentPage, componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { componentOf, slotOf, useThing } from "@earendil-works/pi-roam/v1/web";
import { TitleBarItem } from "@earendil-works/pi-roam/v1/web/chrome";
import { SessionFrame } from "@earendil-works/pi-roam/v1/web/coding";
import { waitFor, within } from "@testing-library/dom";
import type { ReactNode } from "react";
import { BotKind } from "../contract.ts";
import { Written } from "../looks/ask.tsx";
import { HeldAnswers } from "../looks/held-contract.ts";
import { BotsRail } from "../rail/rail.tsx";
import { mark } from "../remind/test/page.node.ts";
import { BotPage } from "../view/bot.tsx";
import { BOT_READ } from "../view/data.ts";
import { NeedsYou } from "../view/needs.tsx";
import { ofBots } from "../view/stray.tsx";
import { WaitingSessions } from "../view/waiting.tsx";
import { asksPerson, subagentAsks } from "./asks.node.ts";
import {
	ask,
	askCall,
	moveSession,
	newCoordinator,
	newJob,
	newProject,
	newSession,
	newWorktree,
} from "./world.node.ts";

const WIDE = { width: 1280, height: 900, phone: false };
const NARROW = { width: 390, height: 844, phone: true };
const BUILT_INS = ["things", "transcript", "mentions", "preferences", "sessions", "providers", "coding", "commands"];
const UNNAMED = "Something waits for you";
const SECRET = /entist|Tooth/;
const LAST = { outcome: "none", summary: "The dentist is at nine.", evidence: "" } as const;

async function world(viewport = WIDE, withDoor = true) {
	const at = await componentPage({
		as: "owner",
		viewport,
		...(withDoor && {
			builtIns: BUILT_INS,
			components: [componentOf(TitleBarItem, ({ children }: { children: ReactNode }) => children)],
		}),
	});
	const chat = await newSession(at.team, "Otto's");
	const coordinator = await newCoordinator(at.team, "Otto", [chat]);
	const shop = await newProject(at.team, "Shop");
	const by = { ...shop, asker: chat, coordinator, coordinatorName: "Otto" };
	return { at, chat, shop, by, marked: await newSession(shop.project, "Dentist") };
}
const shownWords = () => `${document.body.innerText}${document.body.innerHTML}`;
const tellsNothing = () => assert.doesNotMatch(shownWords(), SECRET);
type In = ReturnType<typeof within<typeof import("@testing-library/dom").queries>>;
const waits = (part: In, count: number) =>
	waitFor(() => assert.equal(part.getAllByRole("link", { name: UNNAMED }).length, count));
const hrefs = (part: In) => part.getAllByRole("link", { name: UNNAMED }).map((one) => one.getAttribute("href")!);
const Needs = ofBots(() => (
	<WaitingSessions>
		<NeedsYou />
	</WaitingSessions>
));
/**
 * The row of `what` on the page. Not looked for by its role, which an open sheet takes from what is behind it, nor in the
 * region that was found before: with its last row that leaves the page whole, the row still in it.
 */
const rowOf = (what: string) =>
	[...document.querySelectorAll("[data-ask]")].find(({ textContent }) => textContent === what);
const answersCart = async (at: ComponentPage, part: In) => {
	await at.loaded();
	await at.user.click(await part.findByRole("button", { name: "Which cart?" }));
	const sheet = within(await at.screen.findByRole("dialog", { name: "Needs you" }));
	await at.user.type(await sheet.findByRole("textbox"), "The red one");
	await new Promise((resolve) => setTimeout(resolve, 700));
	await at.user.click(await sheet.findByRole("button", { name: /^(Answer|Send|Reply|Submit)/ }));
	await waitFor(() => assert.equal(rowOf("Which cart?"), undefined));
};

for (const viewport of [WIDE, NARROW])
	it(`says in the door only that something of a marked session waits, and answers the rest in place, at ${viewport.width}`, async () => {
		const { at, shop, marked } = await world(viewport);
		await mark(marked);
		await ask(marked, "Dentist at nine?", ["Dr Tooth", "Nobody"]);
		await subagentAsks(marked, "Which dentist?");
		await askCall(marked, "dentist_call");
		await ask(await newSession(shop.project, "Cart"), "Which cart?");
		at.render(null);
		const door = await at.screen.findByRole("button", { name: "Coordinator: 4 waiting for you" });
		await at.loaded();
		await at.user.click(door);
		// On a phone the lists are folded at first.
		if (viewport.phone) {
			const line = await at.screen.findByRole("button", { name: /^4 need you/ });
			tellsNothing();
			await at.user.click(line);
		}
		const needs = within(await at.screen.findByRole("region", { name: "Needs you" }));
		await needs.findByRole("button", { name: "Which cart?" });
		await waits(needs, 3);
		tellsNothing();
		for (const href of hrefs(needs)) assert.ok(href.includes(marked), href);
		assert.equal(needs.queryByRole("button", { name: /^(Answer|Allow|Approve|Decline)/ }), null);
		await answersCart(at, needs);
		tellsNothing();
	});

it("takes the words away from a list and from an answer that are open when the session is marked", async () => {
	const { at, marked } = await world();
	await ask(marked, "Dentist at nine?");
	at.render(<Needs />);
	const needs = within(await at.screen.findByRole("region", { name: "Needs you" }));
	const row = await needs.findByRole("button", { name: "Dentist at nine?" });
	await at.loaded();
	await at.user.click(row);
	const sheet = within(await at.screen.findByRole("dialog", { name: "Needs you" }));
	await sheet.findByText("Dentist at nine?");
	await sheet.findByRole("button", { name: "Decline" });
	await mark(marked);
	await waitFor(() => tellsNothing());
	const now = within(await at.screen.findByRole("dialog", { name: "Needs you" }));
	const link = await now.findByRole("link", { name: UNNAMED });
	assert.ok(link.getAttribute("href")!.includes(marked));
	assert.equal(now.queryByRole("button", { name: "Decline" }), null);
	await at.user.keyboard("{Escape}");
	await waits(needs, 1);
	assert.equal(needs.queryByRole("button"), null);
});

it("keeps what a person typed when the session is marked meanwhile, to copy and not to send", async () => {
	const { at, marked } = await world();
	await ask(marked, "Dentist at nine?");
	at.render(<Needs />);
	const needs = within(await at.screen.findByRole("region", { name: "Needs you" }));
	await at.loaded();
	await at.user.click(await needs.findByRole("button", { name: "Dentist at nine?" }));
	const sheet = () => at.screen.findByRole("dialog", { name: "Needs you" });
	await at.user.type(await within(await sheet()).findByRole("textbox"), "Rather at ten");
	await mark(marked);
	await waitFor(() => tellsNothing());
	const now = within(await sheet());
	const mine = await now.findByRole<HTMLTextAreaElement>("textbox", { name: "What you wrote" });
	assert.deepEqual([mine.value, mine.readOnly], ["Rather at ten", true]);
	now.getByText(/shows only in its session.*nothing is sent from here/);
	now.getByRole("link", { name: UNNAMED });
	assert.equal(now.queryByRole("button", { name: /^(Submit|Answer|Send|Decline)/ }), null);
	assert.deepEqual(
		at.calls.log.filter(({ method }) => method === "answer" || method === "decline"),
		[],
	);
});

const cart = async (viewport = WIDE) => {
	const { at, chat, shop, marked } = await world(viewport);
	const request = await asksPerson(chat, "Which cart?");
	at.render(<Needs />);
	const needs = within(await at.screen.findByRole("region", { name: "Needs you" }));
	const open = async (what = /Which cart/) => {
		await at.loaded();
		await at.user.click(await needs.findByRole("button", { name: what }));
		const sheet = within(await at.screen.findByRole("dialog", { name: "Needs you" }));
		return { sheet, field: await sheet.findByRole<HTMLTextAreaElement>("textbox") };
	};
	const close = async () => {
		await at.user.keyboard("{Escape}");
		await waitFor(() => assert.equal(at.screen.queryByRole("dialog"), null));
	};
	const kept = () => slotOf(at.host, Written, `${at.person}:${request}`).read();
	return { at, chat, shop, marked, needs, request, open, close, kept };
};
/** Longer than an answer can be taken back. */
const SENT = { timeout: 8_000 };

for (const viewport of [WIDE, { ...NARROW, width: 380 }])
	it(`goes on taking what is typed to a coordinator while another request arrives, at ${viewport.width}`, async () => {
		const { at, shop, needs, open } = await cart(viewport);
		const { sheet, field } = await open();
		await at.user.type(field, "The red");
		await ask(await newSession(shop.project, "Other"), "Something else?");
		await needs.findByText("Something else?");
		await at.loaded();
		await at.user.keyboard(" one");
		assert.equal((await sheet.findByRole<HTMLTextAreaElement>("textbox")).value, "The red one");
	});

it("has what was written to a coordinator there again when the sheet was closed, and in no other question", async () => {
	const { at, marked, open, close } = await cart();
	await at.user.type((await open()).field, "The red one");
	await close();
	await asksPerson(marked, "Which wheel?");
	assert.equal((await open(/Which wheel/)).field.value, "");
	await close();
	assert.equal((await open()).field.value, "The red one");
});

it("keeps what was written to a coordinator when sending fails, and drops it once it went out", async () => {
	const { at, open, close, kept } = await cart();
	await at.user.type((await open()).field, "The red one");
	at.calls.refuse(HeldAnswers, "hold", new Error("The link was lost."));
	await at.user.click(at.screen.getByRole("button", { name: "Send" }));
	await waitFor(() => assert.ok(document.querySelector("[role=dialog] [role=alert]")));
	await close();
	const { sheet, field } = await open();
	assert.equal(field.value, "The red one");
	await at.user.click(await sheet.findByRole("button", { name: "Send" }));
	await waitFor(() => assert.equal(at.screen.queryByRole("dialog"), null), SENT);
	await waitFor(() => assert.equal(kept(), ""));
});

/** How the request ended, as the page's person may read it. */
const answerOf = (at: ComponentPage, request: RequestId) =>
	at.host.root(async (ctx) => {
		const { outcome } = await withTicks(await ctx.get(Request, { request }), "view")!.read({}, ctx);
		return outcome as { answers?: { answer: unknown }[] } | null;
	}, context);

it("takes back a wrong press within 3 seconds: nothing is sent, and the form is as it was", async () => {
	const { at, request, open } = await cart();
	const { sheet, field } = await open();
	await at.user.type(field, "The red one");
	await at.user.click(await sheet.findByRole("button", { name: "Leave it" }));
	await sheet.findByText("Your answer goes out in 3 seconds: Leave it");
	assert.equal(sheet.queryByRole("button", { name: "Yes" }), null);
	await at.user.click(await sheet.findByRole("button", { name: "Take back" }));
	assert.equal((await sheet.findByRole<HTMLTextAreaElement>("textbox")).value, "The red one");
	await new Promise((resolve) => setTimeout(resolve, 4_000));
	assert.equal(await answerOf(at, request), null);
	await sheet.findByRole("button", { name: "Yes" });
});

it("sends a choice by itself after 3 seconds, once, and closes the sheet", async () => {
	const { at, request, open } = await cart();
	const { sheet } = await open();
	const began = Date.now();
	await at.user.click(await sheet.findByRole("button", { name: "Yes" }));
	await sheet.findByText("Your answer goes out in 3 seconds: Yes");
	assert.equal(await answerOf(at, request), null);
	await waitFor(() => assert.equal(at.screen.queryByRole("dialog"), null), SENT);
	assert.ok(Date.now() - began >= 3_000);
	assert.deepEqual(
		(await answerOf(at, request))?.answers?.map(({ answer }) => answer),
		[{ choice: "Yes" }],
	);
	assert.equal(at.calls.log.filter(({ method }) => method === "answer").length, 0, "the server alone sends it");
});

for (const [how, hide] of [
	["hidden", () => document.dispatchEvent(new Event("visibilitychange"))],
	["closed", () => window.dispatchEvent(new PageTransitionEvent("pagehide"))],
] as const)
	it(`sends it at once when the page is ${how}`, async () => {
		const { at, request, open } = await cart();
		const { sheet } = await open();
		await at.user.click(await sheet.findByRole("button", { name: "Yes" }));
		await sheet.findByRole("button", { name: "Take back" });
		const began = Date.now();
		if (how === "hidden") Object.defineProperty(document, "visibilityState", { configurable: true, value: "hidden" });
		try {
			hide();
			await waitFor(async () => assert.notEqual(await answerOf(at, request), null));
			assert.ok(Date.now() - began < 2_000, "not by the clock");
		} finally {
			Reflect.deleteProperty(document, "visibilityState");
		}
	});

it("leaves the 3 seconds to the page that answered when another one that shows the question is hidden", async () => {
	const { at, request, open } = await cart();
	const { sheet } = await open();
	const began = Date.now();
	Object.defineProperty(document, "visibilityState", { configurable: true, value: "hidden" });
	try {
		// As another page of the same person does.
		await at.host.root(async (ctx) => {
			await (await ctx.get(HeldAnswers, {})).hold({ request, answer: { choice: "Yes" } }, ctx);
		}, context);
		await sheet.findByRole("button", { name: "Take back" });
		window.dispatchEvent(new PageTransitionEvent("pagehide"));
		await waitFor(async () => assert.notEqual(await answerOf(at, request), null), SENT);
		assert.ok(Date.now() - began >= 3_000);
	} finally {
		Reflect.deleteProperty(document, "visibilityState");
	}
});

it("says that it was sent when the session is marked while it can be taken back", async () => {
	const { at, chat, open } = await cart();
	const { sheet } = await open();
	await at.user.click(await sheet.findByRole("button", { name: "Yes" }));
	await sheet.findByRole("button", { name: "Take back" });
	await mark(chat);
	await at.screen.findByText("Your answer is being sent.");
	await at.screen.findByText("Your answer was sent.", {}, SENT);
});

it("drops what was written to a coordinator once the question was dismissed", async () => {
	const { at, open, kept } = await cart();
	const { sheet, field } = await open();
	await at.user.type(field, "The red one");
	await at.user.click(await sheet.findByRole("button", { name: "Dismiss" }));
	await waitFor(() => assert.equal(rowOf("Which cart?"), undefined));
	await waitFor(() => assert.equal(kept(), ""));
});

it("shows it to copy, too, when it was written before the sheet was closed and the session is marked", async () => {
	const { at, chat, open, close } = await cart();
	await at.user.type((await open()).field, "The red one");
	await close();
	await open();
	await mark(chat);
	assert.equal(
		(await at.screen.findByRole<HTMLTextAreaElement>("textbox", { name: "What you wrote" })).value,
		"The red one",
	);
});

/** A question of the marked session, open in the sheet and at rest: Pi's form comes back as a new one after each change. */
async function opened(
	choices?: string[],
	asks: (session: SessionId, what: string, choices?: string[]) => Promise<unknown> = ask,
	button: string | RegExp = /^Submit/,
) {
	const { at, marked } = await world();
	await asks(marked, "Dentist at nine?", choices);
	at.render(<Needs />);
	const needs = within(await at.screen.findByRole("region", { name: "Needs you" }));
	await at.loaded();
	await at.user.click(await needs.findByRole("button", { name: /entist/ }));
	const sheet = async () => within(await at.screen.findByRole("dialog", { name: "Needs you" }));
	await (await sheet()).findByRole("button", { name: button });
	await at.loaded();
	const answers = () => at.calls.log.filter(({ method }) => method === "answer").length;
	return { at, marked, sheet, answers };
}

for (const [what, end, says] of [
	["arrives", "release", /^Your answer was sent/],
	["fails", "refuse", /Look in the session before you answer again/],
] as const)
	it(`says what became of an answer that was on its way when the mark came: it ${what}`, async () => {
		const { at, marked, sheet, answers } = await opened();
		await at.user.type(await (await sheet()).findByRole("textbox"), "Rather at ten");
		const held = at.calls.hold(Request, "answer");
		try {
			await at.user.click(await (await sheet()).findByRole("button", { name: /^Submit/ }));
			await waitFor(() => assert.equal(answers(), 1));
			await mark(marked);
			await waitFor(() => tellsNothing());
			const now = await sheet();
			await now.findByText("Your answer is being sent.");
			assert.equal(now.getByRole<HTMLTextAreaElement>("textbox", { name: "What you wrote" }).value, "Rather at ten");
			assert.equal(now.queryByText(/nothing is sent/), null);
			if (end === "release") held.release();
			else held.refuse(new Error("The link was lost."));
			await now.findByText(says);
			assert.equal(now.queryByRole("link", { name: UNNAMED }) === null, String(says).includes("was sent"));
			assert.equal(answers(), 1);
		} finally {
			held.release();
		}
	});

for (const [form, name, end, says] of [
	["a question", "Decline", "release", "You declined this."],
	["a question", "Decline", "refuse", /^You declined this, but that may not have arrived/],
	["a coordinator's question", "Dismiss", "release", "You declined this."],
	["a held call", "Decline", "release", "You declined this."],
] as const)
	it(`says of a refusal on its way when the mark came that it is one: ${form}, ${end}`, async () => {
		const asks = { "a question": ask, "a coordinator's question": asksPerson, "a held call": askCall }[form];
		const { at, marked, sheet, answers } = await opened(undefined, asks, name);
		const isTyped = form !== "a held call";
		if (isTyped) await at.user.type(await (await sheet()).findByRole("textbox"), "Rather at ten");
		const held = at.calls.hold(Request, "decline");
		try {
			await at.user.click(await (await sheet()).findByRole("button", { name }));
			await held.made;
			await mark(marked);
			await waitFor(() => tellsNothing());
			const now = await sheet();
			const rests = () => {
				assert.equal(now.queryByText(/[Yy]our answer/), null);
				assert.equal(now.queryByText("What you wrote was not sent.") !== null, isTyped);
				const mine = now.queryByRole<HTMLTextAreaElement>("textbox", { name: "What you wrote" });
				assert.equal(mine?.value, isTyped ? "Rather at ten" : undefined);
			};
			await now.findByText("You declined this. That is being sent.", {}, { timeout: 5_000 });
			rests();
			if (end === "release") held.release();
			else held.refuse(new Error("The link was lost."));
			await now.findByText(says, {}, { timeout: 5_000 });
			rests();
			assert.equal(answers(), 0);
		} finally {
			held.release();
		}
	});

it("closes when the server had the answer before the mark, though its reply is still on its way", async () => {
	const { at, marked, sheet } = await opened();
	await at.user.type(await (await sheet()).findByRole("textbox"), "Rather at ten");
	const held = at.calls.holdAnswer(Request, "answer");
	try {
		await at.user.click(await (await sheet()).findByRole("button", { name: /^Submit/ }));
		await held.answered;
		await mark(marked);
		await waitFor(() => assert.equal(at.screen.queryByRole("dialog", { name: "Needs you" }), null));
	} finally {
		held.release();
	}
});

it("says that a picked choice was not sent when the session is marked meanwhile", async () => {
	const { at, marked, sheet, answers } = await opened(["Dr Tooth", "Nobody"]);
	await at.user.click(await (await sheet()).findByRole("radio", { name: "Nobody" }));
	await mark(marked);
	await waitFor(() => tellsNothing());
	const now = await sheet();
	await now.findByText(/^Your choice was not sent/);
	now.getByRole("link", { name: UNNAMED });
	assert.equal(answers(), 0);
});

it("says in the rail only that a marked session needs its reader", async () => {
	const { at, chat, marked } = await world();
	const model = {
		rootPath: [],
		state: { useSelected: () => false },
		source: { useLevel: () => ({ kind: "loading" }) },
	} as never;
	const Rail = ofBots(() => <BotsRail model={model} root={at.team} />);
	await ask(marked, "Dentist at nine?");
	await ask(chat, "Which dentist?");
	at.render(<Rail />);
	const line = (name: string) =>
		document.querySelector(`[data-rail-bot="${name}"] [data-rail-line]`)?.textContent ?? undefined;
	await waitFor(() => assert.deepEqual([line("Shop"), line("Otto")], ["Needs you: Dentist", "Needs you: Otto's"]));
	await mark(marked);
	await mark(chat);
	await waitFor(() => assert.deepEqual([line("Shop"), line("Otto")], ["Needs you", "Needs you"]));
	const link = document.querySelector('[data-rail-bot="Shop"] a[data-rail-chat]')!;
	assert.ok(link.getAttribute("href")!.includes(marked));
	tellsNothing();
});

it("says in the view beside the chat only that something of a marked session waits", async () => {
	const { at, chat, marked } = await world(WIDE, false);
	await mark(marked);
	await ask(marked, "Dentist at nine?");
	at.render(<SessionFrame session={chat} />);
	const button = await at.screen.findByRole("button", { name: /^Show Otto beside the chat/ });
	await at.loaded();
	await at.user.click(button);
	const side = await waitFor(() => {
		const found = document.querySelector<HTMLElement>("[data-bot-side]");
		assert.ok(found);
		return within(found);
	});
	const needs = within(await side.findByRole("region", { name: "Needs you" }));
	await waits(needs, 1);
	assert.equal(needs.queryByRole("button", { name: /Dentist|Answer/ }), null);
	assert.doesNotMatch(document.querySelector("[data-bot-side]")!.innerHTML, /entist at nine/);
});

it("answers no question of a marked session from a job's row, nor shows there what it said, once it is marked", async () => {
	const { at, shop, by, marked } = await world();
	const work = async (name: string) => newSession(shop.project, name);
	const [free, over, dead] = [await work("Free"), await work("Over"), await work("Dead")];
	await ask(marked, "Dentist at nine?");
	await ask(free, "Which cart?");
	await newJob(by, "Pay", { state: "waiting", session: marked });
	await newJob(by, "Ship", { state: "waiting", session: free });
	await newJob(by, "Call", { state: "stopped", why: "no-report", session: over, report: LAST });
	await newJob(by, "Ring", { state: "failed", why: "run-failed", session: dead, detail: "The dentist hung up." });
	at.render(<Needs />);
	const row = (title: string) => {
		const found = [...document.querySelectorAll<HTMLElement>("[data-bot-job]")].find((one) =>
			one.textContent!.startsWith(title),
		);
		assert.ok(found, title);
		return within(found);
	};
	await waitFor(() => row("Pay").getByRole("button", { name: "Answer" }));
	row("Call").getByText(LAST.summary);
	row("Ring").getByText(/The dentist hung up/);
	for (const session of [marked, over, dead]) await mark(session);
	await waitFor(() => assert.equal(row("Pay").queryByRole("button", { name: "Answer" }), null));
	await waitFor(() => tellsNothing());
	const open = row("Pay").getByRole("link", { name: "Open session" });
	assert.ok(open.getAttribute("href")!.includes(marked));
	const there = row("Call").getByRole("link", { name: /shown only in its session: read it there before you accept/ });
	assert.ok(there.getAttribute("href")!.includes(over));
	row("Call").getByRole("link", { name: "Open session" });
	row("Ring").getByText("Shown only in the job's session.");
	row("Ship").getByRole("button", { name: "Answer" });
});

it("takes the branch of a job off an open page once its session is marked", async () => {
	const { at, shop, by } = await world();
	const session = await newSession(shop.project, "Work");
	await newJob(by, "Pay", { state: "reported", session, report: { ...LAST, outcome: "done" } });
	await moveSession(session, await newWorktree(at.team, "Shop"));
	at.render(<Needs />);
	await at.screen.findByText("Changes on job-fix");
	await mark(session);
	await waitFor(() => assert.equal(at.screen.queryByText("Changes on job-fix"), null));
	at.screen.getByText("Pay");
});

it("approves no job that a marked session asks for from its bot's page", async () => {
	const { at, chat, shop, by } = await world();
	const id = await newJob(by, "Dentist at nine", { state: "asked" });
	const Page = ofBots(() => {
		const hold = useThing(BotKind, shop.project, shop.bot, BOT_READ);
		return hold.kind === "ready" ? (
			<BotPage held={hold.held as never} thing={shop.bot} workspace={shop.project as WorkspaceId} />
		) : null;
	});
	at.render(<Page />);
	const row = () => within(document.querySelector<HTMLElement>(`[data-bot-job="${id}"]`)!);
	await waitFor(() => row().getByRole("button", { name: "Answer" }));
	await mark(chat as SessionId);
	await waitFor(() => row().getByRole("link", { name: "Open the request" }));
	assert.equal(row().queryByRole("button", { name: "Answer" }), null);
	tellsNothing();
});
