// What Bots reads of two other plugins, copied word for word from their own contract.ts: Guards at ba4ee3b (version 0.1.0) and Web
// search at 2bc5602 (version 0.3.0). Pi binds a contract only where both sides have the very same one, so once either of them
// changes it, is off or isn't there, nothing answers, and a person is asked about the call. Imports nothing of Bots.
import {
	admin,
	arr,
	bool,
	editor,
	method,
	nul,
	obj,
	oneOf,
	opt,
	plugin,
	Server,
	SessionId,
	str,
	union,
	WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { toolSwitches } from "@earendil-works/pi-roam/v1/harness";
import { ModelId, ProviderId } from "@earendil-works/pi-roam/v1/providers";

const guards = plugin("beowulf.guards");
/** The extension in a session's worker that holds dangerous commands. */
export const GUARDS_GATE = guards.id("gate");
const Lines = arr(str({ min: 1, max: 200 }), { max: 100 });
/** The settings of Guards that hold for a session, as its own gate asks for them. */
export const GuardsHere = guards.remote("here", {
	version: 1,
	params: { session: SessionId },
	hostAddress: () => Server(),
	admission: obj({}),
	state: {},
	methods: {
		now: method(
			obj({}),
			obj({
				on: bool(),
				deny: Lines,
				ask: Lines,
				classifier: union([obj({ provider: ProviderId, model: ModelId }), nul()]),
				chat: bool(),
			}),
		),
		isOurs: method(obj({ workspace: opt(WorkspaceId), thing: str({ max: 200 }) }), bool()),
	},
});

const TOOLS = ["search", "read", "code", "docs", "repo"] as const;
const Paid = oneOf("exa", "parallel", "brave", "scrape", "crawl");
const search = plugin("beowulf.search");
const switches = toolSwitches(TOOLS, "Web search");
/** The settings of Web search: `paid` names what may cost money there. */
export const SearchKind = search.thing("tools", {
	...switches,
	version: 2,
	placeAtLeast: { people: editor, agents: admin },
	state: { ...switches.state, paid: arr(Paid) },
	methods: { ...switches.methods, turn: method(obj({ service: Paid, on: bool() })) },
	ticks: {
		...switches.ticks,
		read: { ...switches.ticks.read, gives: ["disabled", "paid"] },
		pay: {
			label: search.messages({ en: { tickPay: "Turn paid services on and off" } }).message("tickPay"),
			for: "people",
			gives: ["read", "turn"],
			atLeast: editor,
		},
	},
});
