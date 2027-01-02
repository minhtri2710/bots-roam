// The gate's request, and what look_at may ask for. No import from ../contract.ts: that one imports this.
import {
	arr,
	bool,
	EpochMs,
	int,
	method,
	nul,
	obj,
	oneOf,
	opt,
	PersonId,
	participant,
	Server,
	SessionId,
	str,
	ThingId,
	union,
	WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { messages } from "../messages.ts";
import { botsPlugin } from "../plugin.ts";

/** The longest arguments a person is asked about: longer ones can't be shown whole, so such a call is refused. */
export const CALL_MAX = 20_000;
/** The reason of a call held only because a coordinator's session makes it. Under any other the card in the chat tells nothing. */
export const WHY_HELD = "A coordinator's session acts outside its own tools only with a person's yes to each call.";
/** So many messages may a coordinator send the session of one job within an hour in runs that no person started. */
export const MESSAGES_AN_HOUR = 10;
/** The reason of a message held because it is one more than that. */
export const WHY_MANY = `The coordinator sent this job's session ${MESSAGES_AN_HOUR} messages within an hour in runs that no person started. Your yes sends this one, and lets as many more go without asking.`;
/**
 * In place of the extension in `from`: a subagent calls Pi's `configure`, which then changes that subagent alone. No
 * extension's name, so an older Bots says nothing of such a call.
 */
export const SUBAGENTS_OWN = "pi.sessions.session (a subagent's own)";
/**
 * May this one call run? Decline is the request's own. There is no "always". `from`: the extension whose tool it is, where no
 * other plugin has a hand in it, or `SUBAGENTS_OWN`; version 1 didn't say.
 */
export const CallRequest = botsPlugin.request("call", {
	version: 2,
	input: obj({ tool: str({ max: 200 }), arguments: str({ max: CALL_MAX }), from: opt(str({ max: 200 })) }),
	answer: obj({}),
	migrate: { input: (old) => old as { tool: string; arguments: string }, answer: () => ({}) },
	answeredBy: { atLeast: participant },
	raisedBy: "agents",
	workerRaise: true,
	title: messages.message("requestCall"),
	describe: ({ tool }) => `A coordinator wants to use ${tool}`,
	waiting: "Waiting for a person to allow a call",
	// The held call learns the answer itself.
	notice: false,
});

/** For a session's worker alone: whether that session took a coordinator on, so that its calls are held. */
export const Gate = botsPlugin.remote("gate", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	admission: obj({}),
	methods: {
		holds: method(obj({}), bool()),
		/**
		 * Whether its coordinator does ordinary work without asking now: people turned that on, Guards is on for the session, and
		 * the coordinator isn't paused. `search`: a web search costs nothing there. In doubt, no.
		 */
		freeHand: method(obj({}), obj({ on: bool(), search: bool() })),
		/** Whether a thing holds settings of this plugin. Without them their place has others, so no agent takes them away by itself. */
		isSettings: method(obj({ thing: str({ max: 200 }) }), bool()),
		/**
		 * Whether the session may message `session` in a run that no person started, which counts it: `yes` where that is the
		 * session of a job it opened itself, at work or reported; `many`: it is, but there were too many;
		 * `wait`: a person was asked about another one then. `call`: the tool call.
		 */
		messages: method(obj({ session: SessionId, call: str({ max: 200 }) }), oneOf("yes", "no", "many", "wait")),
		/** Such a message was sent: ends what it started where the job was stopped or closed meanwhile. */
		messaged: method(obj({ session: SessionId, call: str({ max: 200 }) })),
		/** The title of a job of the session's coordinator, for the person who is asked about it; null: it has no such job. */
		jobTitle: method(obj({ job: str({ max: 200 }) }), union([str(), nul()])),
	},
});

/**
 * For a session's worker alone: who allowed a call that its session asked about, and who answered or dismissed a decision
 * card of Inbox that it asked; null while nobody did.
 */
export const Approver = botsPlugin.remote("approver", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	admission: obj({}),
	methods: {
		of: method(obj({ request: str() }), union([PersonId, nul()])),
		/** Whether a person allowed the call `request` of the session: it was this very one that asked, and what they saw. */
		allows: method(
			obj({
				...{ request: str(), conversation: str(), toolCall: str() },
				...{ tool: str(), arguments: str({ max: CALL_MAX }) },
			}),
			bool(),
		),
		/** Who answered what the session's coordinator asked with ask_person; null as below. */
		asked: method(obj({ request: str() }), union([PersonId, nul()])),
		/** A person allowed the call `request`, a message too many to `session`: it is counted anew. False: the job is over. */
		goesOn: method(obj({ request: str(), session: SessionId }), bool()),
		/** Null too for a card that ended otherwise, and for one ended by who may not write to the session. */
		ended: method(
			obj({ request: str() }),
			union([obj({ person: PersonId, how: oneOf("answered", "dismissed") }), nul()]),
		),
	},
});

/** For a session's worker alone: whether each folder's plugin, as the workers run it, is the one declared as `plugin`. */
export const Bringer = botsPlugin.remote("bringer", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	admission: obj({}),
	methods: { is: method(obj({ plugin: str(), folders: arr(str()) }), bool()) },
});

const Alike = obj({
	id: str(),
	name: str(),
	/** The names from Pi down to where it is. */
	path: arr(str()),
	touchedAt: EpochMs,
});
/** `more`: there are others besides. */
export const AlikeAnswer = obj({ target: opt(Alike), others: arr(Alike), more: bool() });
/** For people: what else has a name like the one of a call's target, as far as the reader may see it. */
export const Lookalikes = botsPlugin.remote("lookalikes", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	admission: obj({}),
	methods: {
		of: method(obj({ workspace: WorkspaceId, thing: opt(ThingId) }), AlikeAnswer),
	},
});

/** The fixed read-only commands of look_at. */
export const LOOK_AT = ["status", "log", "diff", "show", "pull-requests", "runs", "checks"] as const;
export const REF_MAX = 200;
export const REPO_MAX = 200;
export const LOOKED_MAX = 20_000;
/** `ref`: a branch, commit, pull request or run, as `what` takes it. */
export const LOOK_V1 = { project: WorkspaceId, what: oneOf(...LOOK_AT), ref: opt(str({ min: 1, max: REF_MAX })) };
/** `repo`: the path of a repository within the project's folder; left out, the one that folder is in. `from`: a `next`. */
export const LOOK = { ...LOOK_V1, repo: opt(str({ min: 1, max: REPO_MAX })), from: opt(int({ min: 0 })) };
const LOOKED_V1 = { ok: oneOf("yes", "no"), text: str() };
export const LookedAtV1 = obj(LOOKED_V1);
/**
 * `text` is a program's output, at most `LOOKED_MAX` characters of it: nobody's word. `ok`: whether the command went well.
 * `next`: there is more, from this character of the output on.
 */
export const LOOKED = { ...LOOKED_V1, next: opt(int()) };
export const LookedAt = obj(LOOKED);
