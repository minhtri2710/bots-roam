// A bot's memory: its entries by section, each with its date and confidence, and the changes made, to take back.
import { Button, ControlAndLabel, IconButton, TextArea } from "@earendil-works/elanor-react";
import type { Context } from "@earendil-works/pi-roam/v1";
import {
	CheckIcon,
	ConfirmSheet,
	DeleteIcon,
	EditIcon,
	ErrorLine,
	type Owned,
	PickRow,
	RowList,
	SheetFrame,
	useAction,
	useMe,
	useMessages,
	useSheet,
} from "@earendil-works/pi-roam/v1/web";
import { useEffect, useState } from "react";
import {
	type By,
	CONFIDENCES,
	ENTRY_MAX,
	type Entry,
	type EntryDraft,
	isStale,
	MEMORY_MAX,
	type MemoryChange,
	type MemoryEdit,
	SECTIONS,
} from "../contract.ts";
import { Few } from "../door/fold.tsx";
import type { AnyHeld } from "./data.ts";
import { messages } from "./messages.ts";
import { Part, SaveError } from "./parts.tsx";
import styles from "./view.module.css";

const CONFIDENCE = { high: "confidenceHigh", medium: "confidenceMedium", low: "confidenceLow" } as const;

/** A bot's, a coordinator's, or what is known of the reader. */
export type MemoryHeld = Pick<AnyHeld, keyof Owned> & {
	readonly data: Pick<AnyHeld["data"], "memory">;
	readonly can: {
		readonly read?: Pick<NonNullable<AnyHeld["can"]["read"]>, "memoryChanges">;
		readonly edit?: Pick<NonNullable<AnyHeld["can"]["edit"]>, "changeMemory" | "undoMemory">;
	};
};

export function MemoryPart({
	held,
	title,
	line,
}: {
	readonly held: MemoryHeld;
	readonly title?: string;
	readonly line?: string;
}) {
	const { t } = useMessages(messages);
	const sheet = useSheet();
	const action = useAction(held);
	const [picked, setPicked] = useState<Entry>();
	const [showsChanges, setShowsChanges] = useState(false);
	const { entries } = held.data.memory;
	const change = held.can.edit?.changeMemory;
	const now = Date.now();
	const write = (edit: MemoryEdit, by = action) => by.run((ctx) => change!(edit, ctx));
	const edit = (entry: Entry | undefined) => {
		setPicked(entry);
		sheet.open("entry");
	};
	return (
		<Part
			actions={
				change === undefined ? null : (
					<Button hierarchy="secondary" onClick={() => edit(undefined)}>
						{t("addEntry")}
					</Button>
				)
			}
			line={line ?? t("memoryLine")}
			title={title ?? t("memory")}
		>
			{entries.length === 0 ? <p>{t("noMemory")}</p> : null}
			{SECTIONS.map((section) => {
				const here = entries.filter((entry) => entry.section === section);
				return here.length === 0 ? null : (
					<div key={section}>
						<h4 className={styles.label}>{t(section)}</h4>
						<Few>
							{here.map((entry) => {
								const stale = isStale(entry, now);
								const named = { id: entry.id, rev: entry.rev };
								return (
									<li className={styles.entry} data-bot-entry={entry.id} key={entry.id}>
										<div className={styles.words}>
											<p className={styles.text}>{entry.text}</p>
											<p className={styles.quiet}>
												{t("day", entry.at)} · {t(CONFIDENCE[entry.confidence])}
												{stale ? <strong className={styles.stale}> · {t("stale")}</strong> : null}
											</p>
										</div>
										{change === undefined ? null : (
											<div className={styles.acts}>
												{stale ? (
													<IconButton
														aria-label={t("confirm")}
														disabled={action.pending}
														onClick={() => void write({ update: [named] })}
														title={t("confirm")}
													>
														<CheckIcon />
													</IconButton>
												) : null}
												<IconButton
													aria-label={t("editEntry")}
													onClick={() => edit(entry)}
													title={t("editEntry")}
												>
													<EditIcon />
												</IconButton>
												<IconButton
													aria-label={t("remove")}
													disabled={action.pending}
													onClick={() => void write({ remove: [named] })}
													title={t("remove")}
												>
													<DeleteIcon />
												</IconButton>
											</div>
										)}
									</li>
								);
							})}
						</Few>
					</div>
				);
			})}
			{action.error === undefined ? null : <ErrorLine text={action.error} />}
			<div className={styles.foot}>
				<span className={styles.quiet}>
					{t(
						"memorySize",
						entries.reduce((sum, { text }) => sum + text.length, 0),
						MEMORY_MAX,
					)}
				</span>
				<Button aria-expanded={showsChanges} hierarchy="tertiary" onClick={() => setShowsChanges(!showsChanges)}>
					{t("changes")}
				</Button>
				{change === undefined || entries.length === 0 ? null : (
					<Button hierarchy="tertiary" onClick={() => sheet.open("clear")} semantic="negative">
						{t("clear")}
					</Button>
				)}
			</div>
			{showsChanges ? <Changes held={held} /> : null}
			{sheet.isOpen("entry") ? (
				<EntryForm
					changed={entries.find(({ id }) => id === picked?.id)?.rev !== picked?.rev}
					entry={picked}
					onClose={sheet.close}
					held={held}
					onSave={async (draft, action) => {
						const done = await write(
							picked === undefined
								? { add: [draft] }
								: { update: [{ id: picked.id, rev: picked.rev, ...draft }] },
							action,
						);
						if (done.kind === "done") sheet.close();
					}}
				/>
			) : null}
			{sheet.isOpen("clear") ? (
				<ConfirmSheet
					act={t("clear")}
					onClose={sheet.close}
					onConfirm={(ctx: Context) => change!({ remove: entries.map(({ id, rev }) => ({ id, rev })) }, ctx)}
					text={t("clearText")}
					title={t("clear")}
				/>
			) : null}
		</Part>
	);
}

