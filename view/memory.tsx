// A bot's memory: its entries by section, each with its date and how sure it is where it isn't, and the changes made, to
// take back.
import { Button, ControlAndLabel, IconButton, Input, TextArea } from "@earendil-works/elanor-react";
import { type Context, isChordError, uuidv7 } from "@earendil-works/pi-roam/v1";
import {
	CheckIcon,
	ConfirmSheet,
	DeleteIcon,
	EditIcon,
	ErrorLine,
	type Owned,
	PickRow,
	plugin,
	RowList,
	SheetFrame,
	slotOf,
	useAction,
	useHost,
	useMe,
	useMessages,
	usePageSlot,
	useSheet,
} from "@earendil-works/pi-roam/v1/web";
import { useSessionSide } from "@earendil-works/pi-roam/v1/web/transcript";
import { useEffect, useRef, useState } from "react";
import {
	type By,
	ENTRY_MAX,
	type Entry,
	type EntryDraft,
	isStale,
	type KeptText,
	MEMORY_MAX,
	type MemoryChange,
	type MemoryEdit,
	SECTIONS,
} from "../contract.ts";
import { Few } from "../door/fold.tsx";
import { botsPlugin } from "../plugin.ts";
import { heldBack } from "../src/memory.ts";
import { isEnded } from "../src/until.ts";
import { bare } from "../src/words.ts";
import type { AnyHeld } from "./data.ts";
import { messages } from "./messages.ts";
import { Part, SaveError } from "./parts.tsx";
import styles from "./view.module.css";

const CONFIDENCE = { medium: "confidenceMedium", low: "confidenceLow" } as const;

/** A bot's, a coordinator's, or what is known of the reader. */
export type MemoryHeld = Pick<AnyHeld, keyof Owned> & {
	readonly data: Pick<AnyHeld["data"], "memory">;
	readonly can: {
		readonly read?: Pick<NonNullable<AnyHeld["can"]["read"]>, "memoryChanges">;
		readonly edit?: Pick<NonNullable<AnyHeld["can"]["edit"]>, "changeMemory" | "undoMemory" | "forgetText">;
	};
};

type Written = Pick<EntryDraft, "text" | "section"> & { readonly until: string | undefined };
/**
 * `from`: the entry as it was when the writing began; none for a new one. `sent`: what its last Save sent, by the change's id.
 * `save`: how that one stands; `unknown`: it ended without an answer.
 */
type Draft = Written & {
	readonly from: Entry | undefined;
	readonly sent?: Written & { readonly id: string };
	readonly save?: "out" | "refused" | "unknown";
	readonly why?: string;
};
const isSame = (one: Pick<EntryDraft, "text" | "section" | "until">, other: Written) =>
	one.text === other.text && one.section === other.section && one.until === other.until;
/** What a call ends with that may have reached the server; every other code is its refusal. */
const NO_ANSWER: readonly string[] = ["unavailable", "released", "aborted"];
const keyOf = (entry: Entry | undefined) => entry?.id ?? "";

/**
 * What is written and neither saved nor cancelled, by memory, then by entry: a change of width across 48rem, or leaving the
 * session, takes the view away with its form, also while it is saved. In this page only.
 */
const Drafts = plugin(botsPlugin.name).pageSlot<Readonly<Record<string, Draft | undefined>>>("memory-draft", {
	initial: {},
});

