// What Dream Mode did with one bot: each run with what it read, what it cost and what came of it, and what was left unread.
import { Button } from "@earendil-works/elanor-react";
import type { ThingId, WorkspaceId } from "@earendil-works/pi-roam/v1";
import { ErrorLine, useAction, useHeld, useMessages } from "@earendil-works/pi-roam/v1/web";
import { type DreamRun, type MemoryChange, PERSONAL } from "../contract.ts";
import { Few } from "../door/fold.tsx";
import { type DreamNote, DreamNotes } from "../dream/contract.ts";
import { type AnyHeld, dreamsFailed, dreamsIdle, IDLE_DREAMS, keptSince, useSettings } from "./data.ts";
import { useChanges } from "./memory.tsx";
import { messages } from "./messages.ts";
import { Part } from "./parts.tsx";
import styles from "./view.module.css";

const NOTES = ["notes"] as const;
const SHOWN = 20;

export function DreamPart({
	held,
	id,
	paused,
	workspace,
}: {
	readonly held: AnyHeld;
	readonly id: string;
	readonly paused: boolean;
	readonly workspace: WorkspaceId;
}) {
	const { t } = useMessages(messages);
	const action = useAction(held);
	const on = useSettings(workspace)?.dream.on === true;
	const { open, runs } = held.data.dreams;
	const changes = useChanges(held, action, runs.length > 0);
	const { rev } = held.data.memory;
	const idle = changes !== undefined && dreamsIdle(runs, changes, rev);
	const dream = held.can.edit?.dreamNow;
	const left = useHeld(DreamNotes, { workspace, thing: id as ThingId }, NOTES);
	const notes = left.kind === "ready" ? left.held.data.notes : [];
	const noteOf = (run: DreamRun) => notes.find((note) => note.id === run.id);
	const rows = [
		...runs.map((run) => ({
			at: run.at,
			key: run.id,
			lines: [readLine(run), ...(changes === undefined ? [] : cameOf(run, changes, rev)), ...leftOf(noteOf(run))],
		})),
		...notes
			.filter(({ unread }) => unread > 0)
			.map(({ id: key, at, unread }) => ({ at, key, lines: [t("dreamUnread", unread)] })),
	]
		.sort((a, b) => b.at - a.at)
		.slice(0, SHOWN);

	function readLine({ sessions, tokens, error }: DreamRun): string {
		if (error === PERSONAL) return t("dreamPersonal");
		const read = t("dreamRun", sessions.length, tokens);
		if (error !== "") return sessions.length === 0 ? t("dreamFailed", error) : `${t("dreamFailed", error)} · ${read}`;
		return sessions.length === 0 ? t("dreamNoNews") : read;
	}

	/** What a run that went well did to the memory. */
	function cameOf({ id: run, at, tokens, error }: DreamRun, all: readonly MemoryChange[], revNow: number): string[] {
		// Without tokens no model was asked.
		if (error !== "" || tokens === 0) return [];
		const change = all.find((one) => one.id === run);
		if (change === undefined) return [t(at >= keptSince(all, revNow) ? "dreamSame" : "dreamUnknown")];
		const before = new Set(change.removed.map((entry) => entry.id));
		const changed = change.added.filter((entry) => before.has(entry.id)).length;
		const counts = [
			[change.added.length - changed, "dreamAdded"],
			[changed, "dreamChanged"],
			[change.removed.length - changed, "dreamRemoved"],
		] as const;
		const parts = counts.filter(([n]) => n > 0).map(([n, what]) => t(what, n));
		if (parts.length === 0) return [t("forgotten")];
		return [[...parts, ...(change.undone ? [t("dreamUndone")] : [])].join(", ")];
	}

	function leftOf(note: DreamNote | undefined): string[] {
		if (note === undefined) return [];
		return [
			...(note.later > 0 ? [t("dreamLater", note.later)] : []),
			...(note.shut > 0 ? [t("dreamShut", note.shut)] : []),
			...(note.cut > 0 ? [t("dreamCut", note.cut)] : []),
		];
	}

	return (
		<Part
			actions={
				dream === undefined || paused ? null : (
					<Button
						disabled={open !== null}
						hierarchy="secondary"
						onClick={() => void action.run((ctx) => dream(ctx))}
						pending={action.pending}
					>
						{t("dream")}
					</Button>
				)
			}
			line={t("dreamModeLine")}
			title={t("dreamMode")}
		>
			{open === null ? null : <p>{t("dreaming", open.sessions.length)}</p>}
			{open === null && rows.length === 0 ? <p>{t("noDream")}</p> : null}
			{open === null && dreamsFailed(runs) ? <p>{t("dreamsFailed", IDLE_DREAMS)}</p> : null}
			{idle ? (
				<p>
					{t("dreamsIdle", IDLE_DREAMS)}
					{on ? ` ${t("dreamsIdleOff")}` : ""}
				</p>
			) : null}
			<Few always>
				{rows.map(({ at, key, lines }) => (
					<li className={styles.entry} data-dream={key} key={key}>
						<div className={styles.words}>
							<p className={styles.quiet}>{t("when", at)}</p>
							{lines.map((line) => (
								<p className={styles.text} key={line}>
									{line}
								</p>
							))}
						</div>
					</li>
				))}
			</Few>
			{action.error === undefined ? null : <ErrorLine text={action.error} />}
		</Part>
	);
}
