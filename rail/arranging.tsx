// Arranging the bots of the rail: by drag and drop, with keys on a row's link, and in the menu at a row's end, which a phone
// shows as a sheet. Which bots are around one is read from the list as it is drawn: what its reader can't see is passed over.
import { announce, IconButton } from "@earendil-works/elanor-react";
import { NAME_MAX, uuidv7 } from "@earendil-works/pi-roam/v1";
import {
	ActionRow,
	ArrowDownwardIcon,
	ArrowUpwardIcon,
	ChevronRightIcon,
	type Command,
	ConfirmSheet,
	DeleteIcon,
	EditIcon,
	ErrorLine,
	ExpandMoreIcon,
	FolderIcon,
	KeepIcon,
	KeepOffIcon,
	Menu,
	MoreHorizIcon,
	RowList,
	RowSheet,
	SmartToyIcon,
	UndoIcon,
	useAction,
	useKeyMatch,
	useMessages,
	useNarrowViewport,
	usePopup,
} from "@earendil-works/pi-roam/v1/web";
import { usePreference } from "@earendil-works/pi-roam/v1/web/preferences";
import {
	type ComponentType,
	createContext,
	type DragEvent,
	type KeyboardEvent,
	type ReactNode,
	startTransition,
	useContext,
	useEffect,
	useLayoutEffect,
	useOptimistic,
	useRef,
	useState,
} from "react";
import { messages as chatMessages } from "../chat/messages.ts";
import { botsPlugin } from "../plugin.ts";
import { addSection, editSection, groupOf, PINNED, put, REST, removeSection, type Spot, thingOf } from "./arrange.ts";
import { type ArrangedBot, type Arrangement, RailArrangement, type Section } from "./contract.ts";
import { messages } from "./messages.ts";
import styles from "./rail.module.css";

export const MoveUp: Command = {
	id: botsPlugin.id("move-up"),
	title: messages.message("keyUp"),
	keys: ["alt+up"],
};
export const MoveDown: Command = {
	id: botsPlugin.id("move-down"),
	title: messages.message("keyDown"),
	keys: ["alt+down"],
};

/** Where a dragged bot would go: beside a bot, or into a group. */
type Mark = { readonly group: string; readonly spot?: Spot };
/** A bot that was moved, for the focus and the words that follow it. */
type Moved = { readonly thing: string; readonly name: string; readonly focus: "chat" | "menu" | "none" };
type Dragged = { readonly one: ArrangedBot; readonly name: string };
type Arranging = {
	readonly now: Arrangement;
	change(next: Arrangement, moved?: Moved): void;
	/** The one whose row hasn't been drawn at its new place yet. */
	readonly moved: { readonly current: Moved | undefined };
	settle(group: string, target: HTMLElement | null | undefined, place?: string): void;
	readonly dragged: Dragged | undefined;
	readonly mark: Mark | undefined;
	drag(dragged: Dragged | undefined): void;
	over(mark: Mark | undefined): void;
	drop(dragged: Dragged, at: Mark, shown?: readonly ArrangedBot[]): void;
	ask(dialog: Dialog): void;
};
type Dialog = { readonly kind: "rename" | "remove"; readonly section: string };

const Current = createContext<Arranging | undefined>(undefined);
export const useArranging = (): Arranging => useContext(Current)!;

type InList = {
	readonly id: string;
	/** The whole order of a list in `REST`, its folded bots too. */
	readonly shown?: readonly ArrangedBot[];
	/** Rows that are there for a while only: they have no place in an order. */
	readonly passing?: boolean;
};
const Group = createContext<InList>({ id: REST });
export const InGroup = Group.Provider;

