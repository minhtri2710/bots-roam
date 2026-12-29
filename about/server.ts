// The memory about a person on the server: for that person's page, and for a session only they can open.
import {
	type Ctx,
	callerKeyOf,
	contribute,
	type FacetHost,
	type PersonId,
	PI_WORKSPACE,
	type PiRoamPrincipal,
	type Self,
	type SessionId,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import {
	callerOfPrincipal,
	Gives,
	PersonsRemoved,
	RolePersons,
	ServerRuntime,
	Things,
} from "@earendil-works/pi-roam/v1/server";
import { markOf } from "../calendar/mark.ts";
import type { MemoryEdit } from "../contract.ts";
import { botsPlugin } from "../plugin.ts";
import { NO_MEMORY } from "../src/memory.ts";
import { OLDER_ABOUT } from "../src/older.ts";
import { peopleOnly } from "../src/people.ts";
import { openTo } from "../src/place.ts";
import { BotsStore } from "../src/store.ts";
import { refused } from "../src/stored.ts";
import { told } from "../src/until.ts";
import { AboutMe } from "./contract.ts";
import { AboutStore, serveAboutStore } from "./store.ts";

type Call = Ctx<PiRoamPrincipal>;

export function serveAbout(host: FacetHost<PiRoamPrincipal>): void {
	serveAboutStore(host);
	host.serve(
		AboutMe,
		(_params, principal, _admitted, self) => {
			const caller = callerOfPrincipal(principal);
			if (caller.kind !== "person") throw refused(new Error("people only"));
			const { person } = caller;
			const store = self.get(AboutStore, {});
			const rows = self.liveQuery(store.kept.of, { person }, { first: 1 });
			const kept = () => rows.value.rows[0] ?? NO_MEMORY;
			return {
				memory: self.derive([rows], ([now]) => told((now.rows[0] ?? NO_MEMORY).memory)),
				changeMemory: (edit, ctx) => store.change({ person, edit, by: caller }, ctx),
				memoryChanges: async () => kept().changes,
				undoMemory: ({ change }, ctx) => store.undo({ person, change }, ctx),
				forgetText: async (at, ctx) => {
					await store.forgetText({ person, at }, ctx);
					return null;
				},
			};
		},
		{ ...peopleOnly, accepts: OLDER_ABOUT },
	);
	contribute(host, botsPlugin.id("about"), (self) => {
		const store = self.get(AboutStore, {});
		self.contribute(PersonsRemoved, async (persons, context) => {
			await store.gone({ persons: [...persons] }, context);
		});
	});
}

/** The one person who can open `session`; null when there are more, or something from it up to Pi is Private. */
export async function onlyPerson(session: SessionId, root: Call): Promise<PersonId | null> {
	const workspace = session as unknown as WorkspaceId;
	const pi = await (await root.get(Things, {})).pi({}, root);
	if (!(await openTo(pi, workspace, root))) return null;
	const inside = await personsIn(session, root);
	return inside.length === 1 ? inside[0]! : null;
}

/** Everyone who can open `session`. */
export async function personsIn(session: SessionId, root: Call): Promise<PersonId[]> {
	const workspace = session as unknown as WorkspaceId;
	// Everyone with a role anywhere on this Pi, and its owners, whom no Private place keeps out.
	const { persons } = await root.get(RolePersons, { workspace: PI_WORKSPACE });
	const inside: PersonId[] = [];
	for (const person of persons.value) {
		const { answers } = await root.get(Gives, { workspace, callerKey: callerKeyOf({ kind: "person", person }) });
		if (Object.keys(answers.value).length > 0) inside.push(person);
	}
	return inside;
}

/**
 * Whether what is known about a person, or somebody's calendar, may be in what `session`'s agent says: it was told once, or
 * would be now. Such a session is nothing to learn from for a memory that others read.
 */
export async function isPersonal(session: SessionId, root: Call): Promise<boolean> {
	if (await (await root.get(AboutStore, {})).wasTold({ session }, root)) return true;
	if ((await markOf(session, root)) !== null) return true;
	const { items } = await (await root.get(BotsStore, {})).sessions.of.page({ session }, 1, root);
	return items.length > 0 && (await onlyPerson(session, root)) !== null;
}

/** A coordinator's, for its agents; `reader` answers the calling session, or refuses one that didn't take it on. */
export function aboutMembers(self: Self<PiRoamPrincipal>, { reader }: { reader: () => SessionId }) {
	const runtime = self.registry(ServerRuntime);
	const asServer = <A>(act: (session: SessionId, root: Call) => Promise<A>, ctx: Call): Promise<A> => {
		const session = reader();
		return runtime.value.host.root((root) => act(session, root), ctx);
	};
	return {
		aboutPerson: ({ persons }: { persons: PersonId[] }, ctx: Call) =>
			asServer(async (session, root) => {
				const person = await onlyPerson(session, root);
				if (person === null || persons.some((one) => one !== person)) return null;
				const store = await root.get(AboutStore, {});
				await store.tell({ session }, root);
				return told(((await store.kept.of.page({ person }, 1, root)).items[0] ?? NO_MEMORY).memory);
			}, ctx),
		rememberPerson: ({ person: by, edit }: { person: PersonId; edit: MemoryEdit }, ctx: Call) =>
			asServer(async (session, root) => {
				const person = await onlyPerson(session, root);
				if (person === null)
					throw refused(
						new Error("nothing is kept about a person in a session that others can open or that is Private"),
					);
				if (by !== person)
					throw refused(new Error("somebody else started this run: nothing is kept about a person in it"));
				const store = await root.get(AboutStore, {});
				await store.tell({ session }, root);
				return store.change({ person, edit, by: { kind: "agent", session } }, root);
			}, ctx),
	};
}
