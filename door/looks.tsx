// What a coordinator looks at by itself: when, what woke it, what is broken, and the projects it leaves alone.
import { Button } from "@earendil-works/elanor-react";
import { ErrorLine, useAction, useMessages, useThing } from "@earendil-works/pi-roam/v1/web";
import { CoordinatorKind } from "../contract.ts";
import { useSettings } from "../view/data.ts";
import { Waiting } from "../view/parts.tsx";
import view from "../view/view.module.css";
import type { Talk } from "./contract.ts";
import { messages } from "./messages.ts";
import { Fold } from "./sheet.tsx";

const LOOKS = ["looks"] as const;

export function LooksPart({ talk }: { readonly talk: Talk }) {
	const { t } = useMessages(messages);
	const hold = useThing(CoordinatorKind, talk.place, talk.coordinator, LOOKS);
	const settings = useSettings(talk.place)?.looks;
	const held = hold.kind === "ready" ? hold.held : undefined;
	const action = useAction(held);
	if (hold.kind !== "ready")
		return (
			<Fold title={t("looks")}>
				<Waiting hold={hold} />
			</Fold>
		);
	const { next, wakes, held: waiting, projects } = hold.held.data.looks;
	const mute = hold.held.can.edit?.mute;
	const broken = projects.filter((one) => one.broken !== "").length;
	return (
		<Fold note={broken === 0 ? undefined : t("looksBroken", broken)} title={t("looks")}>
			{settings?.on === false ? <p>{t("looksOff")}</p> : null}
			{settings?.on === false || next === null ? null : <p>{t("looksNext", next)}</p>}
			<p>{settings === undefined ? t("wakesOnly", wakes) : t("wakes", wakes, settings.wakesPerDay)}</p>
			{waiting === 0 ? null : <p>{t("held", waiting)}</p>}
			{projects.length === 0 ? <p className={view.quiet}>{t("noLooks")}</p> : null}
			<ul className={view.list}>
				{projects.map(({ project, name, last, broken: why, muted }) => (
					<li className={view.entry} key={project}>
						<div className={view.words}>
							<p className={view.text}>{name}</p>
							<p className={view.quiet}>{last === null ? t("lookNever") : t("lookLast", last)}</p>
							{why === "" ? null : <p className={view.stale}>{t("lookBroken", why)}</p>}
							{muted ? <p className={view.quiet}>{t("muted")}</p> : null}
						</div>
						{mute === undefined ? null : (
							<Button
								aria-label={t(muted ? "unmuteProject" : "muteProject", name)}
								disabled={action.pending}
								hierarchy="tertiary"
								onClick={() => void action.run((ctx) => mute({ project, muted: !muted }, ctx))}
							>
								{t(muted ? "unmute" : "mute")}
							</Button>
						)}
					</li>
				))}
			</ul>
			{action.error === undefined ? null : <ErrorLine text={action.error} />}
		</Fold>
	);
}
