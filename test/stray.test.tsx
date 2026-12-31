// The one guard for double clicks, on a page of a real browser with a real server: what it drops, and what it leaves alone.
import assert from "node:assert/strict";
import { it } from "node:test";
import type { RequestId } from "@earendil-works/pi-roam/v1";
import { type ComponentPage, componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { type AppProps, RequestSheet, useRequest } from "@earendil-works/pi-roam/v1/web";
import { waitFor, within } from "@testing-library/dom";
import { type ComponentProps, type ReactNode, useState } from "react";
import { AskForm } from "../looks/ask.tsx";
import { StopButton } from "../stopall/stop.tsx";
import { BotsAppView } from "../view/app.tsx";
import { ofBots } from "../view/stray.tsx";
import { ask, newCoordinator, newJob, newProject, newSession } from "./world.node.ts";

const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));
/** Longer than any double click. */
const APART = 700;
const HERE = { position: "fixed", insetBlockStart: 200, insetInlineStart: 200 } as const;
const App = ofBots(BotsAppView);
const Stop = ofBots(StopButton);
const Asks = ofBots(AskForm);
const Part = ofBots(({ children }: { readonly children: ReactNode }) => children);

type How = { detail?: number; pointerType?: string; x?: number };
/** A press as the page hears it, wherever `on` is: what moved under the pointer. */
const press = (on: Element, { detail = 1, pointerType = "mouse", x = 200 }: How = {}) => {
	const at = { bubbles: true, cancelable: true, button: 0, clientX: x, clientY: 200, pointerType };
	on.dispatchEvent(new PointerEvent("pointerdown", { ...at, isPrimary: true }));
	on.dispatchEvent(new PointerEvent("click", { ...at, detail }));
};
const called = (at: ComponentPage, ...names: string[]) =>
	at.calls.log.filter(({ method }) => names.includes(method)).map(({ method }) => method);
async function realPress(at: ComponentPage) {
	await at.user.mouse.down();
	await at.user.mouse.up();
}

it("drops the second click only where a part of Bots is in it, and only within 0.6 s", async () => {
	const at = await componentPage();
	at.render(
		<>
			<div data-of="Pi" style={HERE} />
			<Part>
				<div data-of="Bots" style={HERE} />
			</Part>
		</>,
	);
	await at.loaded();
	const pressed: string[] = [];
	const put = (name: string, then?: string) => {
		const [of, tag] = name.split(" ");
		const one = document.createElement(tag!);
		one.style.cssText = "display: block; inline-size: 100px; block-size: 40px";
		if (tag === "a") one.setAttribute("href", "/");
		one.addEventListener("click", (event) => {
			event.preventDefault();
			pressed.push(name);
			if (then !== undefined) put(then);
		});
		for (const place of document.querySelectorAll<HTMLElement>("[data-of]"))
			place.replaceChildren(...(place.dataset.of === of ? [one] : []));
		return one;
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
		await realPress(at);
		await wait(between);
		await realPress(at);
		assert.deepEqual(pressed, isDropped ? [first] : [first, second], `${first}, ${second} after ${between} ms`);
		await wait(APART);
	}
	pressed.length = 0;
	await at.user.dblClick(put("Bots button"));
	assert.equal(pressed.length, 2, "twice on one button");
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
	const finger = { pointerType: "touch" };
	await both("a finger 20 px off", 1, [one, 0, finger], [other, 0, { ...finger, x: 220 }]);
	await both("a finger elsewhere", 2, [one, 0, finger], [other, 0, { ...finger, x: 260 }]);
	await both("a mouse elsewhere", 2, [one, 0], [other, 0, { x: 220 }]);
	await both("a press", 1, [one, 0]);
	const down = { bubbles: true, button: 0, clientX: 200, clientY: 200, isPrimary: true, pointerType: "mouse" };
	one.dispatchEvent(new PointerEvent("pointerdown", down));
	other.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, clientX: 200, clientY: 200 }));
	assert.equal(pressed.length, 2, "then a key, at once");
});

