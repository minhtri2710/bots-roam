// What a coordinator waits for, on its page: each with its deadline, and Cancel for who may edit the coordinator.
import { Button } from "@earendil-works/elanor-react";
import { ErrorLine, useAction, useMessages } from "@earendil-works/pi-roam/v1/web";
import { Few } from "../door/fold.tsx";
import type { CoordinatorHeld } from "../view/data.ts";
import { Part, type Unready, Waiting } from "../view/parts.tsx";
import styles from "../view/view.module.css";
import type { Wait } from "./contract.ts";
import { messages } from "./messages.ts";

export function WaitsPart({
	held,
	hold,
	paused,
}: {
	readonly held: CoordinatorHeld;
	readonly hold:
		| Unready
		| { readonly kind: "ready"; readonly held: { readonly data: { readonly waits: readonly Wait[] } } };
	readonly paused: boolean;
}) {
	const { t } = useMessages(messages);
	const action = useAction(held);
	const cancel = held.can.edit?.cancelWait;
	const waits = hold.kind === "ready" ? hold.held.data.waits : [];
	return (
		<Part line={t("line")} title={t("waits")}>
			{hold.kind !== "ready" ? <Waiting hold={hold} /> : waits.length === 0 ? <p>{t("none")}</p> : null}
			{paused && waits.length > 0 ? <p className={styles.quiet}>{t("held")}</p> : null}
			<Few>
				{waits.map(({ id, what, ref, title, projectName, state, until, broken }) => {
					const said = what === "job" ? t("job") : t(what === "run" ? "run" : "pull", ref);
					return (
						<li className={styles.entry} data-bot-wait={id} key={id}>
							<div className={styles.words}>
								<p className={styles.text}>{title === "" ? said : `${said}: “${title}”`}</p>
								<p className={styles.quiet}>
									{projectName} · {t("until", until)}
								</p>
								{state === "open" ? null : <p>{t(state)}</p>}
								{broken === "" ? null : <p className={styles.stale}>{t("broken", broken)}</p>}
							</div>
							{cancel === undefined ? null : (
								<Button
									aria-label={t("cancelOne", title || said)}
									disabled={action.pending}
									hierarchy="tertiary"
									onClick={() => void action.run((ctx) => cancel({ wait: id }, ctx))}
								>
									{t("cancel")}
								</Button>
							)}
						</li>
					);
				})}
			</Few>
			{action.error === undefined ? null : <ErrorLine text={action.error} />}
		</Part>
	);
}
