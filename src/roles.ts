// The roles that count now. A role stays stored while its session is archived or elsewhere; it counts while the session is
// in the bot's project. Where the sessions are is followed, so a role goes and comes back without anyone writing it.
import {
	ArchivedPlace,
	type Caller,
	type Context,
	callerKeyOf,
	type FollowAttach,
	type Host,
	type NativeWatchable,
	type PiRoamPrincipal,
	type RefState,
	type SessionId,
	sleep,
	ThingPlace,
	until,
	type Watchable,
	Workspace,
	type WorkspaceId,
	withCancel,
} from "@earendil-works/pi-roam/v1";
import { Gives } from "@earendil-works/pi-roam/v1/server";
import { mayStandOutside } from "../calendar/mark.ts";
import type { BotId, CoordinatorId, Dreams, Proposal, SpecialRole } from "../contract.ts";
import { standingOf } from "./place.ts";
import { UNNAMED } from "./stored.ts";

export type Server = Pick<Host<PiRoamPrincipal>, "hold">;
type Held<T> = {
	ref: { readonly state: NativeWatchable<RefState>; release(): void };
	member: () => Watchable<T>;
	read: boolean;
};

/** What is held as the server, by key. Every change of it rings; what a round didn't ask for is let go after it. */
export class Holds {
	readonly #held = new Map<string, Held<unknown>>();
	readonly #asked = new Set<string>();
	readonly #ring: () => void;
	readonly #context: Context;

	constructor(ring: () => void, context: Context) {
		this.#ring = ring;
		this.#context = context;
	}

