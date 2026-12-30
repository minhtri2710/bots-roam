// Notices on a person's own devices, also with Pi's page closed.
import {
	arr,
	bool,
	EpochMs,
	lit,
	method,
	obj,
	PersonId,
	type RequestId,
	Server,
	type SessionId,
	type Static,
	str,
	union,
	WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { botsPlugin } from "../plugin.ts";

/** How many devices a person may have. */
export const DEVICES_MAX = 10;
const DeviceId = str({ min: 1, max: 64 });
const Endpoint = str({ min: 1, max: 2_000 });

/**
 * One of a person's devices. `mark` is its push address's hash, by which a browser finds itself: the address goes to no
 * page. `problem`: why its last notice failed, a status or a code; empty when it didn't.
 */
export const Device = obj({ device: DeviceId, name: str(), mark: str(), addedAt: EpochMs, problem: str() });
export type Device = Static<typeof Device>;

/** A browser's push subscription as the page hands it over. */
export const NewDevice = obj({
	endpoint: Endpoint,
	p256dh: str({ min: 1, max: 200 }),
	auth: str({ min: 1, max: 100 }),
	name: str({ max: 80 }),
});
export type NewDevice = Static<typeof NewDevice>;

/** What came of a push. `gone`: the browser has no such subscription any more, and the device is removed. */
export const PushResult = union([
	obj({ kind: lit("sent") }),
	obj({ kind: lit("gone") }),
	obj({ kind: lit("failed"), why: str() }),
]);
export type PushResult = Static<typeof PushResult>;

/** What a notice is about, by name. A person is told of each once. */
export const requestKey = (request: RequestId) => `request:${request}`;
/** By the time of its last step: failed again, or reported again, it is news again. */
export const jobKey = ({ id, changedAt }: { readonly id: string; readonly changedAt: number }) =>
	`job:${id}:${changedAt}`;
/** Beside the key of an ordinary session's request that a notice went out for: those are counted apart. */
export const OTHERS = "others:";
export const answerKey = (session: SessionId, answeredAt: number) => `answer:${session}:${answeredAt}`;

/** The signed-in person's own: whose they are comes from the sign-in alone. */
export const MyNotices = botsPlugin.remote("notices", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	admission: obj({ person: PersonId }),
	/** `details`: whether a notice says what waits, not only that something does. `every`: whether any session's question brings one. */
	state: { devices: arr(Device), details: bool(), every: bool() },
	methods: {
		/** The server's public key, which a browser subscribes with. */
		key: method(obj({}), str()),
		add: method(NewDevice),
		/** Told by a page at its start: the browser with this push address is signed in as this person. */
		here: method(obj({ endpoint: Endpoint })),
		remove: method(obj({ device: DeviceId })),
		test: method(obj({ device: DeviceId }), PushResult),
		showDetails: method(obj({ details: bool() })),
		tellEvery: method(obj({ every: bool() })),
		/** What the person has just seen on a page. */
		saw: method(obj({ keys: arr(str({ min: 1, max: 200 }), { max: 200 }) })),
	},
});

/** Held by a page while its person is at it with `workspace`, or the Inbox there, on screen. Holding it is all it says. */
export const OnScreen = botsPlugin.remote(
	"on-screen",
	{
		version: 1,
		params: { workspace: WorkspaceId, inbox: bool() },
		hostAddress: () => Server(),
		admission: obj({}),
		state: {},
	},
	{ linger: false },
);
