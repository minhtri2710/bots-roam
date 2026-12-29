// "Stop all work": one stop for the whole Pi, which only its owners set, see and lift.
import {
	arr,
	bool,
	EpochMs,
	int,
	method,
	nul,
	obj,
	oneOf,
	Server,
	SessionId,
	type Static,
	str,
	union,
} from "@earendil-works/pi-roam/v1";
import { JobId } from "../contract.ts";
import { botsPlugin } from "../plugin.ts";

const JobNamed = obj({ job: JobId, title: str(), projectName: str(), left: str() });
const SessionNamed = obj({ session: SessionId, name: str() });

export const StopShown = obj({
	at: EpochMs,
	/** Somebody pressed Go on, but not all it stopped has ended yet. */
	lifted: bool(),
	/** The coordinators and bots it pauses. */
	paused: int({ min: 0 }),
	/** The jobs that haven't ended yet; `left`: who is still at work there, where that is known. */
	ending: arr(JobNamed),
	/** What else still runs, by name. */
	uses: arr(str()),
	/** All it stops has ended. */
	ended: bool(),
	/** Jobs at work that it didn't stop: its person may not, or a version that knows no stop opened them since. */
	others: arr(JobNamed),
	/** Where agents still work that it leaves alone: a coordinator's own sessions, and those of jobs that were closed. */
	atWork: arr(SessionNamed),
	/** Those of its sessions where a program runs in a terminal. */
	terminals: arr(SessionNamed),
	/** `unknown`: a machine can't tell which terminals it has. */
	terminalsAre: oneOf("looking", "known", "unknown"),
});
export type StopShown = Static<typeof StopShown>;

/** For owners alone (`admitOwner`): no agent holds it. */
export const StopAll = botsPlugin.remote("stop-all", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	admission: obj({}),
	state: { now: union([StopShown, nul()]) },
	methods: {
		stop: method(),
		/** Lifts the pauses `stop` set and no other. What it stopped stays stopped. */
		goOn: method(),
	},
});

/**
 * Below a prompt of the Schedule plugin that came while work was paused: takes it out of what the model reads, for good, and
 * says so to people. Stored in conversations, which are never migrated: only optional fields may join.
 */
export const SkippedEntry = botsPlugin.entry<Record<string, never>>("skipped");
