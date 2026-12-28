// The one guard for double clicks, on a page of a real browser with a real server: what it drops, and what it leaves alone.
import assert from "node:assert/strict";
import { it } from "node:test";
import { type ComponentPage, componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import type { AppProps } from "@earendil-works/pi-roam/v1/web";
import { waitFor, within } from "@testing-library/dom";
import type { ComponentProps, ReactNode } from "react";
import { AskForm } from "../looks/ask.tsx";
import { BotsAppView } from "../view/app.tsx";
import { JobForm } from "../view/requests.tsx";
import { newCoordinator, newJob, newProject, newSession } from "./world.node.ts";

const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));
/** Longer than any double click. */
const APART = 700;
type How = { detail?: number; pointerType?: string; x?: number };
/** A press as the page hears it, wherever `on` is: what moved under the pointer. */
const press = (on: Element, { detail = 1, pointerType = "mouse", x = 200 }: How = {}) => {
	const at = { bubbles: true, cancelable: true, button: 0, clientX: x, clientY: 200, pointerType };
	on.dispatchEvent(new PointerEvent("pointerdown", { ...at, isPrimary: true }));
	on.dispatchEvent(new PointerEvent("click", { ...at, detail }));
};
/** The page with the guard on it: the door's button comes with the plugin's own parts. */
async function drawn(node: ReactNode, options: Parameters<typeof componentPage>[0] = {}): Promise<ComponentPage> {
	const at = await componentPage(options);
	at.render(node);
	await at.loaded();
	return at;
}

it("drops the second click only where a part of Bots is in it, and only within 0.6 s", async () => {
	const at = await drawn(
		<div data-place="" style={{ position: "fixed", insetBlockStart: 200, insetInlineStart: 200 }} />,
	);
	const place = document.querySelector("[data-place]")!;
	const pressed: string[] = [];
	const put = (name: string, then?: string) => {
		const [of, tag] = name.split(" ");
		const one = document.createElement(tag!);
		one.style.cssText = "display: block; inline-size: 100px; block-size: 40px";
		one.addEventListener("click", (event) => {
			event.preventDefault();
			pressed.push(name);
			if (then !== undefined) put(then);
		});
		if (tag === "a") one.setAttribute("href", "/");
		const around = document.createElement("div");
		if (of === "Bots") around.dataset.bots = "";
		around.append(one);
		place.replaceChildren(around);
		return one;
	};
	const click = async () => {
		await at.user.mouse.down();
		await at.user.mouse.up();
	};
	for (const [first, second, between, isDropped] of [
		["Pi a", "Pi button", 0, false],
		["Pi button", "Pi a", 200, false],
		["Pi a", "Bots button", 0, true],
		["Bots a", "Pi button", 0, true],
		["Bots button", "Bots a", 0, true],
		["Bots button", "Bots a", 450, true],
		["Bots button", "Bots a", APART, false],
		["Bots a", "Pi button", APART, false],
	] as const) {
		pressed.length = 0;
		await at.user.mouse.move(put(first, second));
		await click();
		await wait(between);
		await click();
		assert.deepEqual(pressed, isDropped ? [first] : [first, second], `${first}, ${second} after ${between} ms`);
		await wait(APART);
	}
	pressed.length = 0;
	await at.user.dblClick(put("Bots button"));
	assert.equal(pressed.length, 2, "twice on one button");
	await wait(APART);
	// The two side by side: what lies under the pointer is said by the press.
	const [one, other] = [put("Bots button"), put("Bots a")];
	other.parentElement!.append(one);
	const both = async (says: string, expected: number, ...presses: [Element, number, How?][]) => {
		await wait(APART);
		pressed.length = 0;
		for (const [on, before, how] of presses) {
			await wait(before);
			press(on, how);
		}
		assert.equal(pressed.length, expected, says);
	};
	await both("0.7 s later, though the system counts it", 2, [one, 0], [other, APART, { detail: 2 }]);
	await both("0.7 s after the first, a dropped one between", 2, [one, 0], [other, 400], [other, 300]);
	await both("the third, after two on one button", 2, [one, 0], [one, 400], [other, 300]);
	// A finger comes down less exactly.
	const finger = { pointerType: "touch" };
	await both("a finger 20 px off", 1, [one, 0, finger], [other, 0, { ...finger, x: 220 }]);
	await both("a finger elsewhere", 2, [one, 0, finger], [other, 0, { ...finger, x: 260 }]);
	await both("a mouse elsewhere", 2, [one, 0], [other, 0, { x: 220 }]);
});

it("leaves a word picked by a double click, and a drag, alone", async () => {
	const at = await drawn(
		<div style={{ position: "fixed", insetBlockStart: 200, insetInlineStart: 200 }}>
			<p data-word="Pi">wonderful</p>
			<p data-bots="" data-word="Bots">
				marvellous
			</p>
			<button data-drag="" type="button">
				Drag
			</button>
		</div>,
	);
	for (const of of ["Pi", "Bots"]) {
		const text = document.querySelector<HTMLElement>(`[data-word=${of}]`)!;
		text.style.cssText = "inline-size: fit-content; user-select: text";
		getSelection()!.removeAllRanges();
		await at.user.dblClick(text);
		assert.equal(String(getSelection()).trim(), text.textContent, of);
	}
	const drag = document.querySelector("[data-drag]")!;
	const heard: string[] = [];
	for (const type of ["pointerdown", "pointermove", "pointerup"])
		window.addEventListener(type, () => heard.at(-1) !== type && heard.push(type), {
			signal: AbortSignal.timeout(5000),
		});
	const box = drag.getBoundingClientRect();
	await at.user.mouse.move(drag);
	heard.length = 0;
	await at.user.mouse.down();
	await at.user.mouse.move({ x: box.left + 80, y: box.top + 60 });
	await at.user.mouse.up();
	assert.deepEqual(heard, ["pointerdown", "pointermove", "pointerup"]);
});

