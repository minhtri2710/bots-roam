// A coordinator's calendar: what its owner sets on the page, and what its agent may read.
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
	Server,
	SessionId,
	type Static,
	str,
	union,
} from "@earendil-works/pi-roam/v1";
import { CoordinatorId } from "../contract.ts";
import { botsPlugin } from "../plugin.ts";

export const DAYS_MAX = 62;
export const EVENTS_MAX = 60;
/** How far ahead the page says whether events can't be placed. */
export const AHEAD_DAYS = 31;

/** Why the calendar couldn't be fetched. `lost`: its link can't be read from Pi's Secrets. */
const PROBLEMS = ["offline", "slow", "refused", "moved", "failed", "too-large", "not-calendar", "lost"] as const;
export type Problem = (typeof PROBLEMS)[number];
const WHYS = ["unknown-repeat", "unknown-time-zone", "unreadable", "too-much"] as const;

/** Nothing of an event is in it. `at`: when the calendar was last read; `missed`: events that couldn't be placed then. */
export const Status = obj({
	at: union([EpochMs, nul()]),
	problem: union([oneOf(...PROBLEMS), nul()]),
	missed: int({ min: 0 }),
	whys: arr(oneOf(...WHYS)),
});
export type Status = Static<typeof Status>;

/** For Pi's owners alone. The link goes in and never comes out. */
export const CalendarLink = botsPlugin.remote("calendar-link", {
	version: 1,
	params: { coordinator: CoordinatorId },
	hostAddress: () => Server(),
	admission: obj({}),
	state: {
		/** `person`: who connected it, whose sessions alone may read it. */
		link: union([obj({ person: PersonId, status: Status }), nul()]),
		/** Whether this Pi's Node has what reading a calendar needs. */
		works: bool(),
	},
	methods: {
		/** Also in place of the one there. */
		connect: method(obj({ link: str({ min: 1, max: 2_000 }) })),
		test: method(obj({})),
		remove: method(obj({})),
	},
});

const Day = str({ min: 10, max: 10 });
export const ReadArgs = { from: opt(Day), to: opt(Day), descriptions: opt(bool()) };
export const CalendarSeen = obj({
	today: str(),
	zone: str(),
	/** Whether all that is on then is in `events`. */
	complete: bool(),
	notes: arr(str()),
	events: arr(obj({ from: str(), to: str(), allDay: bool(), title: str(), place: str(), description: opt(str()) })),
	unplaced: arr(obj({ title: str(), at: str(), why: oneOf(...WHYS) })),
});
export type CalendarSeen = Static<typeof CalendarSeen>;

/** Whether a calendar's text may be in a session's conversation, see mark.ts; null: it isn't. */
export const Mark = union([oneOf("full", "light"), nul()]);
export type Mark = Static<typeof Mark>;

/** For a session's worker alone. `persons` are those whose messages are in the run of the call. */
export const CalendarReader = botsPlugin.remote("calendar-reader", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	admission: obj({}),
	methods: {
		read: method(obj({ ...ReadArgs, persons: arr(PersonId) }), CalendarSeen),
		/** The calling session's own mark. */
		mark: method(obj({}), Mark),
		/** The calling session is about to be given what `session` answered. */
		hears: method(obj({ session: SessionId })),
		/** The calling session is about to send `session` a message. */
		tells: method(obj({ session: SessionId })),
	},
});
