// What a coordinator waits for, on its page in a real browser with a real server.
import assert from "node:assert/strict";
import { it } from "node:test";
import {
	type ComponentPage,
	type ComponentPageOptions,
	componentPage,
} from "@earendil-works/pi-roam/v1/testing/component";
import { waitFor, within } from "@testing-library/dom";
import { mark } from "../../remind/test/page.node.ts";
import { newCoordinator, newProject, newSession, pauseCoordinator } from "../../test/world.node.ts";
import { BotsAppView } from "../../view/app.tsx";
import { meet, newWait } from "./page.node.ts";

async function world(options: ComponentPageOptions = {}) {
	const at = await componentPage(options);
	const asker = await newSession(at.team, "Otto's");
	const coordinator = await newCoordinator(at.team, "Otto", [asker]);
	const otto = { ...(await newProject(at.team, "Shop")), asker, coordinator, coordinatorName: "Otto" };
	const nav = { value: "bot", inner: [], go: () => {}, replace: () => {} } as never;
	const focus = { kind: "thing", workspace: at.team, thing: coordinator } as const;
	at.render(<BotsAppView focus={focus} path={[]} root={null} route={nav} />);
	return { ...at, otto };
}
const part = async (at: ComponentPage) => within(await at.screen.findByRole("region", { name: "Waits for" }));

it("shows what a coordinator waits for, with what ended and what can't be checked, and cancels one", async () => {
	const at = await world();
	await (await part(at)).findByText("Nothing.");
	const cart = await newWait(at.otto, "Fix the cart", { ref: "12" });
	await newWait(at.otto, "Fix the total", { ref: "13", broken: "gh is not signed in" });
	const waits = await part(at);
	await waits.findByText(/Pull request #12 to be merged or closed: “Fix the cart”/);
	await waits.findByText("The last check failed: gh is not signed in");
	await meet(cart);
	await waits.findByText("It happened. The coordinator is told at its next wake.");
	await pauseCoordinator(at.team, at.otto.coordinator);
	await waits.findByText(/Not checked while the coordinator is paused/);
	await at.loaded();
	await at.user.click(waits.getByRole("button", { name: 'Stop waiting for "Fix the cart"' }));
	await waitFor(() => assert.equal(waits.queryByText(/Fix the cart/), null));
	waits.getByText(/Fix the total/);
	assert.deepEqual(
		at.calls.log.filter(({ method }) => method === "cancelWait").map(({ args }) => args[0]),
		[{ wait: cart }],
	);
});

it("names nothing of what a session with a calendar's mark waits for, and still cancels it", async () => {
	const at = await world();
	await mark(at.otto.asker);
	const id = await newWait(at.otto, "Dentist at nine", { ref: "12" });
	const waits = await part(at);
	await waits.findByText("Pull request #12 to be merged or closed");
	assert.equal(waits.queryByText(/Dentist|“/), null);
	await at.loaded();
	const name = 'Stop waiting for "Pull request #12 to be merged or closed"';
	await at.user.click(waits.getByRole("button", { name }));
	await waits.findByText("Nothing.");
	assert.deepEqual(
		at.calls.log.filter(({ method }) => method === "cancelWait").map(({ args }) => args[0]),
		[{ wait: id }],
	);
});

it("offers a viewer no Cancel", async () => {
	const at = await world({ as: "viewer" });
	await newWait(at.otto, "Fix the cart", { ref: "12" });
	const waits = await part(at);
	await waits.findByText(/Fix the cart/);
	assert.equal(waits.queryByRole("button"), null);
});
