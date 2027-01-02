// The settings of a place: the pause of every bot, a coordinator's looks, the reader's own notices, the
// retry of jobs, Dream Mode and the archiving of idle sessions. What runs by itself is off at first.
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
	useLinks,
	useMakeState,
	useMessages,
	useOverriddenStart,
	useWorkspace,
} from "@earendil-works/pi-roam/v1/web";
import { ModelPicker, useSessionModels } from "@earendil-works/pi-roam/v1/web/providers";
import { BriefSettings } from "../brief/settings.tsx";
import { messages as chatMessages } from "../chat/messages.ts";
import {
	BotsApp,
	FIRST_SETTINGS,
	type Settings as SettingsData,
	type SettingsEdit,
	SettingsKind,
} from "../contract.ts";
import { NEWS_TOKENS, NEWS_WAIT_HOURS } from "../dream/contract.ts";
import { NoticeSettings } from "../notices/section.tsx";
import { messages } from "./messages.ts";

export const SETTINGS_READ = ["settings"] as const;
const INFO = ["info"] as const;
type Props = ThingSettingsProps<typeof SettingsKind, typeof SETTINGS_READ>;

const EVERY = [6, 12, 24, 72, 168];
const IDLE = [24, 72, 168, 336, 720];
const TOKENS = [20_000, 50_000, 100_000, 200_000];
const LOOK_EVERY = [5, 15, 30, 60, 180, 1_440];
const WAKES = [1, 3, 6, 12, 24];
const HOURS = Array.from({ length: 24 }, (_none, hour) => ({
	value: String(hour),
	label: `${String(hour).padStart(2, "0")}:00`,
}));
const withNow = (offered: readonly number[], now: number) =>
	[...new Set([...offered, now])].sort((a, b) => a - b).map(String);

export function Settings({ held, readOnly, workspace }: Props) {
	const { t } = useMessages(messages);
	const action = useAction(held);
	const { t: c } = useMessages(chatMessages);
	const links = useLinks();
	const models = useSessionModels(workspace, "new");
	const { paused, looks, retries, quietJobs, freeHand, dream, archive } = held.data.settings;
	// Dream Mode is set in Pi for every bot; other places only switch it off for theirs.
	const place = useWorkspace(workspace, INFO);
	const isPi = place.kind === "ready" && place.held.data.info.parent === null;
	const isAway =
		dream.model !== null &&
		models.kind === "ready" &&
		!models.rows.some(
			({ provider, models: its }) =>
				provider === dream.model?.provider && its.some(({ model }) => model === dream.model?.model),
		);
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
			<RowNote>
				<a href={links.href({ kind: "workspace", workspace }, { kind: "app", app: BotsApp })}>{c("allBots")}</a>.{" "}
				{c("allBotsLine")}
			</RowNote>
			<RowHeading>{t("looks")}</RowHeading>
			<RowList>
				<SwitchRow
					checked={looks.on}
					description={t("looksLine")}
					disabled={action.pending}
					label={t("looks")}
					{...(save && { onChange: (on: boolean) => save({ looks: { on } }) })}
				/>
				{looks.on ? (
					<PickRow
						label={t("looksEvery")}
						options={withNow(LOOK_EVERY, looks.everyMinutes).map((value) => ({
							value,
							label: t("minutes", Number(value)),
						}))}
						value={String(looks.everyMinutes)}
						{...(save && { onPick: (value: string) => save({ looks: { everyMinutes: Number(value) } }) })}
					/>
				) : null}
				<PickRow
					label={t("wakesPerDay")}
					options={withNow(WAKES, looks.wakesPerDay).map((value) => ({ value, label: value }))}
					value={String(looks.wakesPerDay)}
					{...(save && { onPick: (value: string) => save({ looks: { wakesPerDay: Number(value) } }) })}
				/>
				<PickRow
					description={t("quietLine")}
					label={t("quietFrom")}
					options={HOURS}
					value={String(looks.quietFrom)}
					{...(save && { onPick: (value: string) => save({ looks: { quietFrom: Number(value) } }) })}
				/>
				<PickRow
					label={t("quietTo")}
					options={HOURS}
					value={String(looks.quietTo)}
					{...(save && { onPick: (value: string) => save({ looks: { quietTo: Number(value) } }) })}
				/>
			</RowList>
			<BriefSettings workspace={workspace} />
			<NoticeSettings looks={looks} />
			<RowHeading>{t("jobs")}</RowHeading>
			<RowList>
				<SwitchRow
					checked={retries > 0}
					description={t("retryLine")}
					disabled={action.pending}
					label={t("retry")}
					{...(save && { onChange: (on: boolean) => save({ retries: on ? 1 : 0 }) })}
				/>
				<SwitchRow
					checked={quietJobs}
					description={t("quietJobsLine")}
					disabled={action.pending}
					label={t("quietJobs")}
					{...(save && { onChange: (on: boolean) => save({ quietJobs: on }) })}
				/>
			</RowList>
			<RowHeading>{t("coordinators")}</RowHeading>
			<RowList>
				<SwitchRow
					checked={freeHand}
					description={t("freeHandLine")}
					disabled={action.pending}
					label={t("freeHand")}
					{...(save && { onChange: (on: boolean) => save({ freeHand: on }) })}
				/>
			</RowList>
			<RowNote>{t("freeHandNote")}</RowNote>
			<RowHeading>{t("dreamMode")}</RowHeading>
			<RowList>
				<SwitchRow
					checked={dream.on}
					description={t(isPi ? "dreamModeLine" : "dreamHereLine")}
					disabled={action.pending}
					label={t("dreamMode")}
					{...(save && { onChange: (on: boolean) => save({ dream: { on } }) })}
				/>
				{isPi && dream.on ? (
					<PickRow
						description={t("everyLine", NEWS_TOKENS, NEWS_WAIT_HOURS)}
						label={t("every")}
						options={withNow(EVERY, dream.everyHours).map((value) => ({
							value,
							label: t("hours", Number(value)),
						}))}
						value={String(dream.everyHours)}
						{...(save && { onPick: (value: string) => save({ dream: { everyHours: Number(value) } }) })}
					/>
				) : null}
				{isPi ? (
					<>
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
					</>
				) : null}
			</RowList>
			{isPi && isAway ? <ErrorLine text={t("modelAway")} /> : null}
			<RowHeading>{t("archive")}</RowHeading>
			<RowList>
				<SwitchRow
					checked={archive.on}
					description={t("archiveLine")}
					disabled={action.pending}
					label={t("archive")}
					{...(save && { onChange: (on: boolean) => save({ archive: { on } }) })}
				/>
				{archive.on ? (
					<PickRow
						label={t("idleFor")}
						options={withNow(IDLE, archive.idleHours).map((value) => ({
							value,
							label: t("hours", Number(value)),
						}))}
						value={String(archive.idleHours)}
						{...(save && { onPick: (value: string) => save({ archive: { idleHours: Number(value) } }) })}
					/>
				) : null}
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
	// Dream Mode on here means: as in Pi.
	useMakeState(
		onState,
		() => ({ kind: "ready", input: { settings: { ...start, dream: { ...start.dream, on: true } } } }),
		[start],
	);
	return <RowNote>{t("makeSettings")}</RowNote>;
}
