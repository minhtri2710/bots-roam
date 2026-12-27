// A request answered in a sheet over what the reader is at, with Pi's own form: they don't leave the chat for it.
import type { RequestId } from "@earendil-works/pi-roam/v1";
import { RequestSheet, SheetFrame, useMessages, useRequest, useSheet } from "@earendil-works/pi-roam/v1/web";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { messages } from "./messages.ts";
import { InboxLink } from "./parts.tsx";

/** `sheet` belongs above the list that calls `open`: a row goes once its request is answered. */
export function useOver(): { open: (request: RequestId) => void; sheet: ReactNode } {
	const [picked, setPicked] = useState<RequestId>();
	const sheet = useSheet();
	return {
		open: (request) => {
			setPicked(request);
			sheet.open("over");
		},
		sheet: picked !== undefined && sheet.isOpen("over") ? <Over onClose={sheet.close} request={picked} /> : null,
	};
}

function Over({ request, onClose }: { readonly request: RequestId; readonly onClose: () => void }) {
	const { t } = useMessages(messages);
	const state = useRequest(request);
	const { view, shown } = state;
	const hasReplied = view && (view.youAnswered || view.youDeclined === true);
	const wasOpen = useRef(false);
	useEffect(() => {
		if (hasReplied === false) wasOpen.current = true;
		else if (hasReplied && wasOpen.current) onClose();
	}, [hasReplied, onClose]);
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