/** Keeps the arrangement for everything in it; a change shows at once and goes back where it can't be saved. */
export function Arranging({ children }: { readonly children: ReactNode }) {
	const { t } = useMessages(messages);
	const [saved, save] = usePreference(RailArrangement);
	const [now, guess] = useOptimistic(saved);
	const { overlap, error } = useAction();
	const [dragged, drag] = useState<Dragged>();
	const [mark, over] = useState<Mark>();
	const [dialog, ask] = useState<Dialog>();
	const moved = useRef<Moved>(undefined);
	const change = (next: Arrangement, one?: Moved) => {
		moved.current = one;
		startTransition(async () => {
			guess(next);
			await overlap((ctx) => save(next, ctx));
		});
	};
	/** Gives the bot just moved the focus again, at `target`, and says where it is now. */
	const settle = (group: string, target: HTMLElement | null | undefined, place = "") => {
		const one = moved.current!;
		moved.current = undefined;
		if (one.focus !== "none") target?.focus();
		const name = now.sections.find(({ id }) => id === group)?.name ?? t(group === PINNED ? "pinned" : "others");
		announce(t("movedTo", one.name, name, place), target ?? document.body);
	};
	// biome-ignore lint/correctness/useExhaustiveDependencies: after its row's own effect, which has cleared it where it is drawn
	useLayoutEffect(() => {
		if (moved.current === undefined) return;
		const group = groupOf(now, moved.current.thing);
		const head = document.querySelector(`[data-rail-head="${CSS.escape(group)}"]`);
		if (group === REST) {
			// A project's bot is at its project's row again, whose face is in a button; a coordinator may be folded.
			const face = document.querySelector(`[data-rail-face="${CSS.escape(moved.current.thing)}"]`);
			const other =
				document.querySelector<HTMLElement>("[data-rail-fold] button") ??
				document.querySelector<HTMLElement>("[data-rail-chat]");
			settle(group, face?.closest("button") ?? other);
		} else if (now.sections.find(({ id }) => id === group)?.folded) settle(group, head?.querySelector("button"));
	}, [now]);
	const drop: Arranging["drop"] = ({ one, name }, { group, spot }, shown) => {
		change(put(now, one, group, spot, shown), { thing: thingOf(one), name, focus: "none" });
		drag(undefined);
		over(undefined);
	};
	const section = now.sections.find(({ id }) => id === dialog?.section);
	const close = () => ask(undefined);
	const about = dialog?.section;
	useEffect(() => {
		if (about === undefined) return;
		// Once the dialog is gone, and a frame later: the Enter that ended a name would press the button.
		const more = `[data-rail-head="${CSS.escape(about)}"] [data-rail-more]`;
		return () => void requestAnimationFrame(() => document.querySelector<HTMLElement>(more)?.focus());
	}, [about]);

	return (
		<Current value={{ now, change, moved, settle, dragged, mark, drag, over, drop, ask }}>
			{error === undefined ? null : <ErrorLine text={error} />}
			{children}
			{section === undefined ? null : dialog?.kind === "rename" ? (
				// biome-ignore lint/a11y/noStaticElementInteractions: selects the name to be written over
				<div onFocus={({ target }) => target instanceof HTMLInputElement && target.select()}>
					<RowSheet
						Icon={FolderIcon}
						line={t("sectionLine")}
						onClose={close}
						onRename={async (name) => change(editSection(now, section.id, { name: name.slice(0, NAME_MAX) }))}
						rename="only"
						title={section.name}
					>
						{() => null}
					</RowSheet>
				</div>
			) : (
				<ConfirmSheet
					act={t("removeSection")}
					onClose={close}
					onConfirm={async () => change(removeSection(now, section.id))}
					text={t("removeText")}
					title={t("removeTitle", section.name)}
				/>
			)}
		</Current>
	);
}

/** The rows of the list a row stands in, as they are drawn. */
const rowsAround = (row: Element): Element[] => [
	...row.parentElement!.querySelectorAll(":scope > [data-rail-thing]:not([data-rail-passing])"),
];
const besideOf = (from: Element, by: -1 | 1): Spot | undefined => {
	const row = from.closest("[data-rail-thing]")!;
	const rows = rowsAround(row);
	const at = rows.indexOf(row);
	const next = at < 0 ? undefined : (rows[at + by] as HTMLElement | undefined);
	return next && { by: next.dataset.railThing!, side: by < 0 ? "before" : "after" };
};

