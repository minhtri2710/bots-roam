// Every component Bots gives Pi goes through `ofBots`: one that doesn't would be Pi's to the guard for double clicks.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { it } from "node:test";

/** What web.tsx takes from a file with components and gives Pi as it is: it draws no button of its own. */
const BARE = [
	...[
		"AskDescription",
		"CallDescription",
		"JobDescription",
		"LeaveDescription",
		"ProfileDescription",
		"QuestionDescription",
		"QuietDescription",
	],
	...["SideName", "StrayClicks"],
	...["BotSide", "MoveDown", "MoveUp", "OpenDoor", "PROJECT_ROWS", "RAIL_ACTIONS", "REMEMBER_TOOLS", "SETTINGS_READ"],
];

it("marks every component of the plugin as a part of Bots", () => {
	const source = readFileSync(new URL("../web.tsx", import.meta.url), "utf8");
	const body = source.slice(source.indexOf("export default"));
	const names = [...source.matchAll(/import \{([^}]*)\} from "\.[^"]*\.tsx"/g)]
		.flatMap(([, list]) => list!.split(","))
		.map((name) => name.trim().split(" as ").at(-1)!)
		.filter((name) => /^[A-Z]/.test(name) && !BARE.includes(name));
	// A tool's card is no component itself; its parts are marked where it is made.
	const card = readFileSync(new URL("../view/remembered.tsx", import.meta.url), "utf8");
	assert.match(card, /result: ofBots\(/);
	assert.ok(names.length >= 15, `only ${names.length} found`);
	for (const name of names) {
		const uses = body.match(new RegExp(`\\b${name}\\b(?!:)`, "g"))!.length;
		const marked = body.match(new RegExp(`ofBots\\(${name}\\)`, "g"))?.length ?? 0;
		assert.equal(marked, uses, name);
	}
});
