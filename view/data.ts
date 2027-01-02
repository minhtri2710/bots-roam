// What the app reads of a bot, a coordinator, their sessions and the settings, and how each state is said.
import type { SelectionRow, WorkspaceId } from "@earendil-works/pi-roam/v1";
import { type ThingViewProps, useHeld, useThing, useThings } from "@earendil-works/pi-roam/v1/web";
import { markOf, type RowStatus, reasonOf } from "@earendil-works/pi-roam/v1/web/sessions";
import {
	type BotKind,
	type CoordinatorKind,
	type DreamRun,
	type Job,
	type Look,
	type MemoryChange,
	PERSONAL,
	type Profile,
	type Settings,
	SettingsKind,
} from "../contract.ts";
import { Today } from "../door/contract.ts";
import { lookFrom } from "./look.ts";
import type { Words } from "./messages.ts";

export const BOT_READ = ["name", "profile", "paused", "memory", "dreams", "roles", "jobSettings", "standing"] as const;
export const COORDINATOR_READ = ["name", "profile", "paused", "memory", "dreams", "sessions"] as const;
/** Read apart: a person may read a bot and not follow it. */
export const FOLLOW_READ = ["jobs", "proposal"] as const;
export type BotHeld = ThingViewProps<typeof BotKind, typeof BOT_READ>["held"];
export type CoordinatorHeld = ThingViewProps<typeof CoordinatorKind, typeof COORDINATOR_READ>["held"];
export type AnyHeld = BotHeld | CoordinatorHeld;

/** A bot as made has the one first look all share: until someone picks one, it gets its own. */
export const lookOf = (id: string, { edited, look }: Pick<Profile, "edited" | "look">): Look =>
	edited ? look : lookFrom(id);

const SETTINGS_READ = ["settings"] as const;

/** The settings nearest to `workspace`, once they are read. */
export function useSettings(workspace: WorkspaceId): Settings | undefined {
	const things = useThings(workspace, { kind: SettingsKind });
	const nearest = things.kind === "ready" ? things.rows.at(-1)?.thing : undefined;
	const hold = useThing(
		SettingsKind,
		workspace,
		nearest as Parameters<typeof useThing<typeof SettingsKind>>[2],
		SETTINGS_READ,
	);
	return hold.kind === "ready" ? hold.held.data.settings : undefined;
}

/** Whether the settings nearest to `workspace` pause every bot there. */
export const useAllPaused = (workspace: WorkspaceId): boolean => useSettings(workspace)?.paused === true;

/** Whether it was stopped or dropped, but something of it hasn't ended yet. */
export const isStopping = ({ state, why }: Job): boolean => state === "running" && why === "run-stopped";

const RUNNING = ["running"] as const;

/** The sessions of the jobs that are stopping, of those the reader may see. */
export function useStopping(): ReadonlySet<string> {
	const hold = useHeld(Today, {}, RUNNING);
	const jobs = hold.kind === "ready" ? hold.held.data.running.filter(isStopping) : [];
	return new Set(jobs.flatMap(({ session }) => session ?? []));
}

/** The number of dreams without a change after which the page says so. */
export const IDLE_DREAMS = 5;

/** Whether the last dreams all failed. */
export const dreamsFailed = (runs: readonly DreamRun[]): boolean =>
	runs.length >= IDLE_DREAMS && runs.slice(0, IDLE_DREAMS).every(({ error }) => error !== "" && error !== PERSONAL);

/** From when on `changes`, those kept, the newest first, hold every change of the memory: a dream before may have made one that is gone. */
export function keptSince(changes: readonly Pick<MemoryChange, "at" | "undone">[], rev: number): number {
	// Each change and each undo raises the memory's revision by one; so does forgetting a text, after which this says less.
	const allKept = rev === changes.length + changes.filter(({ undone }) => undone).length;
	return allKept ? 0 : (changes.at(-1)?.at ?? Number.POSITIVE_INFINITY);
}

/** Whether the last dreams all went well and left the memory as it was. */
export function dreamsIdle(
	runs: readonly DreamRun[],
	changes: readonly Pick<MemoryChange, "id" | "at" | "undone">[],
	rev: number,
): boolean {
	const last = runs.slice(0, IDLE_DREAMS);
	const oldest = keptSince(changes, rev);
	return (
		last.length === IDLE_DREAMS &&
		last.every(
			({ id, at, tokens, error }) =>
				error === "" && tokens > 0 && at >= oldest && !changes.some((one) => one.id === id),
		)
	);
}

export function stateOf(row: RowStatus, t: Words): string {
	if (row.attention === "needs-you") return t("waiting");
	const mark = markOf(row);
	const why = reasonOf(row);
	return mark === "failed" && why !== undefined ? t("failedWhy", why) : t(mark);
}

/** What a bot's sessions do together: what asks for a person first. */
export function summaryOf(
	rows: readonly Pick<SelectionRow, "row" | "attention">[],
	waiting: ReadonlySet<string>,
	stopping: ReadonlySet<string>,
	t: Words,
): string {
	if (rows.length === 0) return t("noSessions");
	const others = rows.filter(({ row }) => !waiting.has(row));
	const waits = rows.length - others.length;
	const rest = others.filter(({ row }) => !stopping.has(row));
	const stops = others.length - rest.length;
	const working = rest.filter(({ attention }) => attention === "working").length;
	const failed = rest.filter(({ attention }) => attention === "failed").length;
	const parts = [
		waits > 0 && t("sumWaiting", waits),
		failed > 0 && t("sumFailed", failed),
		stops > 0 && t("sumStopping", stops),
		working > 0 && t("sumWorking", working),
	].filter((part) => part !== false);
	return parts.length > 0 ? parts.join(", ") : t("quiet");
}
