// Small parts the app's screens share.
import type { RequestId, SessionId, WorkspaceId } from "@earendil-works/pi-roam/v1";
import { CodingApp } from "@earendil-works/pi-roam/v1/coding";
import { ErrorLine, NotAvailable, useLinks, useMessages } from "@earendil-works/pi-roam/v1/web";
import { markOf, type RowStatus, reasonOf, SessionMark } from "@earendil-works/pi-roam/v1/web/sessions";
import { type ReactNode, useContext } from "react";
import type { Ask, SpecialRole } from "../contract.ts";
import { Beside, Fold } from "../door/fold.tsx";
import { stateOf, useStopping } from "./data.ts";
import { messages } from "./messages.ts";
import { RoleIcon } from "./role-icon.tsx";
import styles from "./view.module.css";
import { useWaiting } from "./waiting.tsx";

export type Unready =
	| { readonly kind: "loading" }
	| { readonly kind: "unavailable" }
	| { readonly kind: "failed"; readonly error: string };

/** What stands where a hold isn't ready. */
export function Waiting({ hold }: { readonly hold: Unready }) {
	const { t } = useMessages(messages);
	if (hold.kind === "loading") return <p className={styles.quiet}>{t("loading")}</p>;
	return hold.kind === "failed" ? <ErrorLine text={hold.error} /> : <NotAvailable />;
}

/** Why a form was not saved. `changed`: what it edits is no longer as it was when the form opened. */
export function SaveError({ error, changed }: { readonly error: string | undefined; readonly changed: boolean }) {
	const { t } = useMessages(messages);
	return error === undefined ? null : <ErrorLine text={changed ? t("changedMeanwhile") : error} />;
}

export function Part({
	title,
	line,
	actions,
	children,
}: {
	readonly title: string;
	readonly line?: string;
	readonly actions?: ReactNode;
	readonly children: ReactNode;
}) {
	const beside = useContext(Beside);
	if (beside !== undefined)
		return (
			<Fold actions={actions} starts={beside} title={title}>
				{line === undefined ? null : <p className={styles.quiet}>{line}</p>}
				{children}
			</Fold>
		);
	return (
		<section aria-label={title} className={styles.part}>
			<div className={styles.partHead}>
				<h3 className={styles.partTitle}>{title}</h3>
				{actions}
			</div>
			{line === undefined ? null : <p className={styles.quiet}>{line}</p>}
			{children}
		</section>
	);
}

/** A session: its role's badge or its mark, its name, its role and what it does in words; a link into the coding app. */
export function SessionLink({
	session,
	name,
	status,
	role,
}: {
	readonly session: SessionId;
	readonly name: string;
	readonly status: RowStatus | undefined;
	readonly role?: SpecialRole | undefined;
}) {
	const { t } = useMessages(messages);
	const links = useLinks();
	const waits = useWaiting().has(session);
	const shown = status && waits ? { ...status, attention: "needs-you" as const } : status;
	const stops = useStopping().has(session);
	const state = shown === undefined ? undefined : stops && !waits ? t("stopping") : stateOf(shown, t);
	return (
		<a
			className={styles.session}
			data-bot-session={session}
			href={links.href({ kind: "workspace", workspace: session }, { kind: "app", app: CodingApp })}
		>
			{role === undefined ? null : <RoleIcon color={role.color} icon={role.icon} />}
			<span className={styles.words}>
				<span className={styles.name}>{role?.name ?? name}</span>
				<span className={styles.quiet}>
					{[role === undefined || role.name === name ? undefined : name, state].filter(Boolean).join(" · ")}
				</span>
			</span>
			{shown === undefined ? null : <SessionMark reason={reasonOf(shown)} status={markOf(shown)} />}
		</a>
	);
}

/**
 * To where a request is answered: the session that asks, else the Inbox, with it open if one is named. The Inbox opens at
 * `place`, the request's own, which its reader may see: a guest can't open Pi's root.
 */
export function InboxLink({
	place,
	request,
	session,
	children,
}: {
	readonly place: WorkspaceId;
	readonly request?: RequestId;
	readonly session?: SessionId | undefined;
	readonly children: ReactNode;
}) {
	const links = useLinks();
	const inbox = request === undefined ? ["~inbox"] : ["~inbox", request];
	const href = links.href(
		{ kind: "workspace", workspace: session ?? place },
		{ kind: "app", app: CodingApp, ...(session === undefined && { piece: inbox }) },
	);
	return (
		<a className={styles.link} href={href}>
			{children}
		</a>
	);
}

/** All that is said of a request that shows in its own chat alone, with the way there. */
export function UnnamedLink({ ask }: { readonly ask: Ask }) {
	const { t } = useMessages(messages);
	return (
		<InboxLink place={ask.workspace} request={ask.request} session={ask.session ?? undefined}>
			{t("unnamed")}
		</InboxLink>
	);
}

/** One of a few, each a button showing what it is. */
export function Choices<V extends string>({
	label,
	options,
	value,
	onPick,
	name,
	children,
}: {
	readonly label: string;
	readonly options: readonly V[];
	readonly value: string;
	readonly onPick: (value: V) => void;
	readonly name: (option: V) => string;
	readonly children: (option: V) => ReactNode;
}) {
	return (
		<fieldset className={styles.choices}>
			<legend className={styles.label}>{label}</legend>
			{options.map((option) => (
				<button
					aria-label={name(option)}
					aria-pressed={option === value}
					className={styles.choice}
					key={option}
					onClick={() => onPick(option)}
					title={name(option)}
					type="button"
				>
					{children(option)}
				</button>
			))}
		</fieldset>
	);
}
