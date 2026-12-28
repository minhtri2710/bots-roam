// A request answered in a sheet over what the reader is at, with Pi's own form: they don't leave the chat for it. And the
// form that sends a job back.

import { ControlAndLabel, TextArea } from "@earendil-works/elanor-react";
import type { EpochMs, RequestId } from "@earendil-works/pi-roam/v1";
import { RequestSheet, SheetFrame, useMessages, useRequest, useSheet } from "@earendil-works/pi-roam/v1/web";
import { type ReactNode, type RefObject, useEffect, useRef, useState } from "react";
import type { Ask, Job } from "../contract.ts";
import { messages } from "./messages.ts";
import { InboxLink, UnnamedLink } from "./parts.tsx";
import { BackForm } from "./sendback.tsx";
import styles from "./view.module.css";
import { useRequests } from "./waiting.tsx";

/**
 * `sheet` belongs above the list that calls `open` or `back`: a row goes once its request is answered, and may go while a
 * note is being written. `at`: what stays then, and takes the focus. `jobs`: those the reader sees here now.
 */
export function useOver<E extends HTMLElement = HTMLDivElement>(
	jobs: readonly Job[],
): {
	open: (request: RequestId) => void;
	back: (job: Job) => void;
	sheet: ReactNode;
	at: RefObject<E | null>;
} {
	const [picked, setPicked] = useState<RequestId | { readonly job: string; readonly reportedAt: EpochMs }>();
	const sheet = useSheet();
	const at = useRef<E>(null);
	const hasAnswered = useRef(false);
	const isOpen = picked !== undefined && sheet.isOpen("over");
	useEffect(() => {
		if (!isOpen) return;
		hasAnswered.current = false;
		return () =>
			// After the frame gave the focus back: to the row, or, where that is gone, to something behind the page's sheet.
			queueMicrotask(() => {
				if (hasAnswered.current || !document.activeElement?.matches("[data-ask], [data-back]"))
					at.current?.focus({ preventScroll: true });
			});
	}, [isOpen]);
	return {
		at,
		open: (request) => {
			setPicked(request);
			sheet.open("over");
		},
		back: ({ id, changedAt }) => {
			setPicked({ job: id, reportedAt: changedAt });
			sheet.open("over");
		},
		sheet: !isOpen ? null : typeof picked === "string" ? (
			<Over hasAnswered={hasAnswered} key={picked} onClose={sheet.close} request={picked} />
		) : (
			<BackForm
				{...picked}
				onClose={sheet.close}
				onSent={() => {
					hasAnswered.current = true;
					sheet.close();
				}}
				title={jobs.find(({ id }) => id === picked.job)?.title}
			/>
		),
	};
}

type OverProps = {
	readonly request: RequestId;
	readonly hasAnswered: RefObject<boolean>;
	readonly onClose: () => void;
};

/** Once its session got a calendar's mark it stays without its words, also when it leaves the list; the reader's own stay. */
function Over(props: OverProps) {
	const { t } = useMessages(messages);
	const now = useRequests().find(({ request }) => request === props.request);
	const [unnamed, setUnnamed] = useState<Ask>();
	const [typed, setTyped] = useState("");
	if (now?.named === false && unnamed === undefined) setUnnamed(now);
	if (unnamed === undefined) return <Named {...props} onTyped={setTyped} />;
	return (
		<SheetFrame onClose={props.onClose} title={t("needsYou")}>
			{typed.trim() === "" ? null : (
				<>
					<p className={styles.text}>{t("typedStays")}</p>
					<ControlAndLabel label={t("typed")}>
						<TextArea readOnly rows={4} value={typed} />
					</ControlAndLabel>
				</>
			)}
			<UnnamedLink ask={unnamed} />
		</SheetFrame>
	);
}

/** `onTyped`: Pi's form and those of plugins keep what is being written to themselves. */
function Named({ request, hasAnswered, onClose, onTyped }: OverProps & { readonly onTyped: (text: string) => void }) {
	const { t } = useMessages(messages);
	const state = useRequest(request);
	const { view, shown } = state;
	const hasReplied = view && (view.youAnswered || view.youDeclined === true);
	const wasOpen = useRef(false);
	useEffect(() => {
		if (hasReplied === false) wasOpen.current = true;
		else if (hasReplied && wasOpen.current) {
			hasAnswered.current = true;
			onClose();
		}
	}, [hasReplied, hasAnswered, onClose]);
	const session = shown?.available ? shown.conversation?.session : undefined;
	return (
		<SheetFrame onClose={onClose} title={t("needsYou")}>
			<div
				className={styles.asIs}
				onInput={({ target }) => {
					if (target instanceof HTMLTextAreaElement) onTyped(target.value);
				}}
			>
				<RequestSheet state={state} />
			</div>
			{shown === undefined || session === undefined ? null : (
				<InboxLink place={shown.workspace} session={session}>
					{t("openAsking")}
				</InboxLink>
			)}
		</SheetFrame>
	);
}
