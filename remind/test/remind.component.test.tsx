// The reminder on a page of a real browser with a real server: picked in the door, shown on any page, gone once it is closed.
import assert from "node:assert/strict";
import { it } from "node:test";
import { componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { componentOf } from "@earendil-works/pi-roam/v1/web";
import { TitleBarItem } from "@earendil-works/pi-roam/v1/web/chrome";
import { waitFor, within } from "@testing-library/dom";
import type { ReactNode } from "react";
import { ask, newProject, newSession, setSettings } from "../../test/world.node.ts";
import { RemindMe } from "../contract.ts";
import { check } from "./page.node.ts";

const HOUR = 3_600_000;

it("is picked in the door, shows on the page and is gone for good once it is closed", async () => {
	const at = await componentPage({
		as: "owner",
		builtIns: ["things", "transcript", "mentions", "preferences", "sessions", "providers", "coding"],
		components: [componentOf(TitleBarItem, ({ children }: { children: ReactNode }) => children)],
	});
	await setSettings({ looks: { quietFrom: 0, quietTo: 0 } });
	const shop = await newProject(at.team, "Shop");
	await ask(await newSession(shop.project, "Fix the cart"), "Which cart?");
	at.render(null);
	await at.user.click(await at.screen.findByRole("button", { name: "Coordinator: 1 waiting for you" }));
	const part = within(await at.screen.findByRole("region", { name: "Reminder" }));
	await at.loaded();
	await at.user.click(part.getByRole("button", { name: "Reminder" }));
	await part.findByText("Off");
	await at.user.click(await part.findByRole("combobox"));
	await at.user.click(await at.screen.findByRole("option", { name: "4 hours" }));
	await part.findAllByText("4 hours");
	await at.user.keyboard("{Escape}");
	await waitFor(() => assert.equal(at.screen.queryByRole("dialog"), null));
	await check(3 * HOUR);
	assert.equal(at.screen.queryByText("A request has waited for you"), null);
	await check(5 * HOUR);
	await at.screen.findByText("A request has waited for you");
	const link = await at.screen.findByRole("link", { name: /Which cart\?/ });
	assert.match(link.getAttribute("href")!, /pi\.coding/);
	await at.loaded();
	await at.user.click(at.screen.getByRole("button", { name: "Close the reminder" }));
	await waitFor(() => assert.equal(at.screen.queryByText("A request has waited for you"), null));
	await check(50 * HOUR);
	assert.equal(at.screen.queryByText("A request has waited for you"), null);
	const called = at.calls.log.filter(({ contract }) => contract === RemindMe.name).map(({ method }) => method);
	assert.deepEqual(called, ["set", "close"]);
});
