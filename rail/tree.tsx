// A project's own row in the rail's tree: its bot's face for the folder, and at the row's end in a word how the bot is. The
// group above (`rail.tsx`) reads all of it once and tells it here; a row holds nothing.
import type { WorkspaceId } from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { FolderIcon, plugin, usePageSlot } from "@earendil-works/pi-roam/v1/web";
import type { CodingRailRow, RailRow } from "@earendil-works/pi-roam/v1/web/coding";
import { useLayoutEffect } from "react";
import type { BotId, Look } from "../contract.ts";
import { botsPlugin } from "../plugin.ts";
import { Avatar } from "../view/avatar.tsx";
import type { Mood } from "../view/state.ts";
import styles from "./rail.module.css";

/** What a project's row shows of its bot. `says`: in a word, empty for nothing; `whole`: all of it, for the tooltip. */
export type Shown = {
	readonly bot: BotId;
	readonly name: string;
	readonly look: Look;
	readonly says: string;
	readonly whole: string;
	readonly needs: boolean;
	readonly mood: Mood;
};
type Tree = { readonly [project: string]: Shown } | "loading";
type Counts = { readonly [project: string]: number };

const slots = plugin(botsPlugin.name);
/** Undefined where nobody tells: a rail without the group of the bots. */
const Told = slots.pageSlot<Tree | undefined>("rail-tree", { initial: undefined });
/** How often each project's row is drawn that can speak for its bot: not at all in a folded place. */
const Drawn = slots.pageSlot<Counts>("rail-drawn", { initial: {} });

export function useTellTree(tree: Tree): void {
	const [, tell] = usePageSlot(Told);
	const key = JSON.stringify(tree);
	// biome-ignore lint/correctness/useExhaustiveDependencies: only where it says something else
	useLayoutEffect(() => tell(tree), [key, tell]);
	useLayoutEffect(() => () => tell(undefined), [tell]);
}
export const useDrawn = (): Counts => usePageSlot(Drawn)[0];
const shownIn = (tree: Tree | undefined, project: WorkspaceId): Shown | undefined =>
	tree === "loading" ? undefined : tree?.[project];

type RowProps = { readonly row: RailRow };

/** A project the reader can't open has a row on the way to what they can: with no words at its end, and no menu. */
const isOpen = (row: RailRow) => row.kind === "workspace" && row.presence.kind === "present";

function ProjectFace({ row }: RowProps) {
	const { workspace } = row;
	const speaks = isOpen(row);
	const [tree] = usePageSlot(Told);
	const [, draw] = usePageSlot(Drawn);
	useLayoutEffect(() => {
		if (!speaks) return;
		const count = (by: number) => draw((now) => ({ ...now, [workspace]: (now[workspace] ?? 0) + by }));
		count(1);
		return () => count(-1);
	}, [workspace, speaks, draw]);
	const shown = shownIn(tree, workspace);
	return (
		<span className={styles.rowFace} data-rail-face={shown?.bot}>
			{tree === "loading" ? null : shown === undefined ? (
				<FolderIcon />
			) : (
				<Avatar look={shown.look} mood={shown.mood} size={20} />
			)}
		</span>
	);
}

function ProjectLine({ row }: RowProps) {
	const [tree] = usePageSlot(Told);
	const shown = shownIn(tree, row.workspace);
	if (shown === undefined) return null;
	// The bot's name, where it isn't the project's, gives way to what it does.
	const own = shown.name === row.name ? "" : shown.name;
	const says = shown.says || own;
	const whole = [own, shown.whole].filter((part) => part !== "").join(": ");
	return (
		<span data-needs={shown.needs ? "" : undefined} className={styles.treeLine} title={whole || undefined}>
			{says === "" ? null : <span data-rail-says="">{says}</span>}
		</span>
	);
}

export const PROJECT_ROWS: CodingRailRow = { kind: Project.name, icon: ProjectFace, line: ProjectLine };
