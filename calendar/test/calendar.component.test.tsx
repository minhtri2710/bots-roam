// The calendar's part of a coordinator's page, in a real browser with a real server.
import assert from "node:assert/strict";
import { afterEach, it } from "node:test";
import type { PersonId } from "@earendil-works/pi-roam/v1";
import { type ComponentPageOptions, componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { waitFor, within } from "@testing-library/dom";
import { newCoordinator } from "../../test/world.node.ts";
import { CalendarPart } from "../calendar.tsx";
import { calendarHas, calendarOver, connected } from "./calendar.node.ts";
import { KEY, LINK } from "./link.ts";

afterEach(() => calendarOver());

async function shown(options: ComponentPageOptions = {}) {
	const page = await componentPage({ as: "owner", ...options });
	const coordinator = await newCoordinator(page.team, "Goat");
	page.render(<CalendarPart coordinator={coordinator} />);
	const press = async (name: string) => page.user.click(await page.screen.findByRole("button", { name }));
	const sheet = async () => within(await page.screen.findByRole("dialog"));
	return { ...page, coordinator, press, sheet };
}

it("connects a calendar, says how it is, and never shows the link again", async () => {
	await calendarHas("one");
	const { screen, user, press, sheet, calls, loaded } = await shown();
	await screen.findByText("No calendar is connected.");
	await screen.findByText(/goes to its model provider/);
	await screen.findByText(/once you allow the job, everyone who can open the project sees it\./);
	await press("Connect");
	const form = await sheet();
	const field = form.getByLabelText("Secret address in iCal format");
	assert.equal(field.getAttribute("type"), "password");
	await form.findByText(/Reset at Google/);
	await user.type(field, "https://example.org/basic.ics");
	await user.click(form.getByRole("button", { name: "Connect" }));
	await form.findByText(/isn't the secret iCal address/);
	await user.clear(field);
	await user.type(field, LINK);
	await user.click(form.getByRole("button", { name: "Connect" }));
	await screen.findByText(/^Connected\. Last read /);
	await waitFor(() => assert.ok(screen.queryByRole("dialog") === null));
	await loaded();
	assert.ok(!document.documentElement.outerHTML.includes(KEY));

	await calendarHas("odd");
	await press("Test");
	await screen.findByText(/can't be placed: 1\. .*not to call these days free\. A repeat rule isn't known here\./);
	await calendarHas("refusal");
	await press("Test");
	await screen.findByText(/^Google refused the link/);
	await screen.findByText(/^Until it works again, what was read .* is used/);

	await press("Replace link");
	const again = await sheet();
	assert.equal((again.getByLabelText("Secret address in iCal format") as HTMLInputElement).value, "");
	await user.click(again.getByRole("button", { name: "Cancel" }));
	await press("Remove");
	const sure = await sheet();
	await sure.findByText(/works until you reset it at Google/);
	await user.click(sure.getByRole("button", { name: "Remove" }));
	await screen.findByText("No calendar is connected.");
	assert.equal(calls.log.filter(({ method }) => method === "remove").length, 1);
});

it("is there for owners alone", async () => {
	const { screen, loaded } = await shown({ as: "admin" });
	await loaded();
	assert.ok(screen.queryByText(/calendar/i) === null);
});

it("says so when another owner connected it", async () => {
	const { screen, coordinator } = await shown();
	await connected(coordinator, "someone" as PersonId, { at: null, problem: "offline", missed: 0, whys: [] });
	await screen.findByText(/^Another owner connected it/);
	await screen.findByText("Google can't be reached from this Pi.");
});

it("speaks Vietnamese", async () => {
	const { screen, press, sheet, errors } = await shown({
		language: "vi",
		expectErrors: "the rest of Bots and Pi's own words have no Vietnamese",
	});
	await screen.findByText("Chưa kết nối lịch nào.");
	await screen.findByText(/khi bạn đồng ý mở việc đó, ai mở được dự án đều thấy\./);
	await press("Kết nối");
	(await sheet()).getByLabelText("Địa chỉ bí mật ở định dạng iCal");
	for (const error of errors) {
		const said = error instanceof Error ? error.message : JSON.stringify(error);
		assert.match(said, /"kind":"fallback"/);
		assert.ok(!said.includes("calendar"), said);
	}
});
