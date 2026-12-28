// The reminder on the page: a notice on every page while there is one, and in the door how long a request may wait.
import { Notice } from "@earendil-works/elanor-react";
import {
	createPortal,
	ErrorLine,
	PickRow,
	RowList,
	useAction,
	useHeld,
	useMessages,
} from "@earendil-works/pi-roam/v1/web";
import { Fold } from "../door/fold.tsx";
import { InboxLink } from "../view/parts.tsx";
import { useRequests } from "../view/waiting.tsx";
import { RemindMe } from "./contract.ts";
import { messages } from "./messages.ts";
import styles from "./remind.module.css";

const DUE_READ = ["requests", "named"] as const;
const HOURS_READ = ["hours"] as const;
const HOURS = [1, 2, 4, 8, 24, 72];
const FEW = 3;

/** Inside `WaitingSessions`: one that was answered, or can't be any more, is not in the reader's Inbox. */
export function ReminderNotice() {
	const { t } = useMessages(messages);
	const hold = useHeld(RemindMe, {}, DUE_READ);
	const held = hold.kind === "ready" ? hold.held : undefined;
	const action = useAction(held);
	const waiting = useRequests();
	const due = waiting.filter(({ request }) => held?.data.requests.includes(request));
	if (held === undefined || due.length === 0) return null;
	const close = () => void action.run((ctx) => held.plain.close({ requests: due.map(({ request }) => request) }, ctx));
	return createPortal(
		<div className={styles.place} data-bot-reminder="">
			<Notice.Root className={styles.notice} defaultOpen live onClose={close} semantic="information">
				<Notice.Icon />
				<Notice.Title>{t("waited", due.length)}</Notice.Title>
				<Notice.Detail>
					{due.slice(-FEW).map(({ request, session, named, description, workspace }) => (
						<div key={request}>
							<InboxLink place={workspace} request={request} session={session ?? undefined}>
								{named && held.data.named.includes(request) ? description : t("unnamed")}
							</InboxLink>
						</div>
					))}
				</Notice.Detail>
				<Notice.Close aria-label={t("close")} />
			</Notice.Root>
		</div>,
		document.body,
	);
}

export function ReminderPart() {
	const { t } = useMessages(messages);
	const hold = useHeld(RemindMe, {}, HOURS_READ);
	const held = hold.kind === "ready" ? hold.held : undefined;
	const action = useAction(held);
	if (hold.kind === "failed") return <ErrorLine text={hold.error} />;
	if (held === undefined) return null;
	const { hours } = held.data;
	const nameOf = (n: number) => (n === 0 ? t("off") : t("hours", n));
	const options = [...new Set([0, ...HOURS, hours])].sort((a, b) => a - b);
	return (
		<Fold title={t("reminder")}>
			<RowList>
				<PickRow
					description={t("line")}
					label={t("after")}
					onPick={(value: string) => void action.run((ctx) => held.plain.set({ hours: Number(value) }, ctx))}
					options={options.map((n) => ({ value: String(n), label: nameOf(n) }))}
					presentation="dropdown"
					value={String(hours)}
				/>
			</RowList>
			{action.error === undefined ? null : <ErrorLine text={action.error} />}
		</Fold>
	);
}
