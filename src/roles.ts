// The roles that count now. A role stays stored while its session is archived or elsewhere; it counts while the session is
// in the bot's project. Where the sessions are is followed, so a role goes and comes back without anyone writing it.
import {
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
import type { BotId, SpecialRole } from "../contract.ts";
import { standingOf } from "./place.ts";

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
 * `everyMs` when it reads more than that.
 */
export const attachHeld =
	<S, V>(
		host: () => Server,
		stored: Watchable<S>,
		compute: (stored: S, holds: Holds, host: Server, live: Context) => Promise<V>,
		everyMs?: number,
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

/**
 * Of a bot's stored roles, those that count and that `caller` may know of: a person those of the sessions they see; an
 * agent its own, and those of sessions nothing Private hides from the project, for its answers reach everyone in its own
 * session; the server all.
 */
export const attachRoles = (
	host: () => Server,
	{ bot, caller, stored }: { bot: BotId; caller: Caller; stored: Watchable<{ rows: SpecialRole[] }> },
): FollowAttach<SpecialRole[]> =>
	attachHeld(host, stored, async ({ rows }, holds, server, live) => {
		const infoOf = (workspace: WorkspaceId) =>
			holds.read(workspace, () => {
				const ref = server.hold(Workspace, { workspace }, live);
				return { ref, member: () => ref.info };
			});
		const seenBy = async (session: SessionId) => {
			const answers = await givenAt(holds, server, session as unknown as WorkspaceId, caller, live);
			return answers !== undefined && Object.hasOwn(answers, session);
		};
		const home = await holds.read("home", () => {
			const ref = server.hold(ThingPlace, { thing: bot }, live);
			return { ref, member: () => ref.workspace };
		});
		const roles: SpecialRole[] = [];
		for (const role of home === undefined ? [] : rows) {
			const { below, nested, open } = await standingOf(home!, role.session, infoOf);
			if (!below || nested) continue;
			const known =
				caller.kind === "server" ||
				(caller.kind === "agent" ? open || caller.session === role.session : await seenBy(role.session));
			if (known) roles.push(role);
		}
		return roles;
	});