/** `of`: whose memory it is, for what is being written in it. */
export function MemoryPart({
	held,
	of,
	title,
	line,
}: {
	readonly held: MemoryHeld;
	readonly of: string;
	readonly title?: string;
	readonly line?: string;
}) {
	const { t } = useMessages(messages);
	const sheet = useSheet();
	const action = useAction(held);
	const [picked, setPicked] = useState<Entry>();
	const [showsChanges, setShowsChanges] = useState(false);
	const host = useHost();
	const area = useSessionSide()?.area;
	const [drafts, setDrafts] = usePageSlot(Drafts, of);
	const draftNow = (key: string) => slotOf(host, Drafts, of).read()[key];
	const isOut = (entry?: Entry) => drafts[keyOf(entry)]?.save === "out";
	const key = keyOf(picked);
	const shown = useRef(key);
	shown.current = key;
	const isWriting = sheet.isOpen("entry");
	/** The page's address while the form is open. */
	const writingAt = useRef<string>(undefined);
	// Closed by the person, also by Back, but not by going to another page: that closes the form before the view goes.
	useEffect(() => {
		if (!isWriting && writingAt.current === location.pathname)
			setDrafts((all) => (all[key]?.save === "out" ? all : { ...all, [key]: undefined }));
		writingAt.current = isWriting ? location.pathname : undefined;
	}, [isWriting, key, setDrafts]);
	const { entries, zone } = held.data.memory;
	const change = held.can.edit?.changeMemory;
	const now = Date.now();
	const write = (edit: MemoryEdit) => action.run((ctx) => change!(edit, ctx));
	const edit = (entry: Entry | undefined) => {
		setPicked(drafts[keyOf(entry)]?.from ?? entry);
		sheet.open("entry");
	};
	/** Its end is kept with the draft: the form may be gone by then. */
	const save = async (written: Written, by: typeof action) => {
		const before = draftNow(key);
		if (before?.save === "out") return;
		const again = before?.sent !== undefined && isSame(before.sent, written) ? before.sent.id : undefined;
		let isRefused = false;
		const send = async (id: string, ctx: Context) => {
			setDrafts((all) => ({
				...all,
				[key]: { ...written, ...all[key], from: picked, sent: { ...written, id }, save: "out" },
			}));
			const { until, ...said } = written;
			const edit: MemoryEdit =
				picked === undefined
					? { add: [{ ...said, confidence: "high", ...(until !== undefined && { until }) }] }
					: {
							update: [
								{
									...{ id: picked.id, rev: picked.rev, ...said },
									...(until !== picked.until && { until: until ?? null }),
								},
							],
						};
			return (await change!({ id, ...edit }, ctx)).memory.entries.some(
				(entry) => isSame(entry, written) && (picked === undefined || entry.id === picked.id),
			);
		};
		const done = await by.run(async (ctx) => {
			try {
				// A change made already is only answered, also where it was undone or its entry removed since.
				if (!(await send(again ?? uuidv7(), ctx)) && again !== undefined) await send(uuidv7(), ctx);
			} catch (error) {
				isRefused = isChordError(error) && !NO_ANSWER.includes(error.code);
				throw error;
			}
		});
		if (done.kind === "busy") return;
		const end =
			done.kind === "done" ? undefined : ({ save: isRefused ? "refused" : "unknown", why: done.error } as const);
		setDrafts((all) => ({ ...all, [key]: end && { ...written, from: picked, ...all[key], ...end } }));
		if (end === undefined && shown.current === key && sheet.isOpen("entry")) sheet.close();
	};
	return (
		<Part
			actions={
				change === undefined ? null : (
					<Button data-memory-add disabled={isOut()} hierarchy="secondary" onClick={() => edit(undefined)}>
						{t(isOut() ? "saving" : "addEntry")}
					</Button>
				)
			}
			line={line ?? t("memoryLine")}
			title={title ?? t("memory")}
		>
			{Object.entries(drafts).map(([entry, draft]) =>
				draft?.save === "refused" || draft?.save === "unknown" ? (
					<ErrorLine
						key={entry}
						text={
							draft.save === "refused"
								? t("notSaved", draft.text)
								: t("maybeSaved", draft.sent?.text ?? draft.text)
						}
					/>
				) : null,
			)}
			{entries.length === 0 ? <p>{t("noMemory")}</p> : null}
			{([...SECTIONS, "ended"] as const).map((section) => {
				const here = entries.filter((entry) =>
					isEnded(entry, now, zone) ? section === "ended" : entry.section === section,
				);
				return here.length === 0 ? null : (
					<div key={section}>
						<h4 className={styles.label}>{t(section)}</h4>
						<Few>
							{here.map((entry) => {
								// Agents are told that an old preference is stale; to its reader it isn't.
								const stale = section !== "ended" && section !== "preferences" && isStale(entry, now);
								const editWord = section === "ended" ? "renew" : "editEntry";
								const named = { id: entry.id, rev: entry.rev };
								return (
									<li className={styles.entry} data-bot-entry={entry.id} key={entry.id}>
										<div className={styles.words}>
											<p className={styles.text}>{entry.text}</p>
											<p className={styles.quiet}>
												{t("day", entry.at)}
												{entry.confidence === "high" ? null : ` · ${t(CONFIDENCE[entry.confidence])}`}
												{entry.until === undefined
													? null
													: ` · ${t(section === "ended" ? "endedOn" : "until", entry.until)}`}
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
													aria-label={t(isOut(entry) ? "saving" : editWord)}
													disabled={isOut(entry)}
													onClick={() => edit(entry)}
													title={t(isOut(entry) ? "saving" : editWord)}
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
			{isWriting ? (
				<EntryForm
					changed={entries.find(({ id }) => id === picked?.id)?.rev !== picked?.rev}
					entry={picked}
					onClose={sheet.close}
					draft={drafts[key]}
					held={held}
					onDraft={(written) =>
						setDrafts((all) =>
							// Outside a session's area nothing says which page it belongs to: there only what a Save left is kept.
							area === undefined && all[key] === undefined
								? all
								: { ...all, [key]: { ...all[key], ...written, from: picked } },
						)
					}
					onSave={save}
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
	draft,
	changed,
	onDraft,
	onSave,
	onClose,
}: {
	readonly held: MemoryHeld;
	readonly entry: Entry | undefined;
	readonly draft: Draft | undefined;
	readonly changed: boolean;
	readonly onDraft: (written: Written) => void;
	readonly onSave: (written: Written, action: ReturnType<typeof useAction>) => void;
	readonly onClose: () => void;
}) {
	const { t } = useMessages(messages);
	const action = useAction(held);
	const [text, setText] = useState(draft?.text ?? entry?.text ?? "");
	const [section, setSection] = useState<EntryDraft["section"]>(draft?.section ?? entry?.section ?? "facts");
	const [until, setUntil] = useState(draft === undefined ? entry?.until : draft.until);
	return (
		<SheetFrame onClose={onClose} title={t(entry === undefined ? "addEntry" : "editEntry")}>
			<form
				className={styles.form}
				onSubmit={(event) => {
					event.preventDefault();
					onSave({ text: text.trim(), section, until }, action);
				}}
			>
				<ControlAndLabel label={t("text")}>
					<TextArea
						maxLength={ENTRY_MAX}
						onValueChange={(next) => {
							setText(next);
							onDraft({ text: next, section, until });
						}}
						required
						rows={4}
						value={text}
					/>
				</ControlAndLabel>
				<RowList>
					<PickRow
						label={t("section")}
						onPick={(next) => {
							setSection(next);
							onDraft({ text, section: next, until });
						}}
						options={SECTIONS.map((value) => ({ value, label: t(value) }))}
						presentation="dropdown"
						value={section}
					/>
				</RowList>
				<ControlAndLabel description={t("lastDayLine")} label={t("lastDay")}>
					{/* The design system's own input has no dates. */}
					<Input
						onValueChange={(next) => {
							const day = next === "" ? undefined : next;
							setUntil(day);
							onDraft({ text, section, until: day });
						}}
						render={<input max="9999-12-31" type="date" />}
						value={until ?? ""}
					/>
				</ControlAndLabel>
				{isEnded({ until }, Date.now(), held.data.memory.zone) ? (
					<p aria-live="polite" className={styles.stale}>
						{t("dayPast")}
					</p>
				) : null}
				{draft?.save === "unknown" ? (
					<ErrorLine text={t("maybeSaved", draft.sent?.text ?? draft.text)} />
				) : (
					<SaveError
						changed={changed}
						error={action.error ?? (draft?.save === "refused" ? draft.why : undefined)}
					/>
				)}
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

/** Every text of it was forgotten for good. */
const isEmpty = ({ removed, added }: MemoryChange) => removed.length === 0 && added.length === 0;

/** A change may have moved the last day alone. */
function UntilNote({ entry: { until } }: { readonly entry: Entry }) {
	const { t } = useMessages(messages);
	return until === undefined ? null : <span className={styles.quiet}> · {t("until", until)}</span>;
}

function Changes({ held }: { readonly held: MemoryHeld }) {
	const { t } = useMessages(messages);
	const me = useMe();
	const action = useAction(held);
	const changes = useChanges(held, action);
	const undo = held.can.edit?.undoMemory;
	const forget = held.can.edit?.forgetText;
	const sheet = useSheet();
	const [picked, setPicked] = useState<KeptText>();
	/** How many entries each undo pressed here left out. */
	const [out, setOut] = useState<Readonly<Record<string, number>>>({});
	// Each text once, where it stands first, and none that an entry still says.
	const offered = new Set(held.data.memory.entries.map(({ text }) => bare(text)));
	const forgetButton = (at: KeptText, text: string) => {
		if (forget === undefined || offered.has(bare(text))) return null;
		offered.add(bare(text));
		return (
			<Button
				hierarchy="tertiary"
				onClick={() => {
					setPicked(at);
					sheet.open("forget");
				}}
				semantic="negative"
			>
				{t("forget")}
			</Button>
		);
	};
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
								<div key={entry.id}>
									<p className={styles.text}>
										<span className={styles.quiet}>{t("removed")}: </span>
										<del>{entry.text}</del>
										<UntilNote entry={entry} />
									</p>
									{forgetButton({ change: change.id, entry: entry.id, side: "removed" }, entry.text)}
								</div>
							))}
							{change.added.map((entry) => (
								<div key={entry.id}>
									<p className={styles.text}>
										<span className={styles.quiet}>{t("added")}: </span>
										{entry.text}
										<UntilNote entry={entry} />
									</p>
									{forgetButton({ change: change.id, entry: entry.id, side: "added" }, entry.text)}
								</div>
							))}
							{isEmpty(change) ? <p className={styles.quiet}>{t("forgotten")}</p> : null}
						</div>
						{change.undone ? (
							<span className={styles.quiet}>
								{out[change.id] ? t("undoneSecret", out[change.id]!) : t("undone")}
							</span>
						) : undo === undefined || isEmpty(change) ? null : (
							<Button
								disabled={action.pending}
								hierarchy="secondary"
								onClick={() => {
									setOut({ ...out, [change.id]: heldBack(change, held.data.memory.entries).length });
									void action.run((ctx) => undo({ change: change.id }, ctx));
								}}
							>
								{t("undo")}
							</Button>
						)}
					</li>
				))}
			</ul>
			{sheet.isOpen("forget") && picked !== undefined ? (
				<ConfirmSheet
					act={t("forget")}
					onClose={sheet.close}
					onConfirm={(ctx: Context) => forget!(picked, ctx)}
					text={t("forgetText")}
					title={t("forget")}
				/>
			) : null}
		</div>
	);
}