it("lets a dropped press do nothing on its way down or up either, and leaves Pi's own alone", async () => {
	const at = await componentPage();
	const heard: string[] = [];
	const Both = ({ first, second }: { readonly first: "Pi" | "Bots"; readonly second: "Pi" | "Bots" }) => {
		const [isMoved, move] = useState(false);
		const size = { inlineSize: 100, blockSize: 40 };
		const acts = {
			onPointerDown: () => heard.push("pointerdown"),
			onMouseDown: () => heard.push("mousedown"),
			onPointerUp: () => heard.push("pointerup"),
			onPointerCancel: () => heard.push("pointercancel"),
			onClick: () => heard.push("click"),
		};
		const one = isMoved ? (
			<button key="second" style={size} type="button" {...acts}>
				Second
			</button>
		) : (
			<button key="first" onClick={() => move(true)} style={size} type="button">
				First
			</button>
		);
		return <div style={HERE}>{(isMoved ? second : first) === "Bots" ? <Part>{one}</Part> : one}</div>;
	};
	const all = ["pointerdown", "mousedown", "pointerup", "click"];
	for (const [first, second, between, expected] of [
		["Pi", "Bots", 100, []],
		["Bots", "Pi", 100, []],
		["Bots", "Bots", 100, []],
		["Pi", "Pi", 100, all],
		["Pi", "Bots", APART, all],
		["Bots", "Pi", APART, all],
	] as const) {
		const says = `${first}, then ${second} after ${between} ms`;
		at.render(<Both first={first} key={says} second={second} />);
		await at.user.hover(await at.screen.findByRole("button", { name: "First" }));
		heard.length = 0;
		await realPress(at);
		await wait(between);
		await realPress(at);
		assert.deepEqual(heard, expected, says);
		await wait(APART);
		heard.length = 0;
		await realPress(at);
		assert.deepEqual(heard, all, `${says}: a press of its own`);
		await wait(APART);
	}
	// A finger that goes on to scroll.
	at.render(<Both first="Pi" key="finger" second="Bots" />);
	press(await at.screen.findByRole("button", { name: "First" }), { pointerType: "touch" });
	const second = await at.screen.findByRole("button", { name: "Second" });
	heard.length = 0;
	const finger = { bubbles: true, clientX: 200, clientY: 200, isPrimary: true, pointerType: "touch" };
	for (const type of ["pointerdown", "pointercancel"]) second.dispatchEvent(new PointerEvent(type, finger));
	assert.deepEqual(heard, []);
});

it("leaves a word picked by a double click, and what a label passes on, alone", async () => {
	const at = await componentPage();
	at.render(
		<div style={HERE}>
			<p data-word="Pi">wonderful</p>
			<Part>
				<p data-word="Bots">marvellous</p>
				<label>
					<input type="checkbox" /> Tick
				</label>
			</Part>
		</div>,
	);
	await at.loaded();
	for (const of of ["Pi", "Bots"]) {
		const text = document.querySelector<HTMLElement>(`[data-word=${of}]`)!;
		text.style.cssText = "inline-size: fit-content; user-select: text";
		getSelection()!.removeAllRanges();
		await at.user.dblClick(text);
		assert.equal(String(getSelection()).trim(), text.textContent, of);
	}
	await wait(APART);
	await at.user.click(at.screen.getByText("Tick"));
	assert.equal(at.screen.getByRole<HTMLInputElement>("checkbox").checked, true);
});