/** What a menu offers to put a bot, which is in `group` now, somewhere else. */
function usePlaces(one: ArrangedBot, name: string, group: string): readonly Item[] {
	const { t } = useMessages(messages);
	const { now, change, ask } = useArranging();
	const thing = thingOf(one);
	const to = (id: string) => () => change(put(now, one, id), { thing, name, focus: "menu" });
	const inSection = now.sections.find(({ id }) => id === group);
	return [
		group === PINNED
			? { id: "unpin", label: t("unpin"), Icon: KeepOffIcon, act: to(REST) }
			: { id: "pin", label: t("pin"), Icon: KeepIcon, act: to(PINNED) },
		...now.sections
			.filter(({ id }) => id !== group)
			.map(({ id, name }) => ({ id: `to:${id}`, label: t("moveTo", name), Icon: FolderIcon, act: to(id) })),
		{
			id: "new",
			asks: true,
			label: t("newSection"),
			Icon: FolderIcon,
			act: () => {
				const id = uuidv7();
				change(put(addSection(now, id, t("firstName")), one, id), { thing, name, focus: "none" });
				ask({ kind: "rename", section: id });
			},
		},
		...(inSection === undefined
			? []
			: [{ id: "out", label: t("takeOut", inSection.name), Icon: UndoIcon, act: to(REST) }]),
	];
}

/** The same for the bot of a project's row in the tree, whose own menu is Pi's. `line`: what its bot does or is for. */
export function ArrangeSheet({
	one,
	name,
	line,
	onClose,
}: {
	readonly one: ArrangedBot;
	readonly name: string;
	readonly line: string;
	readonly onClose: () => void;
}) {
	const items = usePlaces(one, name, groupOf(useArranging().now, thingOf(one)));
	return <ItemSheet Icon={SmartToyIcon} items={items} line={line || null} name={name} onClose={onClose} />;
}

/** What moves the row of a bot: its element's props, its link's, and its menu. */
export function useMoves(one: ArrangedBot, name: string, openPage: () => void) {
	const { t: c } = useMessages(chatMessages);
	const { t } = useMessages(messages);
	const { now, change, moved, settle, dragged, mark, drag, over, drop } = useArranging();
	const group = useContext(Group);
	const [pin, ...places] = usePlaces(one, name, group.id);
	const narrow = useNarrowViewport();
	const isUp = useKeyMatch(MoveUp);
	const isDown = useKeyMatch(MoveDown);
	const thing = thingOf(one);
	const at = useRef<HTMLDivElement>(null);
	// Where a bot is pinned or put into a section, its row comes a moment later than the change.
	// biome-ignore lint/correctness/useExhaustiveDependencies: with each change
	useLayoutEffect(() => {
		if (moved.current?.thing !== thing || groupOf(now, thing) !== group.id) return;
		const row = at.current!.closest("[data-rail-thing]")!;
		const rows = rowsAround(row);
		const target = moved.current.focus === "menu" ? "[data-rail-more]" : "[data-rail-chat]";
		const place = group.passing ? "" : t("place", rows.indexOf(row) + 1, rows.length);
		settle(group.id, row.querySelector<HTMLElement>(target), place);
	}, [now]);
	const step = (spot: Spot | undefined, focus: Moved["focus"]) => {
		if (spot !== undefined) change(put(now, one, group.id, spot, group.shown), { thing, name, focus });
	};

	const markAt = (event: DragEvent<HTMLElement>): Mark | undefined => {
		if (dragged === undefined || thingOf(dragged.one) === thing || group.passing) return undefined;
		// The others are the coordinators: a project's bot goes back to its project's line.
		if (group.id === REST && "bot" in dragged.one)
			return groupOf(now, thingOf(dragged.one)) === REST ? undefined : { group: REST };
		const { top, height } = event.currentTarget.getBoundingClientRect();
		return { group: group.id, spot: { by: thing, side: event.clientY < top + height / 2 ? "before" : "after" } };
	};
	const row = {
		ref: at,
		draggable: !narrow,
		"data-drop": mark?.spot?.by === thing ? mark.spot.side : undefined,
		"data-dragged": dragged !== undefined && thingOf(dragged.one) === thing ? "" : undefined,
		onDragStart: (event: DragEvent<HTMLElement>) => {
			if (narrow) return;
			event.dataTransfer.effectAllowed = "all";
			drag({ one, name });
		},
		onDragEnd: () => {
			drag(undefined);
			over(undefined);
		},
		onDragOver: (event: DragEvent<HTMLElement>) => {
			const next = markAt(event);
			if (next === undefined) return;
			event.preventDefault();
			event.dataTransfer.dropEffect = "move";
			if (next.group !== mark?.group || next.spot?.by !== mark.spot?.by || next.spot?.side !== mark.spot?.side)
				over(next);
		},
		onDrop: (event: DragEvent<HTMLElement>) => {
			const to = markAt(event);
			if (dragged === undefined || to === undefined) return;
			event.preventDefault();
			drop(dragged, to, group.shown);
		},
	};
	const link = {
		"aria-keyshortcuts": "Alt+ArrowUp Alt+ArrowDown",
		onKeyDown: (event: KeyboardEvent<HTMLElement>) => {
			const by = isUp(event.nativeEvent) ? -1 : isDown(event.nativeEvent) ? 1 : undefined;
			if (by === undefined) return;
			event.preventDefault();
			step(besideOf(event.currentTarget, by), "chat");
		},
	};

	const items = (from: Element): Item[] => {
		const [above, below] = [besideOf(from, -1), besideOf(from, 1)];
		return [
			pin!,
			...(above ? [{ id: "up", label: t("up"), Icon: ArrowUpwardIcon, act: () => step(above, "menu") }] : []),
			...(below ? [{ id: "down", label: t("down"), Icon: ArrowDownwardIcon, act: () => step(below, "menu") }] : []),
			...places,
			{ id: "page", label: c("page"), Icon: SmartToyIcon, act: openPage },
		];
	};
	return {
		passing: group.passing ? "" : undefined,
		row,
		link,
		menu: <MoreMenu Icon={SmartToyIcon} items={items} line={null} name={name} />,
	};
}