it("answers no form of Bots by the second click of one meant for Pi's page", async () => {
	const at = await componentPage();
	const sent: unknown[] = [];
	const form = {
		...{ compact: false, pending: false, refreshing: false, failed: false, canAnswer: true },
		answer: async (answer: unknown) => void sent.push(answer),
		decline: async () => void sent.push("declined"),
	};
	const asks = {
		coordinator: "Otto",
		matter: "x",
		what: "Red. Fix it?",
		why: "So.",
		choices: ["Yes, fix it", "Leave it"],
	};
	const ask = { ...form, input: asks } as unknown as ComponentProps<typeof AskForm>;
	const by = {
		...(await newProject(at.team, "Shop")),
		...{ asker: await newSession(at.team, "Otto's"), coordinatorName: "Otto" },
		coordinator: await newCoordinator(at.team, "Otto"),
	};
	const job = await newJob(by, "Speed", { state: "asked" });
	const input = { job, workspace: by.project, bot: by.bot, coordinator: "Otto", project: "Shop", title: "Speed" };
	const said = { goal: "Fast.", doneWhen: "It is." };
	const open = { ...form, input: { ...input, ...said } } as unknown as ComponentProps<typeof JobForm>;
	at.render(
		<>
			<button type="button">Of Pi</button>
			<AskForm {...ask} />
			<section aria-label="Job">
				<JobForm {...open} />
			</section>
		</>,
	);
	await at.loaded();
	const pis = at.screen.getByRole("button", { name: "Of Pi" });
	const ofJob = within(at.screen.getByRole("region", { name: "Job" }));
	const all = [
		...["Dismiss", "Yes, fix it", "Leave it"].map((name) => at.screen.getByRole("button", { name })),
		...["Approve", "Always allow in this project", "Decline"].map((name) => ofJob.getByRole("button", { name })),
	];
	for (const [n, button] of all.entries()) {
		press(pis);
		press(button, { detail: 2 });
		assert.equal(sent.length, n, `${button.textContent}, second`);
		await wait(APART);
		press(button);
		assert.equal(sent.length, n + 1, `${button.textContent}, by itself`);
		await wait(APART);
	}
});

for (const width of [1280, 390])
	it(`lets Accept, Stop, Pause and Open session press nothing else with their second click, at ${width}`, async () => {
		const at = await componentPage({ viewport: { width, height: 844, phone: width === 390 } });
		const shop = await newProject(at.team, "Shop");
		const asker = await newSession(at.team, "Otto's");
		const by = {
			...shop,
			asker,
			coordinatorName: "Otto",
			coordinator: await newCoordinator(at.team, "Otto", [asker]),
		};
		const report = { outcome: "done", summary: "Fast.", evidence: "12 passed" } as const;
		for (const title of ["Done A", "Done B"]) await newJob(by, title, { state: "reported", report });
		const session = await newSession(shop.project, "Run");
		for (const title of ["Run A", "Run B"]) await newJob(by, title, { state: "running", session });
		const row = (workspace: string, kind: string) => ({
			workspace,
			kind,
			name: "Shop",
			present: true,
			opensWith: null,
		});
		const path = [row(shop.project, "pi.coding.project")] as unknown as AppProps["path"];
		const nav = { value: "bot", inner: [], go: () => {}, replace: () => {} } as never;
		at.render(
			<BotsAppView focus={{ kind: "workspace", workspace: shop.project }} path={path} root={null} route={nav} />,
		);
		await at.loaded();
		// On a phone the list lies hidden behind the bot's page, with the same jobs.
		const rowOf = (title: string) =>
			at.screen
				.getAllByText(title)
				.find((one: HTMLElement) => one.checkVisibility())!
				.closest("li")!;
		const of = (title: string, name: string) => within(rowOf(title)).getByRole("button", { name });
		const did = () =>
			at.calls.log
				.filter(({ method }) => ["closeJob", "stopJob", "pause"].includes(method))
				.map(({ method }) => method);
		const pause = () => at.screen.getByRole("button", { name: "Pause" });
		await waitFor(() => of("Done A", "Accept"));
		const open = within(rowOf("Run A")).getByRole("link", { name: "Open session" });
		open.addEventListener("click", (event) => event.preventDefault());
		press(open);
		press(pause(), { detail: 2 });
		await at.loaded();
		assert.deepEqual(did(), [], "Open session, then Pause");
		await wait(APART);
		const other = of("Done B", "Accept");
		const stop = of("Run B", "Stop");
		press(of("Done A", "Accept"));
		press(other, { detail: 2 });
		await at.loaded();
		assert.deepEqual(did(), ["closeJob"], "Accept, then another's");
		await wait(APART);
		press(of("Run A", "Stop"));
		press(pause(), { detail: 2 });
		await at.loaded();
		assert.deepEqual(did(), ["closeJob", "stopJob"], "Stop, then Pause");
		await wait(APART);
		press(pause());
		press(stop, { detail: 2 });
		await at.loaded();
		assert.deepEqual(did(), ["closeJob", "stopJob", "pause"], "Pause, then Stop");
	});