it("counts a confirmation that Bots opens as Bots, in both directions", async () => {
	const at = await componentPage({ as: "owner" });
	let ofPi = 0;
	at.render(
		<>
			<button onClick={() => ofPi++} type="button">
				Of Pi
			</button>
			<Stop />
		</>,
	);
	await at.loaded();
	const pis = at.screen.getByRole("button", { name: "Of Pi" });
	const confirm = async () => {
		await wait(APART);
		await at.user.click(await at.screen.findByRole("button", { name: "Stop all work" }));
		const sheet = within(await at.screen.findByRole("dialog", { name: "Stop all work?" }));
		await wait(APART);
		return sheet;
	};
	const first = await confirm();
	press(first.getByRole("button", { name: "Cancel" }));
	press(pis, { detail: 2 });
	assert.equal(ofPi, 0, "Cancel, then Pi's");
	await waitFor(() => assert.ok(at.screen.queryByRole("dialog") === null));
	const second = await confirm();
	const stop = second.getByRole("button", { name: "Stop all work" });
	press(pis);
	press(stop, { detail: 2 });
	await at.loaded();
	assert.deepEqual([ofPi, called(at, "stop")], [1, []], "Pi's, then Stop all work");
	await wait(APART);
	press(stop);
	await waitFor(() => assert.deepEqual(called(at, "stop"), ["stop"], "by itself"));
});

it("presses no button of Pi's behind a sheet that the first click closed", async () => {
	const at = await componentPage({ as: "owner" });
	let behind = 0;
	const whole = { position: "fixed", inset: 0, inlineSize: "100%", blockSize: "100%" } as const;
	at.render(
		<>
			<button onClick={() => behind++} style={whole} type="button">
				Decline of Pi
			</button>
			<div style={{ position: "fixed", insetBlockStart: 0, insetInlineStart: 0 }}>
				<Stop />
			</div>
		</>,
	);
	await at.loaded();
	for (const between of [100, 250, 450]) {
		await at.user.click(await at.screen.findByRole("button", { name: "Stop all work" }));
		const sheet = within(await at.screen.findByRole("dialog", { name: "Stop all work?" }));
		await wait(APART);
		await at.user.hover(sheet.getByRole("button", { name: "Cancel" }));
		await realPress(at);
		await wait(between);
		assert.ok(at.screen.queryByRole("dialog") === null, "closed by the first");
		await realPress(at);
		assert.equal(behind, 0, `${between} ms`);
		await wait(APART);
		await realPress(at);
		assert.equal(behind, 1, "a click of its own");
		behind = 0;
		await wait(APART);
	}
	assert.deepEqual(called(at, "stop"), []);
});

it("lets no click on Send back or its sheet press another job's button", async () => {
	const at = await componentPage();
	const shop = await newProject(at.team, "Shop");
	const asker = await newSession(at.team, "Otto's");
	const by = {
		...{ ...shop, asker, coordinatorName: "Otto" },
		coordinator: await newCoordinator(at.team, "Otto", [asker]),
	};
	const report = { outcome: "done", summary: "Fast.", evidence: "12 passed" } as const;
	const session = await newSession(shop.project, "Done");
	for (const title of ["Done A", "Done B"]) await newJob(by, title, { state: "reported", report, session });
	const row = { workspace: shop.project, kind: "pi.coding.project", name: "Shop", present: true, opensWith: null };
	const nav = { value: "bot", inner: [], go: () => {}, replace: () => {} } as never;
	const path = [row] as unknown as AppProps["path"];
	at.render(<App focus={{ kind: "workspace", workspace: shop.project }} path={path} root={null} route={nav} />);
	await at.loaded();
	const of = (title: string, name: string) =>
		within(
			at.screen
				.getAllByText(title)
				.find((one: HTMLElement) => one.checkVisibility())!
				.closest("li")!,
		).getByRole("button", { name });
	await waitFor(() => of("Done A", "Send back"));
	// Buttons that have just come take no press.
	await wait(APART);
	const accept = of("Done B", "Accept and archive session");
	press(of("Done A", "Send back"));
	press(accept, { detail: 2 });
	const sheet = within(await at.screen.findByRole("dialog"));
	assert.deepEqual(called(at, "closeJob"), [], "Send back, then Accept");
	await wait(APART);
	press(sheet.getByRole("button", { name: "Cancel" }));
	press(accept, { detail: 2 });
	await at.loaded();
	assert.deepEqual(called(at, "closeJob"), [], "Cancel, then Accept");
	await wait(APART);
	press(accept);
	await waitFor(() => assert.deepEqual(called(at, "closeJob"), ["closeJob"], "by itself"));
});

