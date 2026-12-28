// A request answered in a sheet over what the reader is at, with Pi's own form: they don't leave the chat for it. And the
// form that sends a job back.
import type { EpochMs, RequestId } from "@earendil-works/pi-roam/v1";
import { RequestSheet, SheetFrame, useMessages, useRequest, useSheet } from "@earendil-works/pi-roam/v1/web";
import { type ReactNode, type RefObject, useEffect, useRef, useState } from "react";
import type { Job } from "../contract.ts";
import { messages } from "./messages.ts";
import { InboxLink } from "./parts.tsx";
import { BackForm } from "./sendback.tsx";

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
			<Over hasAnswered={hasAnswered} onClose={sheet.close} request={picked} />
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

function Over({
	request,
	hasAnswered,
	onClose,
}: {
	readonly request: RequestId;
	readonly hasAnswered: RefObject<boolean>;
	readonly onClose: () => void;
}) {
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
			<RequestSheet state={state} />
			{shown === undefined || session === undefined ? null : (
				<InboxLink place={shown.workspace} session={session}>
					{t("openAsking")}
				</InboxLink>
			)}
		</SheetFrame>
	);
}
