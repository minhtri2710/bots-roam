// What a coordinator may wait for: a fixed set, checked by code. No import from ../contract.ts: that one imports this.
import { arr, EpochMs, int, obj, oneOf, type Static, str, WorkspaceId } from "@earendil-works/pi-roam/v1";

/** A pull request is merged or closed, a run has finished, a job is closed. */
export const WAIT_FOR = ["pull-request", "run", "job"] as const;
/** What one coordinator may have open, and make within 24 hours. */
export const OPEN_MAX = 10;
export const WAITS_A_DAY = 30;
export const HOURS_MAX = 336;

export const WaitAsk = {
	project: WorkspaceId,
	what: oneOf(...WAIT_FOR),
	/** The pull request's number, the run's id or the job's. */
	ref: str({ min: 1, max: 80 }),
	/** The deadline, from now. */
	hours: int({ min: 1, max: HOURS_MAX }),
};
/** `already`: it has happened, so there is nothing to wait for. `no`: it can't be checked. `text` says more. */
export const WaitAnswer = obj({ state: oneOf("waiting", "already", "no"), text: str() });

const WaitId = str({ min: 1, max: 80 });
/** A wait as a reader may see it, until its coordinator was told: only of projects they see. */
export const Wait = obj({
	id: WaitId,
	project: WorkspaceId,
	projectName: str(),
	what: oneOf(...WAIT_FOR),
	ref: str(),
	/** Empty where a session with a calendar's mark has to do with it. */
	title: str(),
	/** `met`: it happened. `passed`: the deadline came first. `gone`: its project can't be seen any more. */
	state: oneOf("open", "met", "passed", "gone"),
	until: EpochMs,
	/** Why the last check failed; empty when it went well. */
	broken: str(),
});
export type Wait = Static<typeof Wait>;
export const Waits = arr(Wait);
export const WaitCancel = obj({ wait: WaitId });