function EntryForm({
	held,
	entry,
	changed,
	onSave,
	onClose,
}: {
	readonly held: MemoryHeld;
	readonly entry: Entry | undefined;
	readonly changed: boolean;
	readonly onSave: (draft: EntryDraft, action: ReturnType<typeof useAction>) => void;
	readonly onClose: () => void;
}) {
	const { t } = useMessages(messages);
	const action = useAction(held);
	const [text, setText] = useState(entry?.text ?? "");
	const [section, setSection] = useState<EntryDraft["section"]>(entry?.section ?? "facts");
	const [confidence, setConfidence] = useState<EntryDraft["confidence"]>(entry?.confidence ?? "high");
	return (
		<SheetFrame onClose={onClose} title={t(entry === undefined ? "addEntry" : "editEntry")}>
			<form
				className={styles.form}
				onSubmit={(event) => {
					event.preventDefault();
					onSave({ text: text.trim(), section, confidence }, action);
				}}
			>
				<ControlAndLabel label={t("text")}>
					<TextArea maxLength={ENTRY_MAX} onValueChange={setText} required rows={4} value={text} />
				</ControlAndLabel>
				<RowList>
					<PickRow
						label={t("section")}
						onPick={setSection}
						options={SECTIONS.map((value) => ({ value, label: t(value) }))}
						presentation="dropdown"
						value={section}
					/>
					<PickRow
						label={t("confidence")}
						onPick={setConfidence}
						options={CONFIDENCES.map((value) => ({ value, label: t(value) }))}
						presentation="dropdown"
						value={confidence}
					/>
				</RowList>
				<SaveError changed={changed} error={action.error} />
				<div className={styles.ends}>
					<Button hierarchy="secondary" onClick={onClose}>
						{t("cancel")}
					</Button>
					<Button disabled={text.trim() === ""} hierarchy="primary" pending={action.pending} type="submit">
						{t("save")}
					</Button>
				</div>
			</form>
		</SheetFrame>
	);
}

/** The changes kept, read again when the memory changed; undefined until then, and while `on` is false. */
export function useChanges(
	held: MemoryHeld,
	{ overlap }: ReturnType<typeof useAction>,
	on = true,
): readonly MemoryChange[] | undefined {
	const [changes, setChanges] = useState<readonly MemoryChange[]>();
	const read = on ? held.can.read?.memoryChanges : undefined;
	const { rev } = held.data.memory;
	// biome-ignore lint/correctness/useExhaustiveDependencies: a new revision of the memory has a new change to read
	useEffect(() => {
		if (read === undefined) return;
		let current = true;
		overlap((ctx) => read({}, ctx)).then((result) => {
			if (current && result.kind === "done") setChanges(result.value);
		});
		return () => {
			current = false;
		};
	}, [read, overlap, rev]);
	return changes;
}

function Changes({ held }: { readonly held: MemoryHeld }) {
	const { t } = useMessages(messages);
	const me = useMe();
	const action = useAction(held);
	const changes = useChanges(held, action);
	const undo = held.can.edit?.undoMemory;
	const who = (by: By) =>
		by.kind === "plugin"
			? t("byDream")
			: by.kind === "agent"
				? t("byAgent")
				: t(me?.kind === "person" && me.person === by.person ? "byYou" : "byPerson");
	return (
		<div data-bot-changes="">
			{action.error === undefined ? null : <ErrorLine text={action.error} />}
			{changes === undefined ? <p className={styles.quiet}>{t("loading")}</p> : null}
			{changes?.length === 0 ? <p className={styles.quiet}>{t("noChanges")}</p> : null}
			<ul className={styles.list}>
				{changes?.map((change) => (
					<li className={styles.entry} key={change.id}>
						<div className={styles.words}>
							<p className={styles.quiet}>
								{t("when", change.at)} · {who(change.by)}
								{change.note === "" ? "" : ` · ${change.note}`}
							</p>
							{change.removed.map((entry) => (
								<p className={styles.text} key={entry.id}>
									<span className={styles.quiet}>{t("removed")}: </span>
									<del>{entry.text}</del>
								</p>
							))}
							{change.added.map((entry) => (
								<p className={styles.text} key={entry.id}>
									<span className={styles.quiet}>{t("added")}: </span>
									{entry.text}
								</p>
							))}
						</div>
						{change.undone ? (
							<span className={styles.quiet}>{t("undone")}</span>
						) : undo === undefined ? null : (
							<Button
								disabled={action.pending}
								hierarchy="secondary"
								onClick={() => void action.run((ctx) => undo({ change: change.id }, ctx))}
							>
								{t("undo")}
							</Button>
						)}
					</li>
				))}
			</ul>
		</div>
	);
}
