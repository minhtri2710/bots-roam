// What a question's form shows while its answer can still be taken back.
import { Button } from "@earendil-works/elanor-react";
import type { RequestId } from "@earendil-works/pi-roam/v1";
import { ErrorLine, useAction, useHeld, useMessages } from "@earendil-works/pi-roam/v1/web";
import { useEffect, useRef } from "react";
import { messages as viewMessages } from "../view/messages.ts";
import styles from "../view/view.module.css";
import { type Answer, HeldAnswers } from "./held-contract.ts";
import { messages } from "./messages.ts";

const HELD = ["held"] as const;

/** The reader's answer to `request` that the server still keeps, and the way to give one. */
export function useHeldAnswer(request: RequestId | undefined) {
	const hold = useHeld(HeldAnswers, request === undefined ? undefined : {}, HELD);
	const object = hold.kind === "ready" ? hold.held : undefined;
	const { run, overlap, pending, error } = useAction(object);
	// Another page may show it too, and out of sight that one must not send it.
	const isGivenHere = useRef(false);
	const now = object?.data.held.find((one) => one.request === request);
	const isKept = now !== undefined;
	useEffect(
		() => () => {
			// Sent, or taken back here or elsewhere: the next one may be another page's.
			if (isKept) isGivenHere.current = false;
		},
		[isKept],
	);
	return {
		now,
		pending,
		error,
		/** By `send`, at once, where the server keeps none: an older one, or for a request that isn't the reader's. */
		give: async (answer: Answer, send: (answer: Answer) => Promise<void>) => {
			if (object === undefined || request === undefined) return send(answer);
			isGivenHere.current = true;
			const kept = await run((ctx) => object.plain.hold({ request, answer }, ctx));
			if (kept.kind === "done" && kept.value) return;
			isGivenHere.current = false;
			if (kept.kind === "done") await send(answer);
		},
		takeBack: () => run((ctx) => object!.plain.takeBack({ request: request! }, ctx)),
		/** Also while another call is on its way. Nothing on a page that didn't give it. */
		sendNow: async () => {
			if (isGivenHere.current) await overlap((ctx) => object!.plain.sendNow({ request: request! }, ctx));
		},
	};
}

/** Out of sight nobody takes it back, so it goes at once. Should that word get lost, the server sends it when it is due. */
export function HeldLine({ held }: { readonly held: ReturnType<typeof useHeldAnswer> }) {
	const { t } = useMessages(messages);
	const { t: tView } = useMessages(viewMessages);
	const { now, pending, takeBack } = held;
	const at = useRef<HTMLOutputElement>(null);
	const sendNow = useRef(held.sendNow);
	sendNow.current = held.sendNow;
	useEffect(() => {
		// The button that was pressed is gone, and the focus with it.
		if (document.activeElement === document.body || document.activeElement === null) at.current?.focus();
		const onHide = () => {
			if (document.visibilityState === "hidden") void sendNow.current();
		};
		const onClose = () => void sendNow.current();
		document.addEventListener("visibilitychange", onHide);
		window.addEventListener("pagehide", onClose);
		onHide();
		return () => {
			document.removeEventListener("visibilitychange", onHide);
			window.removeEventListener("pagehide", onClose);
		};
	}, []);
	return (
		<div className={styles.request} data-held-answer="">
			<output className={styles.text} ref={at} tabIndex={-1}>
				{now?.sending
					? tView("answerSending")
					: now?.choice === undefined
						? t("goesOut")
						: t("choiceGoesOut", now.choice)}
			</output>
			{held.error === undefined ? null : <ErrorLine text={held.error} />}
			<div className={styles.ends}>
				<Button disabled={pending || now?.sending === true} hierarchy="secondary" onClick={() => void takeBack()}>
					{t("takeBack")}
				</Button>
			</div>
		</div>
	);
}