	/** Its value now; undefined while there is none: what it is about is archived or gone. */
	async read<T>(key: string, hold: () => Omit<Held<T>, "read">): Promise<T | undefined> {
		this.#asked.add(key);
		let held = this.#held.get(key) as Held<T> | undefined;
		if (held === undefined || held.ref.state.value.kind === "ended") {
			held?.ref.release();
			held = { ...hold(), read: false };
			this.#held.set(key, held as Held<unknown>);
			await this.#rings(held.ref.state);
		}
		const state = await until(held.ref.state, ({ kind }) => kind !== "loading", this.#context);
		if (state.kind !== "live") return undefined;
		if (!held.read) {
			held.read = true;
			await this.#rings(held.member());
		}
		return held.member().value;
	}

	async #rings(source: NativeWatchable<unknown>): Promise<void> {
		(await source.watch(this.#context)).start(async () => this.#ring());
	}

	sweep(): void {
		for (const [key, { ref }] of this.#held) {
			if (this.#asked.has(key)) continue;
			this.#held.delete(key);
			ref.release();
		}
		this.#asked.clear();
	}

	release(): void {
		this.#asked.clear();
		this.sweep();
	}
}

/**
 * What `compute` makes of `stored` and of what it reads through the holds, again at each change of either, and every
 * `everyMs` when it reads more than that. `also`: what else has it computed again.
 */
export const attachHeld =
	<S, V>(
		host: () => Server,
		stored: Watchable<S>,
		compute: (stored: S, holds: Holds, host: Server, live: Context) => Promise<V>,
		everyMs?: number,
		also?: Watchable<unknown>,
	): FollowAttach<V> =>
	async (observer, context) => {
		const { context: live, cancel } = withCancel(context);
		let bell = Promise.withResolvers<void>();
		const holds = new Holds(() => bell.resolve(), live);
		const detach = () => {
			cancel();
			bell.resolve();
			holds.release();
		};
		const now = async () => {
			const value = await compute(stored.value, holds, host(), live);
			holds.sweep();
			return value;
		};
		const follow = async (first: V) => {
			let told = JSON.stringify(first);
			for (;;) {
				await (everyMs === undefined ? bell.promise : Promise.race([bell.promise, sleep(everyMs, live)]));
				if (live.abortSignal?.aborted) return;
				bell = Promise.withResolvers();
				const value = await now();
				if (JSON.stringify(value) === told) continue;
				told = JSON.stringify(value);
				observer.advance({ kind: "value", value, ops: [["r", value as never]], retired: false }, live);
			}
		};
		try {
			(await stored.watch(live)).start(async () => bell.resolve());
			(await also?.watch(live))?.start(async () => bell.resolve());
			const value = await now();
			void follow(value).catch((error: unknown) => {
				if (live.abortSignal?.aborted) return;
				detach();
				observer.end({ kind: "failed", error });
			});
			return { value, detach };
		} catch (error) {
			detach();
			throw error;
		}
	};

/** What `workspace` gives `caller`: by id, each thing with its ticks; undefined when it is archived or gone. */
export const givenAt = (holds: Holds, host: Server, workspace: WorkspaceId, caller: Caller, live: Context) => {
	const callerKey = callerKeyOf(caller);
	return holds.read(`gives:${workspace}`, () => {
		const ref = host.hold(Gives, { workspace, callerKey }, live);
		return { ref, member: () => ref.answers };
	});
};

/** Whether a person could open `workspace`, which is archived: nothing there gives anybody anything. */
export async function opensArchived(
	host: Pick<Host<PiRoamPrincipal>, "root">,
	workspace: WorkspaceId,
	caller: Caller,
	live: Context,
): Promise<boolean> {
	if (caller.kind !== "person") return false;
	const principal = { kind: "person", person: caller.person, name: "" } as const;
	try {
		await host.root((ctx) => ctx.get(ArchivedPlace, { workspace }), live, { principal });
		return true;
	} catch {
		live.abortSignal?.throwIfAborted();
		return false;
	}
}

type Reader = { thing: BotId | CoordinatorId; caller: Caller };
type Reads = Pick<Host<PiRoamPrincipal>, "hold" | "root">;

/** Where `thing` lives; undefined once it is gone. */
const homeOf = (holds: Holds, host: Server, thing: Reader["thing"], live: Context) =>
	holds.read("home", () => {
		const ref = host.hold(ThingPlace, { thing }, live);
		return { ref, member: () => ref.workspace };
	});
const infoIn = (holds: Holds, host: Server, live: Context) => (workspace: WorkspaceId) =>
	holds.read(workspace, () => {
		const ref = host.hold(Workspace, { workspace }, live);
		return { ref, member: () => ref.info };
	});

/**
 * Whether `caller` may know of a session: a person of those they can open, also archived; an agent of its own, and of those
 * nothing Private hides from the thing's place, for its answers reach everyone in its own session; the server of all.
 */
const knownTo = (host: Reads, holds: Holds, { thing, caller }: Reader, live: Context) => {
	const look = async (session: SessionId): Promise<boolean> => {
		if (caller.kind === "server") return true;
		if (caller.kind === "agent") {
			if (caller.session === session) return true;
			const home = await homeOf(holds, host, thing, live);
			return home !== undefined && (await standingOf(home, session, infoIn(holds, host, live))).open;
		}
		const answers = await givenAt(holds, host, session, caller, live);
		return (answers !== undefined && Object.hasOwn(answers, session)) || opensArchived(host, session, caller, live);
	};
	const looked = new Map<SessionId, Promise<boolean>>();
	return (session: SessionId): Promise<boolean> => {
		const known = looked.get(session) ?? look(session);
		looked.set(session, known);
		return known;
	};
};

/** Of the sessions that took a coordinator on, those that `caller` may know of. */
export const attachTaken = (
	host: () => Reads,
	{ stored, ...reader }: Reader & { stored: Watchable<{ rows: { session: SessionId }[] }> },
): FollowAttach<SessionId[]> =>
	attachHeld(host, stored, async ({ rows }, holds, _server, live) => {
		const isKnown = knownTo(host(), holds, reader, live);
		const sessions: SessionId[] = [];
		for (const { session } of rows) if (await isKnown(session)) sessions.push(session);
		return sessions;
	});

/** The runs with `UNNAMED` for each session that `caller` may not know of: how many were read stays true. */
export const attachDreams = (
	host: () => Reads,
	{ stored, ...reader }: Reader & { stored: Watchable<Dreams> },
): FollowAttach<Dreams> =>
	attachHeld(host, stored, async ({ open, runs }, holds, _server, live) => {
		const isKnown = knownTo(host(), holds, reader, live);
		const shown = async <T extends { sessions: SessionId[] }>(run: T): Promise<T> => {
			const sessions: SessionId[] = [];
			for (const session of run.sessions) sessions.push((await isKnown(session)) ? session : UNNAMED);
			return { ...run, sessions };
		};
		const all: Dreams["runs"] = [];
		for (const run of runs) all.push(await shown(run));
		return { open: open && (await shown(open)), runs: all };
	});

/**
 * The proposal, with `UNNAMED` where `caller` may not know of its session. What one with a calendar's mark proposes stands
 * on the request alone.
 */
export const attachProposal = (
	host: () => Reads,
	{ stored, marks, ...reader }: Reader & { stored: Watchable<Proposal | null>; marks: Watchable<unknown> },
): FollowAttach<Proposal | null> =>
	attachHeld<Proposal | null, Proposal | null>(
		host,
		stored,
		async (proposal, holds, _server, live) => {
			if (proposal === null) return null;
			const { session } = proposal;
			const isKnown = await knownTo(host(), holds, reader, live)(session);
			const isShown = await host().root((root) => mayStandOutside(session, root), live);
			return {
				...proposal,
				...(isKnown ? {} : { session: UNNAMED }),
				...(isShown ? {} : { why: "", next: { role: "", soul: "" } }),
			};
		},
		undefined,
		marks,
	);

/** Of a bot's stored roles, those that count and that `caller` may know of. */
export const attachRoles = (
	host: () => Reads,
	{ bot, caller, stored }: { bot: BotId; caller: Caller; stored: Watchable<{ rows: SpecialRole[] }> },
): FollowAttach<SpecialRole[]> =>
	attachHeld(host, stored, async ({ rows }, holds, server, live) => {
		const isKnown = knownTo(host(), holds, { thing: bot, caller }, live);
		const infoOf = infoIn(holds, server, live);
		const home = await homeOf(holds, server, bot, live);
		const roles: SpecialRole[] = [];
		for (const role of home === undefined ? [] : rows) {
			const { below, nested } = await standingOf(home!, role.session, infoOf);
			if (below && !nested && (await isKnown(role.session))) roles.push(role);
		}
		return roles;
	});
