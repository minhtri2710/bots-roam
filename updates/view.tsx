// The form of a coordinator's question whose yes also allows updates of plugins.
import type { Static } from "@earendil-works/pi-roam/v1";
import { type RequestFormProps, useMessages } from "@earendil-works/pi-roam/v1/web";
import { AnswerForm } from "../looks/ask.tsx";
import { messages as looksMessages } from "../looks/messages.ts";
import { written } from "../src/words.ts";
import { Fact } from "../view/jobs.tsx";
import styles from "../view/view.module.css";
import { LEAVE_MS, type UpdateRequest } from "./contract.ts";
import { messages } from "./messages.ts";

type UpdateProps = RequestFormProps<Static<typeof UpdateRequest.input>, Static<typeof UpdateRequest.answer>>;

export function UpdateAskForm(form: UpdateProps) {
	const { t } = useMessages(messages);
	const { t: tLooks } = useMessages(looksMessages);
	const { choices, matter, updates, what, why, yes } = form.input;
	return (
		<AnswerForm choices={choices ?? []} declines={tLooks("dismiss")} form={form} line={t("nothing")}>
			<section className={styles.says} data-allows-updates="">
				<h3 className={styles.newName}>{t("title")}</h3>
				<p>{t("allows", yes, LEAVE_MS / 3_600_000)}</p>
				{updates.map(({ source, label, plugins, adds, drops, from, to }) => (
					<dl className={styles.facts} key={source}>
						<Fact name={t("plugins")} text={written(plugins.join(", "))} />
						{adds.length === 0 ? null : <Fact name={t("adds")} text={written(adds.join(", "))} />}
						{drops.length === 0 ? null : <Fact name={t("drops")} text={written(drops.join(", "))} />}
						<Fact name={t("source")} text={written(label)} />
						<Fact name={t("from")} text={from} />
						<Fact name={t("to")} text={to} />
					</dl>
				))}
				<p>{t("same")}</p>
			</section>
			<dl className={styles.facts}>
				<Fact name={t("said")} text={written(what)} />
				<Fact name={tLooks("why")} text={written(why)} />
				<Fact name={tLooks("matter")} text={written(matter)} />
			</dl>
		</AnswerForm>
	);
}