/** A group's name above its bots, which takes a dragged one too; a section's folds it and has its menu. */
export function GroupHead({ group, section }: { readonly group: string; readonly section?: Section }) {
	const { t } = useMessages(messages);
	const { now, change, dragged, mark, drop, over, ask } = useArranging();
	const takes = dragged !== undefined && (group !== REST || groupOf(now, thingOf(dragged.one)) !== REST);
	const name = section?.name ?? t(group === PINNED ? "pinned" : "others");
	return (
		// biome-ignore lint/a11y/noStaticElementInteractions: a place to drop at; keys and the menu do the same
		<div
			className={styles.head}
			data-drop={mark?.group === group && mark.spot === undefined ? "into" : undefined}
			data-rail-head={group}
			data-takes={takes ? "" : undefined}
			onDragOver={(event) => {
				if (!takes) return;
				event.preventDefault();
				event.dataTransfer.dropEffect = "move";
				if (mark?.group !== group || mark.spot !== undefined) over({ group });
			}}
			onDrop={(event) => {
				if (!takes) return;
				event.preventDefault();
				drop(dragged, { group });
			}}
		>
			{section === undefined ? (
				<span className={styles.headName}>{name}</span>
			) : (
				<>
					<button
						aria-expanded={!section.folded}
						className={styles.headFold}
						onClick={() => change(editSection(now, group, { folded: !section.folded }))}
						type="button"
					>
						{section.folded ? <ChevronRightIcon /> : <ExpandMoreIcon />}
						<span className={styles.headName} title={name}>
							{name}
						</span>
					</button>
					<span className={styles.ends}>
						<MoreMenu
							Icon={FolderIcon}
							items={() => [
								{
									id: "rename",
									asks: true,
									label: t("renameSection"),
									Icon: EditIcon,
									act: () => ask({ kind: "rename", section: group }),
								},
								{
									id: "remove",
									asks: true,
									label: t("removeSection"),
									Icon: DeleteIcon,
									danger: true,
									act: () => ask({ kind: "remove", section: group }),
								},
							]}
							line={t("sectionLine")}
							name={name}
						/>
					</span>
				</>
			)}
		</div>
	);
}

