// The calendar's part of a coordinator's page, in a real browser with a real server.
import assert from "node:assert/strict";
import { afterEach, it } from "node:test";
import type { PersonId } from "@earendil-works/pi-roam/v1";
import { type ComponentPageOptions, componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { waitFor, within } from "@testing-library/dom";
import { newCoordinator } from "../../test/world.node.ts";
import { ofBots } from "../../view/stray.tsx";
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

it("lets no second click of a double click on its buttons press another, its own or Pi's", async () => {
	await calendarHas("one");
	const { screen, user, render, coordinator, sheet, calls, loaded } = await shown();
	const Calendar = ofBots(CalendarPart);
	let ofPi = 0;
	render(
		<>
			<button onClick={() => ofPi++} type="button">
				Of Pi
			</button>
			<Calendar coordinator={coordinator} />
		</>,
	);
	await loaded();
	/** Longer than any double click. */
	const apart = () => new Promise((done) => setTimeout(done, 700));
	const button = (name: string) => screen.findByRole("button", { name });
	const press = (on: Element, detail = 1) => {
		const at = { bubbles: true, cancelable: true, button: 0, clientX: 200, clientY: 200, pointerType: "mouse" };
		on.dispatchEvent(new PointerEvent("pointerdown", { ...at, isPrimary: true }));
		on.dispatchEvent(new PointerEvent("click", { ...at, detail }));
	};
	const did = () =>
		calls.log.map(({ method }) => method).filter((method) => ["connect", "test", "remove"].includes(method));
	const pis = await button("Of Pi");
	const closed = () => waitFor(() => assert.ok(screen.queryByRole("dialog") === null));
	const twice = async (first: Element, second: Element, expected: string[], says: string) => {
		await apart();
		press(first);
		press(second, 2);
		await loaded();
		assert.deepEqual([did(), ofPi], [expected, 0], says);
	};

	await twice(await button("Connect"), pis, [], "Connect, then Pi's");
	const form = await sheet();
	await user.type(form.getByLabelText("Secret address in iCal format"), LINK);
	await twice(form.getByRole("button", { name: "Connect" }), pis, ["connect"], "Connect in the sheet, then Pi's");
	await closed();
	const [test, replace, remove] = [await button("Test"), await button("Replace link"), await button("Remove")];
	await twice(replace, test, ["connect"], "Replace link, then Test");
	await twice((await sheet()).getByRole("button", { name: "Cancel" }), test, ["connect"], "Cancel, then Test");
	await closed();
	await twice(test, remove, ["connect", "test"], "Test, then Remove");
	assert.ok(screen.queryByRole("dialog") === null, "Test, then Remove opens nothing");
	await twice(remove, test, ["connect", "test"], "Remove, then Test");
	const sure = (await sheet()).getByRole("button", { name: "Remove" });
	await twice(sure, pis, ["connect", "test", "remove"], "Remove in the sheet, then Pi's");
	await screen.findByText("No calendar is connected.");
	await apart();
	press(pis);
	assert.equal(ofPi, 1, "by itself");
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