it("answers no question of a coordinator by the second click of one meant for Pi's page", async () => {
	const at = await componentPage();
	const sent: unknown[] = [];
	const form = {
		...{ compact: false, pending: false, refreshing: false, failed: false, canAnswer: true },
		answer: async (answer: unknown) => void sent.push(answer),
		decline: async () => void sent.push("dismissed"),
		input: {
			...{ coordinator: "Otto", matter: "x", what: "Red. Fix it?", why: "So." },
			choices: ["Yes, fix it", "Leave it"],
		},
	} as unknown as ComponentProps<typeof AskForm>;
	at.render(
		<>
			<button type="button">Of Pi</button>
			<Asks {...form} />
		</>,
	);
	await at.loaded();
	const pis = at.screen.getByRole("button", { name: "Of Pi" });
	const expected: unknown[] = [];
	for (const [name, answer] of [
		["Dismiss", "dismissed"],
		["Yes, fix it", { choice: "Yes, fix it" }],
		["Leave it", { choice: "Leave it" }],
	] as const) {
		const button = at.screen.getByRole("button", { name });
		press(pis);
		press(button, { detail: 2 });
		assert.deepEqual(sent, expected, `${name}, second`);
		await wait(APART);
		press(button);
		expected.push(answer);
		assert.deepEqual(sent, expected, `${name}, by itself`);
		await wait(APART);
	}
});

/** Pi's own form of a question, as it stands in the session that asks. */
const PiForm = ({ request }: { readonly request: RequestId }) => <RequestSheet state={useRequest(request)} />;

for (const width of [1280, 390])
	it(`lets no job's button or link press another, Pause or Pi's Decline, at ${width}`, async () => {
		const at = await componentPage({ viewport: { width, height: 844, phone: width === 390 } });
		const shop = await newProject(at.team, "Shop");
		const asker = await newSession(at.team, "Otto's");
		const coordinator = await newCoordinator(at.team, "Otto", [asker]);
		const by = { ...shop, asker, coordinatorName: "Otto", coordinator };
		const report = { outcome: "done", summary: "Fast.", evidence: "12 passed" } as const;
		for (const title of ["Done A", "Done B"]) await newJob(by, title, { state: "reported", report });
		const session = await newSession(shop.project, "Run");
		for (const title of ["Run A", "Run B"]) await newJob(by, title, { state: "running", session });
		const request = await ask(session, "Which cart?");
		const row = { workspace: shop.project, kind: "pi.coding.project", name: "Shop", present: true, opensWith: null };
		const path = [row] as unknown as AppProps["path"];
		const nav = { value: "bot", inner: [], go: () => {}, replace: () => {} } as never;
		at.render(
			<>
				<App focus={{ kind: "workspace", workspace: shop.project }} path={path} root={null} route={nav} />
				<section aria-label="Pi's">
					<PiForm request={request} />
				</section>
			</>,
		);
		await at.loaded();
		// A wide page has the jobs that need the reader in the list alone; on a phone that lies hidden behind the bot's page.
		const rowOf = (title: string) =>
			within(
				at.screen
					.getAllByText(title)
					.find((one: HTMLElement) => one.checkVisibility())!
					.closest("li")!,
			);
		const of = (title: string, name: string) => rowOf(title).getByRole("button", { name });
		const did = () => called(at, "closeJob", "stopJob", "pause", "decline");
		const pause = () => at.screen.getByRole("button", { name: "Pause" });
		await waitFor(() => of("Done A", "Accept"));
		const decline = await within(at.screen.getByRole("region", { name: "Pi's" })).findByRole("button", {
			name: "Decline",
		});
		const open = rowOf("Run A").getByRole("link", { name: "Open session" });
		open.addEventListener("click", (event: Event) => event.preventDefault());
		for (const second of [decline, pause()]) {
			press(open);
			await wait(450);
			press(second, { detail: 2 });
			await at.loaded();
			assert.deepEqual(did(), [], `Open session, then ${second.textContent}`);
			await wait(APART);
		}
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
		await wait(APART);
		press(decline);
		await waitFor(() => assert.equal(did().at(-1), "decline", "by itself"));
	});
