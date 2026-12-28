// The calendar on a coordinator's page, for Pi's owners alone. The link typed here goes to the server and is never read back.
import { Button, ControlAndLabel, Input } from "@earendil-works/elanor-react";
import {
	ConfirmSheet,
	ErrorLine,
	type Held,
	SheetFrame,
	useAction,
	useHeld,
	useMe,
	useMessages,
	useSheet,
} from "@earendil-works/pi-roam/v1/web";
import { useState } from "react";
import type { CoordinatorId } from "../contract.ts";
import { Part } from "../view/parts.tsx";
import styles from "../view/view.module.css";
import { CalendarLink } from "./contract.ts";
import { messages } from "./messages.ts";

const READ = ["link", "works"] as const;
const HELP = "https://support.google.com/calendar/answer/37648";

export function CalendarPart({ coordinator }: { readonly coordinator: CoordinatorId }) {
	const hold = useHeld(CalendarLink, { coordinator }, READ);
	if (hold.kind === "failed") return <ErrorLine text={hold.error} />;
	return hold.kind === "ready" ? <OwnersPart held={hold.held} /> : null;
}

function OwnersPart({ held }: { readonly held: Held<typeof CalendarLink, typeof READ> }) {
	const { t } = useMessages(messages);
	const sheet = useSheet();
	const action = useAction(held);
	const me = useMe();
	const { link, works } = held.data;
	const { connect, test, remove } = held.plain;
	const { at = null, problem = null, missed = 0, whys = [] } = link?.status ?? {};
	const name = t(link === null ? "connect" : "replace");
	return (
		<Part line={t("line")} title={t("calendar")}>
			{works ? null : <p>{t("noTemporal")}</p>}
			{link === null ? <p>{t("off")}</p> : null}
			{problem === null ? null : <p className={styles.stale}>{t(problem)}</p>}
			{at !== null ? <p>{t(problem === null ? "works" : "stale", at)}</p> : null}
			{link !== null && at === null && problem === null ? <p>{t("notYet")}</p> : null}
			{missed === 0 ? null : (
				<p className={styles.stale}>{[t("missed", missed), ...whys.map((why) => t(why))].join(" ")}</p>
			)}
			{link === null || (me?.kind === "person" && link.person === me.person) ? null : <p>{t("other")}</p>}
			{action.error === undefined || sheet.isOpen("link") ? null : <ErrorLine text={action.error} />}
			<div className={styles.presets}>
				<span className={styles.quiet}>
					{t("reads")} {t("jobs")}
				</span>
				<Button disabled={!works || action.pending} hierarchy="secondary" onClick={() => sheet.open("link")}>
					{name}
				</Button>
				{link === null ? null : (
					<>
						<Button
							disabled={!works || action.pending}
							hierarchy="secondary"
							onClick={() => void action.run((ctx) => test({}, ctx))}
						>
							{t("test")}
						</Button>
						<Button disabled={action.pending} hierarchy="tertiary" onClick={() => sheet.open("remove")}>
							{t("remove")}
						</Button>
					</>
				)}
			</div>
			{sheet.isOpen("link") ? (
				<LinkForm
					action={action}
					name={name}
					onClose={sheet.close}
					onSave={async (link) => {
						const done = await action.run((ctx) => connect({ link }, ctx));
						if (done.kind === "done") sheet.close();
					}}
				/>
			) : null}
			{sheet.isOpen("remove") ? (
				<ConfirmSheet
					act={t("remove")}
					onClose={sheet.close}
					onConfirm={(ctx) => remove({}, ctx)}
					text={t("removeText")}
					title={t("removeTitle")}
				/>
			) : null}
		</Part>
	);
}

function LinkForm({
	name,
	action,
	onSave,
	onClose,
}: {
	readonly name: string;
	readonly action: { readonly pending: boolean; readonly error: string | undefined };
	readonly onSave: (link: string) => void;
	readonly onClose: () => void;
}) {
	const { t } = useMessages(messages);
	const [link, setLink] = useState("");
	return (
		<SheetFrame onClose={onClose} title={name}>
			<form
				className={styles.form}
				onSubmit={(event) => {
					event.preventDefault();
					onSave(link);
				}}
			>
				<p>
					{t("where")}{" "}
					<a className={styles.link} href={HELP} rel="noreferrer" target="_blank">
						{t("help")}
					</a>
				</p>
				<ControlAndLabel description={t("linkHint")} label={t("link")}>
					<Input autoComplete="off" onValueChange={setLink} required type="password" value={link} />
				</ControlAndLabel>
				<p>{t("key")}</p>
				<p className={styles.quiet}>{t("reset")}</p>
				{action.error === undefined ? null : <ErrorLine text={action.error} />}
				<div className={styles.ends}>
					<Button disabled={action.pending} hierarchy="tertiary" onClick={onClose} type="button">
						{t("cancel")}
					</Button>
					<Button hierarchy="primary" pending={action.pending} type="submit">
						{name}
					</Button>
				</div>
			</form>
		</SheetFrame>
	);
}
