// The brief in the settings, beside the looks: for each coordinator here and below whether and when it comes, why it
// doesn't, and how one would look now.
import type { Static, WorkspaceId } from "@earendil-works/pi-roam/v1";
import {
	ActionRow,
	ErrorLine,
	PickRow,
	RowHeading,
	RowList,
	RowNote,
	SwitchRow,
	useAction,
	useHeld,
	useMessages,
} from "@earendil-works/pi-roam/v1/web";
import { useState } from "react";
import { LANGUAGES } from "../contract.ts";
import { messages } from "../view/messages.ts";
import { type Brief, type BriefEdit, type BriefRow, Briefs, type Language } from "./contract.ts";
import { timeIn, wordsIn } from "./text.ts";
import { BriefView } from "./view.tsx";

const ROWS = ["rows"] as const;
const HALF_HOURS = Array.from({ length: 48 }, (_none, at) => at * 30);
const clock = (minute: number) =>
	[Math.floor(minute / 60), minute % 60].map((part) => String(part).padStart(2, "0")).join(":");
const ownZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;
/** The page's own: what the settings are in, and a brief until another is picked. */
const usePageLanguage = (): Language => (useMessages(messages).t("pageLanguage") === "vi" ? "vi" : "en");

function useBriefs(workspace: WorkspaceId) {
	return useHeld(Briefs, { workspace }, ROWS);
}
type Held = Extract<ReturnType<typeof useBriefs>, { kind: "ready" }>["held"];

export function BriefSettings({ workspace }: { readonly workspace: WorkspaceId }) {
	const hold = useBriefs(workspace);
	const rows = hold.kind === "ready" ? hold.held.data.rows : [];
	const t = wordsIn(usePageLanguage());
	if (hold.kind === "loading") return null;
	return (
		<>
			<RowHeading>{t.title}</RowHeading>
			{hold.kind === "failed" ? <ErrorLine text={hold.error} /> : null}
			{hold.kind === "unavailable" ? <RowNote>{t.ownerOnly}</RowNote> : null}
			{hold.kind !== "ready" ? null : (
				<>
					<RowNote>{rows.length === 0 ? t.nobody : t.line}</RowNote>
					{rows.map((row) => (
						<OneBrief held={hold.held} key={row.coordinator} row={row} />
					))}
				</>
			)}
		</>
	);
}

function OneBrief({ held, row }: { readonly held: Held; readonly row: BriefRow }) {
	const { t: names } = useMessages(messages);
	const action = useAction(held);
	const [shown, setShown] = useState<Brief | "nothing">();
	const { coordinator, name, on, minute, next, last, why, broken } = row;
	const page = usePageLanguage();
	const language = row.language ?? page;
	const zone = row.zone || ownZone();
	const t = wordsIn(page);
	const save = (edit: Omit<Static<typeof BriefEdit>, "coordinator">) =>
		void action.run((ctx) => held.plain.set({ coordinator, zone, language, ...edit }, ctx));
	const show = async () => {
		const said = await action.run((ctx) => held.plain.show({ coordinator, zone, language }, ctx));
		if (said.kind === "done") setShown(said.value ?? "nothing");
	};
	const comes = on && why === "";
	return (
		<>
			<RowList data={{ "data-brief-of": coordinator }}>
				<SwitchRow
					checked={on}
					disabled={action.pending}
					label={t.from(name)}
					// Turned on, it goes by the clock of the device it is turned on at.
					onChange={(next: boolean) => save({ on: next, minute, ...(next && { zone: ownZone() }) })}
				/>
				<PickRow
					description={t.zone(zone)}
					label={t.time}
					onPick={(value: string) => save({ minute: Number(value), zone: ownZone() })}
					options={[...new Set([...HALF_HOURS, minute])]
						.sort((a, b) => a - b)
						.map((value) => ({ value: String(value), label: clock(value) }))}
					value={String(minute)}
				/>
				<PickRow
					label={t.language}
					onPick={(value: Language) => save({ language: value })}
					options={LANGUAGES.map((value) => ({ value, label: names(value) }))}
					value={language}
				/>
				<ActionRow disabled={action.pending} label={t.show} onChoose={() => void show()} />
			</RowList>
			{on && why !== "" ? <RowNote data={{ "data-brief-why": why }}>{t.why[why]}</RowNote> : null}
			{comes && broken !== "" ? <ErrorLine text={t.broken(broken)} /> : null}
			{comes && next !== null && next > Date.now() ? (
				<RowNote>{t.next(timeIn(next, { language: page, zone }))}</RowNote>
			) : null}
			{last === null ? null : <RowNote>{t.last(timeIn(last, { language: page, zone }))}</RowNote>}
			{action.error === undefined ? null : <ErrorLine text={action.error} />}
			{shown === undefined ? null : (
				<div data-brief-shown="">
					{shown === "nothing" ? <RowNote>{t.nothing}</RowNote> : <BriefView brief={shown} />}
				</div>
			)}
		</>
	);
}