type Item = {
	readonly id: string;
	readonly label: string;
	readonly Icon: ComponentType;
	readonly danger?: boolean;
	/** It opens a dialog, which gives the focus back to what had it: only once the menu is gone. */
	readonly asks?: boolean;
	readonly act: () => void;
};
type MoreMenuProps = {
	readonly name: string;
	readonly Icon: ComponentType;
	readonly line: string | null;
	/** Asked as it opens; `from`: its button. */
	readonly items: (from: Element) => readonly Item[];
};

/** The menu at a line's end: a popup, or on a phone a sheet, whose pick acts once the sheet is gone. */
function MoreMenu({ name, Icon, line, items }: MoreMenuProps) {
	const { t } = useMessages(messages);
	const narrow = useNarrowViewport();
	const popup = usePopup();
	const button = useRef<HTMLButtonElement>(null);
	/** Known until the menu is gone: one that asks acts then; the focus is the others' own. */
	const picked = useRef<Item>(undefined);
	const [sheet, setSheet] = useState<readonly Item[]>();
	const trigger = {
		"aria-label": t("actions", name),
		"data-rail-more": "",
		density: "compact",
		hierarchy: "tertiary",
		ref: button,
	} as const;
	if (narrow || sheet !== undefined)
		return (
			<>
				<IconButton {...trigger} onClick={(event) => setSheet(items(event.currentTarget))}>
					<MoreHorizIcon />
				</IconButton>
				{sheet === undefined ? null : (
					<ItemSheet Icon={Icon} items={sheet} line={line} name={name} onClose={() => setSheet(undefined)} />
				)}
			</>
		);
	return (
		<Menu.Root popup={popup}>
			<Menu.Trigger render={<IconButton {...trigger} />}>
				<MoreHorizIcon />
			</Menu.Trigger>
			<Menu.Portal>
				<Menu.Positioner align="end" sideOffset={4}>
					<Menu.Popup
						data-rail-menu=""
						finalFocus={(closeType) => {
							// A pointer dismissal must not show the button's focus ring.
							const item = picked.current;
							picked.current = undefined;
							if (item === undefined) return closeType === "keyboard" || closeType === "";
							if (item.asks) {
								// Before the dialog, not after: a name's field that loses the focus is done.
								button.current?.focus();
								item.act();
							}
							return false;
						}}
					>
						<MenuItems button={button} items={items} picked={picked} />
					</Menu.Popup>
				</Menu.Positioner>
			</Menu.Portal>
		</Menu.Root>
	);
}

/** What is picked acts once the sheet is gone. */
function ItemSheet({
	name,
	Icon,
	line,
	items,
	onClose,
}: Omit<MoreMenuProps, "items"> & { readonly items: readonly Item[]; readonly onClose: () => void }) {
	const picked = useRef<Item>(undefined);
	return (
		<RowSheet
			Icon={Icon}
			line={line}
			onClose={() => {
				onClose();
				picked.current?.act();
			}}
			title={name}
		>
			{({ close }) => (
				<RowList>
					{items.map((item) => (
						<ActionRow
							danger={item.danger === true}
							data={{ "data-rail-action": item.id }}
							Icon={item.Icon}
							key={item.id}
							label={item.label}
							onChoose={() => {
								picked.current = item;
								close();
							}}
							plain={item.danger !== true}
						/>
					))}
				</RowList>
			)}
		</RowSheet>
	);
}

function MenuItems({
	button,
	items,
	picked,
}: {
	readonly button: { readonly current: HTMLButtonElement | null };
	readonly picked: { current: Item | undefined };
	readonly items: MoreMenuProps["items"];
}) {
	const [shown] = useState(() => items(button.current!));
	return shown.map((item) => (
		<Menu.Item
			className={item.danger ? styles.danger : undefined}
			closeOnClick
			data-rail-action={item.id}
			icon={<item.Icon />}
			key={item.id}
			onClick={() => {
				picked.current = item;
				if (!item.asks) item.act();
			}}
		>
			{item.label}
		</Menu.Item>
	));
}
