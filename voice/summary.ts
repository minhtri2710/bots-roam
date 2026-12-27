// What the page knows of a session's run and its last answer.
import type { SessionId } from "@earendil-works/pi-roam/v1";
import type { SessionSummary } from "@earendil-works/pi-roam/v1/sessions";
import { useWorkspace } from "@earendil-works/pi-roam/v1/web";

const ACTIVITY = ["activity"] as const;

export function useSummary(session: SessionId): SessionSummary | null | undefined {
	const hold = useWorkspace(session, ACTIVITY);
	return hold.kind === "ready"
		? ((hold.held.data.activity?.summary as SessionSummary | undefined) ?? null)
		: undefined;
}
