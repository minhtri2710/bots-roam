// The first line of a new chat with a coordinator: how the page asks for it, and the entry, which no model reads.
import { method, obj, Server, Session, SessionId, type Static, str } from "@earendil-works/pi-roam/v1";
import { CoordinatorId } from "../contract.ts";
import { botsPlugin } from "../plugin.ts";

/** Stored in conversations, which are never migrated: only optional fields may join. */
export const Greeting = obj({ name: str() });
export type Greeting = Static<typeof Greeting>;
export const GreetingEntry = botsPlugin.entry<Greeting>("greeting");

/** For people who may give the coordinator a session. A conversation that has anything in it stays as it is. */
export const Greeter = botsPlugin.remote("greeter", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	admission: obj({}),
	methods: { greet: method(obj({ coordinator: CoordinatorId, session: SessionId })) },
});

export const GreetWork = botsPlugin.remote("greet-work", {
	version: 1,
	params: { session: SessionId },
	hostAddress: ({ session }) => Session({ session }),
	admission: obj({}),
	methods: { greet: method(Greeting) },
});
