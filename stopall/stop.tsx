// "Stop all work": the button beside what runs, and once it was pressed what still ends, what it left alone, and Go on. Only an
// owner of this Pi is given `StopAll`; for anyone else nothing is here.
import { Button } from "@earendil-works/elanor-react";
import type { SessionId } from "@earendil-works/pi-roam/v1";
import { CodingApp } from "@earendil-works/pi-roam/v1/coding";
import {
	ConfirmSheet,
	ErrorLine,
	useAction,
	useHeld,
	useLinks,
	useMessages,
	useSheet,
} from "@earendil-works/pi-roam/v1/web";
import type { ReactNode } from "react";
import door from "../door/door.module.css";
import { Few, Late } from "../door/fold.tsx";
import view from "../view/view.module.css";
import { StopAll, type StopShown } from "./contract.ts";
import { messages } from "./messages.ts";

const NOW = ["now"] as const;

/** What "Stop all work" did, and Go on; nothing before it was pressed. */
export function StoppedPart() {
	const { t } = useMessages(messages);
	const hold = useHeld(StopAll, {}, NOW);
	const held = hold.kind === "ready" ? hold.held : undefined;
	const action = useAction(held);
	if (hold.kind === "loading") return <Late />;
	if (hold.kind === "failed") return <ErrorLine text={hold.error} />;
	const now = held?.data.now ?? null;
	if (held === undefined || now === null) return null;
	return (
		<section aria-label={t("stopAll")} className={`${door.block} ${door.stopped}`} data-stopped="">
			<Stopped now={now}>
				{now.lifted ? null : (
					<div className={view.jobActs}>
						<Button disabled={action.pending} onClick={() => void action.run((ctx) => held.plain.goOn(ctx))}>
							{t("goOn")}
						</Button>
					</div>
				)}
				{action.error === undefined ? null : <ErrorLine text={action.error} />}
			</Stopped>
		</section>
	);
}

/** Not there while all work is stopped. `keepsRoom`: its room stays then, so that it never comes back under a press. */
export function StopButton({ keepsRoom = false }: { readonly keepsRoom?: boolean }) {
	const { t } = useMessages(messages);
	const hold = useHeld(StopAll, {}, NOW);
	const held = hold.kind === "ready" ? hold.held : undefined;
	const sheet = useSheet();
	if (held === undefined) return null;
	const { now } = held.data;
	return (
		<>
			{now === null || now.lifted ? (
				<span className={door.stop} data-stop-all="">
					<Button density="compact" hierarchy="tertiary" onClick={() => sheet.open("stop")}>
						{t("stopAll")}
					</Button>
				</span>
			) : keepsRoom ? (
				<span className={`${door.stop} ${door.room}`}>
					<Button density="compact" disabled hierarchy="tertiary">
						{t("stopAll")}
					</Button>
				</span>
			) : null}
			{sheet.isOpen("stop") ? (
				<ConfirmSheet
					act={t("stopAll")}
					onClose={sheet.close}
					onConfirm={(ctx) => held.plain.stop(ctx)}
					text={`${t("text")} ${t("apart")}`}
					title={t("title")}
				/>
			) : null}
		</>
	);
}

/** `children`, Go on, come before the lists: below them a phone would cut it off. */
function Stopped({ now, children }: { readonly now: StopShown; readonly children: ReactNode }) {
	const { t } = useMessages(messages);
	const { ending, others, atWork, terminals } = now;
	return (
		<>
			<h3 className={view.sideTitle}>{t("stopped", now.at)}</h3>
			{children}
			<p className={view.quiet}>{now.lifted ? t("lifted") : t("paused", now.paused)}</p>
			{now.ended ? <p>{t("ended")}</p> : null}
			{!now.ended && ending.length + now.uses.length === 0 ? <p>{t("looking")}</p> : null}
			<Jobs jobs={ending} title={t("ending")} />
			{now.uses.map((use) => (
				<p key={use}>{t("using", use)}</p>
			))}
			{now.lifted ? null : (
				<>
					<h3 className={view.sideTitle}>{t("notStopped")}</h3>
					<Jobs jobs={others} title={t("others")} />
					<Sessions sessions={atWork} title={t("atWork")} />
					<Sessions sessions={terminals} title={t("terminals")} />
					{now.terminalsAre === "unknown" ? <p>{t("unknownTerminals")}</p> : null}
					<p className={view.quiet}>{t("apart")}</p>
					<p className={view.quiet}>{t("background")}</p>
				</>
			)}
		</>
	);
}

function Jobs({ title, jobs }: { readonly title: string; readonly jobs: StopShown["ending"] }) {
	const { t } = useMessages(messages);
	if (jobs.length === 0) return null;
	return (
		<section aria-label={title} className={door.block}>
			<p className={view.label}>{title}</p>
			<Few always>
				{jobs.map(({ job, title: name, projectName, left }) => (
					<li key={job}>
						<p className={view.text}>
							{name} <span className={view.quiet}>{projectName}</span>
						</p>
						{left === "" ? null : <p className={view.quiet}>{t("left", left)}</p>}
					</li>
				))}
			</Few>
		</section>
	);
}

function Sessions({
	title,
	sessions,
}: {
	readonly title: string;
	readonly sessions: readonly { readonly session: SessionId; readonly name: string }[];
}) {
	const links = useLinks();
	if (sessions.length === 0) return null;
	return (
		<section aria-label={title} className={door.block}>
			<p className={view.label}>{title}</p>
			<Few always>
				{sessions.map(({ session, name }) => (
					<li key={session}>
						<a
							className={view.link}
							href={links.href({ kind: "workspace", workspace: session }, { kind: "app", app: CodingApp })}
						>
							{name}
						</a>
					</li>
				))}
			</Few>
		</section>
	);
}
