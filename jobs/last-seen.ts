// Where the sessions of accepted jobs were when they were last live. Pi tells nobody whether an archived session is Private,
// so one that a person archives before this plugin does is followed until then.
import {
	type Context,
	type EpochMs,
	type Host,
	type PiRoamPrincipal,
	reportError,
	sleep,
	until,
	Workspace,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import type { JobRow } from "./store.ts";

type Server = Pick<Host<PiRoamPrincipal>, "hold">;
type Seen = {
	release(): void;
	/** Whether it was open in its project when last live; undefined: not seen live since the server started. */
	open: boolean | undefined;
	/** Set once it isn't live any more: when it was archived, if it was open until then. */
	archivedAt: Promise<EpochMs | null> | undefined;
};

const holdOf = (host: Server, { session }: JobRow, live: Context) =>
	host.hold(Workspace, { workspace: session as unknown as WorkspaceId }, live);

export class LastSeen {
	readonly #seen = new Map<string, Seen>();
	readonly #archivedAt: (job: JobRow) => Promise<EpochMs | null>;
	readonly #ring: () => void;
	readonly #live: Context;

	constructor(archivedAt: (job: JobRow) => Promise<EpochMs | null>, ring: () => void, live: Context) {
		this.#archivedAt = archivedAt;
		this.#ring = ring;
		this.#live = live;
	}

	/** Follows the sessions of those of `jobs` that wait to be archived, and no others. */
	follow(jobs: readonly JobRow[], host: Server): void {
		const waiting = new Map(
			jobs.filter(({ todo, session }) => todo === "archive" && session).map((job) => [job.id, job]),
		);
		for (const [id, seen] of this.#seen) {
			if (waiting.has(id)) continue;
			this.#seen.delete(id);
			seen.release();
		}
		for (const [id, job] of waiting) if (!this.#seen.has(id)) this.#start(job, host);
	}

	#start(job: JobRow, host: Server): void {
		const ref = holdOf(host, job, this.#live);
		const seen: Seen = { release: () => ref.release(), open: undefined, archivedAt: undefined };
		this.#seen.set(job.id, seen);
		// Not waited for: a watch of a session that goes just now never starts.
		void this.#watch(job, ref, seen).catch((error: unknown) => {
			if (this.#seen.get(job.id) === seen && this.#live.abortSignal?.aborted !== true)
				reportError(`bots: following the session of job ${job.id}`, error, this.#live);
		});
	}

	async #watch(job: JobRow, ref: ReturnType<typeof holdOf>, seen: Seen): Promise<void> {
		const { kind } = await until(ref.state, (state) => state.kind !== "loading", this.#live);
		if (kind !== "live") return;
		const isOpen = (info: typeof ref.info.value) => info.present && !info.private && info.parent === job.project;
		const watch = await ref.info.watch(this.#live);
		seen.open = isOpen(watch.value);
		watch.start(async (call) => {
			if (call.kind === "value") {
				seen.open = isOpen(call.value);
				seen.archivedAt = undefined;
				return;
			}
			seen.archivedAt ??= seen.open
				? this.#archivedAt(job).catch((error) => {
						reportError(`bots: looking up when the session of job ${job.id} was archived`, error, this.#live);
						return null;
					})
				: Promise.resolve(null);
			this.#ring();
		});
	}

	isGone(id: string): boolean {
		return this.#seen.get(id)?.archivedAt !== undefined;
	}

	/**
	 * When the job's session, which isn't live any more, was archived; null: it wasn't open then; undefined: it wasn't seen
	 * live since the server started.
	 */
	async archivedAt(id: string, ctx: Context): Promise<EpochMs | null | undefined> {
		const seen = this.#seen.get(id);
		// The news of it may come a moment after the row went.
		for (let tries = 0; seen?.open && seen.archivedAt === undefined && tries < 20; tries++) await sleep(50, ctx);
		return seen?.open === undefined ? undefined : ((await seen.archivedAt) ?? null);
	}
}
