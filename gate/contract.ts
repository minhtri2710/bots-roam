// The gate's request, and what look_at may ask for. No import from ../contract.ts: that one imports this.
import { obj, oneOf, participant, str } from "@earendil-works/pi-roam/v1";
import { messages } from "../messages.ts";
import { botsPlugin } from "../plugin.ts";

/** The longest arguments a person is asked about: longer ones can't be shown whole, so such a call is refused. */
export const CALL_MAX = 20_000;
/** May this one call run? Decline is the request's own. There is no "always". */
export const CallRequest = botsPlugin.request("call", {
	version: 1,
	input: obj({ tool: str({ max: 200 }), arguments: str({ max: CALL_MAX }) }),
	answer: obj({}),
	answeredBy: { atLeast: participant },
	raisedBy: "agents",
	workerRaise: true,
	title: messages.message("requestCall"),
	describe: ({ tool }) => `A coordinator wants to use ${tool}`,
	waiting: "Waiting for a person to allow a call",
	// The held call learns the answer itself.
	notice: false,
});

/** The fixed read-only commands of look_at. `ref`: a branch, commit, pull request or run, as `what` takes it. */
export const LOOK_AT = ["status", "log", "diff", "show", "pull-requests", "runs", "checks"] as const;
export const REF_MAX = 200;
export const LOOKED_MAX = 20_000;
/** `text` is a program's output, cut at `LOOKED_MAX`: nobody's word. */
export const LookedAt = obj({ ok: oneOf("yes", "no"), text: str() });
