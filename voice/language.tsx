// The spoken language, beside the microphone: the setting that counts there, for who may change it.
import { idOf, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import {
	ErrorLine,
	useAction,
	useMessages,
	useNames,
	useThing,
	useThings,
	useWorkspace,
} from "@earendil-works/pi-roam/v1/web";
import { messages } from "../chat/messages.ts";
import { LANGUAGES, SettingsKind } from "../contract.ts";
import { Choices } from "../view/parts.tsx";
import view from "../view/view.module.css";
import styles from "./voice.module.css";

const READ = ["settings"] as const;
const INFO = ["info"] as const;

export function SpokenLanguage({ at }: { readonly at: WorkspaceId }) {
	const { t } = useMessages(messages);
	const names = useNames();
	const things = useThings(at, { kind: SettingsKind });
	const row = things.kind === "ready" ? things.rows.findLast(({ hidden }) => !hidden) : undefined;
	// Held where they live: what the reader may do there counts.
	const home = row === undefined ? undefined : (row.from ?? at);
	const hold = useThing(SettingsKind, home ?? at, row && idOf(SettingsKind, row), READ);
	const held = hold.kind === "ready" ? hold.held : undefined;
	const action = useAction(held);
	const set = held?.can.edit?.set;
	const place = useWorkspace(set && home, INFO);
	if (held === undefined || set === undefined || place.kind !== "ready") return null;
	const { language } = held.data.settings.voice;
	const { kind, name } = place.held.data.info;
	return (
		<>
			<Choices
				label={t("spokenLanguage")}
				name={(one) => t(one)}
				onPick={(one) => {
					if (one !== language && !action.pending)
						void action.run((ctx) => set({ voice: { language: one } }, ctx));
				}}
				options={LANGUAGES}
				value={language}
			>
				{(one) => <span className={view.choiceText}>{t(one)}</span>}
			</Choices>
			<p className={styles.quiet}>{t("languageFor", names.place(kind, name))}</p>
			{action.error === undefined ? null : <ErrorLine text={action.error} />}
		</>
	);
}
