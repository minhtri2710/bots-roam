// Updates of plugins that a person allows with their answer to ask_person: what the coordinator names, what the request shows, and
// what its session's worker asks the server.
import {
	arr,
	bool,
	editor,
	lit,
	method,
	nul,
	obj,
	opt,
	PluginSourceKey,
	Rollout,
	Server,
	SourceOutcome,
	type Static,
	str,
	union,
} from "@earendil-works/pi-roam/v1";
import { RequestIdSchema } from "../contract.ts";
import { Asked, PersonAsk, PersonRequest } from "../looks/contract.ts";
import { messages } from "../messages.ts";
import { botsPlugin } from "../plugin.ts";

export const UPDATES_MAX = 5;
/**
 * How long after the answer an update may still start. Between the two lie the merge and the checks it waits for, which take
 * up to an hour here. Nobody has to think of a yes from this morning, and the content can't change under it in any case.
 */
export const LEAVE_MS = 2 * 3_600_000;
/** Unanswered, the request ends by itself: an older Bots has no form for it, and its matter would stay open for good. */
const ASKED_MS = 7 * 24 * 3_600_000;

/** What an agent names. `yes`: the one of its choices that allows the updates. `commit`: whole, and pushed. */
export const UpdatesAsk = obj({
	yes: str({ min: 1, max: 200 }),
	plugins: arr(obj({ source: str({ min: 1, max: 500 }), commit: str({ pattern: "^[0-9a-f]{40}$" }) }), {
		min: 1,
		max: UPDATES_MAX,
	}),
});
export const PERSON_ASK = { ...PersonAsk, updates: opt(UpdatesAsk) };

/** As the server found it. `print`: of every file that commit `to` installs. */
export const Update = obj({
	source: PluginSourceKey,
	label: str(),
	plugins: arr(str()),
	/** Of its plugins, those that commit `from` doesn't have; `drops`: those that only it has. */
	adds: arr(str()),
	drops: arr(str()),
	from: str(),
	to: str(),
	print: str(),
});
export type Update = Static<typeof Update>;
export const Updates = obj({ yes: str(), updates: arr(Update) });
export type Updates = Static<typeof Updates>;

/** As `PersonRequest`, whose stored form stays as older versions know it. Here the answer `yes` alone allows `updates`. */
export const UpdateRequest = botsPlugin.request("ask-update", {
	version: 1,
	input: obj({ coordinator: str(), ...PersonAsk, yes: str(), updates: arr(Update) }),
	answer: PersonRequest.answer,
	answeredBy: { atLeast: editor },
	raisedBy: "agents",
	lasts: ASKED_MS,
	title: messages.message("requestAsk"),
	describe: ({ coordinator, what }) => `${coordinator}: ${what}`,
	waiting: "Waiting for a person's answer",
	notice: false,
});
/** Whether a request of that type is what a coordinator asked with ask_person. */
export const isPersonAsk = (type: string): boolean => type === PersonRequest.name || type === UpdateRequest.name;

/** How an update ended; `changed` as Pi's own tool answers it. */
export const Ran = union([
	obj({
		kind: lit("changed"),
		sources: arr(obj({ source: PluginSourceKey, label: str(), outcome: SourceOutcome })),
		rollout: Rollout,
		restartNeeded: bool(),
	}),
	obj({ kind: lit("failed"), why: str() }),
]);
export type Ran = Static<typeof Ran>;

const WHICH = { request: RequestIdSchema, source: PluginSourceKey };
/** One call of the update tool, as the session's worker names it. */
const CALL = { call: str({ max: 300 }) };
/** For a session's worker alone. Each method looks everything up anew and takes no agent's word for it. */
export const PluginUpdates = botsPlugin.remote("plugin-updates", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	admission: obj({}),
	methods: {
		/** Asks the coordinator's person, with the updates that their yes allows. */
		ask: method(obj({ ...PersonAsk, updates: UpdatesAsk }), Asked),
		/** The request whose yes lets this call update `source` now, kept for this call from here on. Null: a person is asked. */
		allows: method(obj({ source: str({ max: 500 }), ...CALL }), union([RequestIdSchema, nul()])),
		/** Updates `source` for the call it was kept for, once, to the content a person allowed and no other. */
		run: method(obj({ ...WHICH, ...CALL }), Ran),
		/** How `run` ended, for a worker that lost its answer as the update replaced this plugin. Null: not yet. */
		ended: method(obj({ ...WHICH, ...CALL }), union([Ran, nul()])),
	},
});
