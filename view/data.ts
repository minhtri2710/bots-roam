// What the app reads of a bot, a coordinator, their sessions and the settings, and how each state is said.
import type { SelectionRow, WorkspaceId } from "@earendil-works/pi-roam/v1";
import { type ThingViewProps, useThing, useThings } from "@earendil-works/pi-roam/v1/web";
import { markOf, type RowStatus, reasonOf } from "@earendil-works/pi-roam/v1/web/sessions";
import { type BotKind, type CoordinatorKind, type Look, type Profile, SettingsKind } from "../contract.ts";
import { COLORS, lookFrom } from "./look.ts";
import type { Words } from "./messages.ts";

export const BOT_READ = ["name", "profile", "paused", "memory", "dreams", "roles"] as const;
export const COORDINATOR_READ = ["name", "profile", "paused", "memory", "dreams", "sessions"] as const;
export type BotHeld = ThingViewProps<typeof BotKind, typeof BOT_READ>["held"];
export type CoordinatorHeld = ThingViewProps<typeof CoordinatorKind, typeof COORDINATOR_READ>["held"];
export type AnyHeld = BotHeld | CoordinatorHeld;

const OURS: readonly string[] = Object.values(COLORS);

/** A bot as made has the one first look all share, in a colour not among ours: until someone picks one, it gets its own. */
export const lookOf = (id: string, { edited, look }: Pick<Profile, "edited" | "look">): Look =>
	edited || OURS.includes(look.color) ? look : lookFrom(id);

const SETTINGS_READ = ["settings"] as const;

/** Whether the settings nearest to `workspace` pause every bot there. */
export function useAllPaused(workspace: WorkspaceId): boolean {
	const things = useThings(workspace, { kind: SettingsKind });
	const nearest = things.kind === "ready" ? things.rows.at(-1)?.thing : undefined;
	const hold = useThing(
		SettingsKind,
		workspace,
		nearest as Parameters<typeof useThing<typeof SettingsKind>>[2],
		SETTINGS_READ,
	);
	return hold.kind === "ready" && hold.held.data.settings.paused;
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
	t: Words,
): string {
	if (rows.length === 0) return t("noSessions");
	const others = rows.filter(({ row }) => !waiting.has(row));
	const waits = rows.length - others.length;
	const working = others.filter(({ attention }) => attention === "working").length;
	const failed = others.filter(({ attention }) => attention === "failed").length;
	const parts = [
		waits > 0 && t("sumWaiting", waits),
		failed > 0 && t("sumFailed", failed),
		working > 0 && t("sumWorking", working),
	].filter((part) => part !== false);
	return parts.length > 0 ? parts.join(", ") : t("quiet");
}
