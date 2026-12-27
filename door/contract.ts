// What the door shows of all projects, besides what needs the reader (`JobsForMe`), and which coordinator they picked.
import { arr, nul, obj, Server, SessionId, type Static, str, union, WorkspaceId } from "@earendil-works/pi-roam/v1";
import { CoordinatorId, Job } from "../contract.ts";
import { botsPlugin } from "../plugin.ts";

/** A coordinator the reader sees, once for each of its sessions they may open; `session` is null when there is none. */
export const Talk = obj({
	coordinator: CoordinatorId,
	name: str(),
	/** From where the reader sees it: its own place, or its session for a guest of that alone. */
	place: WorkspaceId,
	session: union([SessionId, nul()]),
	sessionName: str(),
});
export type Talk = Static<typeof Talk>;

/** Read apart from the jobs: the conversation stays when those can't be read. */
export const Talks = botsPlugin.remote("talks", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	admission: obj({}),
	state: { talks: arr(Talk) },
});

/** The jobs the reader may see: those at work, and those closed in the last 24 hours, the last changed first. */
export const Today = botsPlugin.remote("today", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	admission: obj({}),
	state: { running: arr(Job), done: arr(Job) },
});

/** The `talkKey` the person picked last, on all their devices; empty before the first pick. */
export const Picked = botsPlugin.preference<string>("door", { version: 1, schema: str({ max: 200 }), default: "" });
export const talkKey = ({ session, coordinator }: Pick<Talk, "session" | "coordinator">): string =>
	session ?? coordinator;
/** The one shown before the first pick: one with a chat, where there is any. */
export const firstOf = (talks: readonly Talk[]) => talks.find(({ session }) => session !== null) ?? talks[0];
/** The coordinator the number of all that waits for the reader stands at. */
export const chiefOf = (talks: readonly Talk[], picked: string) =>
	(talks.find((one) => talkKey(one) === picked) ?? firstOf(talks))?.coordinator;
