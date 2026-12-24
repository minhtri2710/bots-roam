// The settings of a place: the pause of every bot, Dream Mode and the archiving of idle sessions; all off at first.
import type { Context, Static } from "@earendil-works/pi-roam/v1";
import {
	ErrorLine,
	type MakeProps,
	PickRow,
	RowHeading,
	RowList,
	RowNote,
	SwitchRow,
	type ThingSettingsProps,
	useAction,
	useMakeState,
	useMessages,
	useOverriddenStart,
} from "@earendil-works/pi-roam/v1/web";
import { ModelPicker, useSessionModels } from "@earendil-works/pi-roam/v1/web/providers";
import { FIRST_SETTINGS, type Settings as SettingsData, type SettingsEdit, SettingsKind } from "../contract.ts";
import { messages } from "./messages.ts";

export const SETTINGS_READ = ["settings"] as const;
type Props = ThingSettingsProps<typeof SettingsKind, typeof SETTINGS_READ>;

const EVERY = [6, 12, 24, 72, 168];
const IDLE = [24, 72, 168, 336, 720];
const TOKENS = [20_000, 50_000, 100_000, 200_000];
const withNow = (offered: readonly number[], now: number) =>
	[...new Set([...offered, now])].sort((a, b) => a - b).map(String);

export function Settings({ held, readOnly, workspace }: Props) {
	const { t } = useMessages(messages);
	const action = useAction(held);
	const models = useSessionModels(workspace, "new");
	const { paused, dream, archive } = held.data.settings;
	const set = readOnly ? undefined : held.can.edit?.set;
	const save = set && ((next: Static<typeof SettingsEdit>) => void action.run((ctx: Context) => set(next, ctx)));
	return (
		<>
			<RowList>
				<SwitchRow
					checked={paused}
					description={t("settingsPausedLine")}
					disabled={action.pending}
					label={t("settingsPaused")}
					{...(save && { onChange: (on: boolean) => save({ paused: on }) })}
				/>
			</RowList>
			<RowHeading>{t("dreamMode")}</RowHeading>
			<RowList>
				<SwitchRow
					checked={dream.on}
					description={t("dreamModeLine")}
					disabled={action.pending}
					label={t("dreamMode")}
					{...(save && { onChange: (on: boolean) => save({ dream: { on } }) })}
				/>
				<PickRow
					label={t("every")}
					options={withNow(EVERY, dream.everyHours).map((value) => ({ value, label: t("hours", Number(value)) }))}
					value={String(dream.everyHours)}
					{...(save && { onPick: (value: string) => save({ dream: { everyHours: Number(value) } }) })}
				/>
				<PickRow
					label={t("tokens")}
					options={withNow(TOKENS, dream.maxTokens).map((value) => ({
						value,
						label: t("tokenCount", Number(value)),
					}))}
					value={String(dream.maxTokens)}
					{...(save && { onPick: (value: string) => save({ dream: { maxTokens: Number(value) } }) })}
				/>
				<SwitchRow
					checked={dream.model === null}
					description={t("defaultModelLine")}
					disabled={action.pending || dream.model === null}
					label={t("defaultModel")}
					{...(save && { onChange: () => save({ dream: { model: null } }) })}
				/>
				<ModelPicker
					models={models.kind === "ready" ? models.rows : undefined}
					value={dream.model}
					variant="rows"
					{...(save && {
						onChange: (model: SettingsData["dream"]["model"]) => save({ dream: { model } }),
					})}
				/>
			</RowList>
			<RowHeading>{t("archive")}</RowHeading>
			<RowList>
				<SwitchRow
					checked={archive.on}
					description={t("archiveLine")}
					disabled={action.pending}
					label={t("archive")}
					{...(save && { onChange: (on: boolean) => save({ archive: { on } }) })}
				/>
				<PickRow
					label={t("idleFor")}
					options={withNow(IDLE, archive.idleHours).map((value) => ({ value, label: t("hours", Number(value)) }))}
					value={String(archive.idleHours)}
					{...(save && { onPick: (value: string) => save({ archive: { idleHours: Number(value) } }) })}
				/>
			</RowList>
			{action.error === undefined ? null : <ErrorLine text={action.error} />}
		</>
	);
}

type MakeFormProps = MakeProps<{ settings?: SettingsData }>;

/** Override here: a copy of the settings it replaces. */
export function MakeSettings({ overrides, ...props }: MakeFormProps) {
	return overrides === undefined ? (
		<MakeForm {...props} start={FIRST_SETTINGS} />
	) : (
		<MakeCopy {...props} from={overrides} />
	);
}

function MakeCopy({ from, ...props }: MakeFormProps & { from: NonNullable<MakeFormProps["overrides"]> }) {
	const { start } = useOverriddenStart(
		SettingsKind,
		props.workspace,
		from,
		SETTINGS_READ,
		({ settings }) => settings,
		FIRST_SETTINGS,
	);
	return start === undefined ? null : <MakeForm {...props} start={start} />;
}

function MakeForm({ onState, start }: MakeFormProps & { start: SettingsData }) {
	const { t } = useMessages(messages);
	useMakeState(onState, () => ({ kind: "ready", input: { settings: start } }), [start]);
	return <RowNote>{t("makeSettings")}</RowNote>;
}
