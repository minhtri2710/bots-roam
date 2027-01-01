// A request answered in a sheet over what the reader is at, with Pi's own form: they don't leave the chat for it. And the
// form that sends a job back.

import { ControlAndLabel, TextArea } from "@earendil-works/elanor-react";
import { type EpochMs, Request, type RequestId } from "@earendil-works/pi-roam/v1";
import {
	RequestSheet,
	SheetFrame,
	useAction,
	useHeld,
	useMessages,
	useRequest,
	useSheet,
} from "@earendil-works/pi-roam/v1/web";
import { cloneElement, isValidElement, type ReactNode, type RefObject, useEffect, useRef, useState } from "react";
import type { Ask, Job } from "../contract.ts";
import { useHeldAnswer } from "../looks/held.tsx";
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
	const [hasPicked, setHasPicked] = useState(false);
	const [call, setCall] = useState<Call>();
	const isHeld = useHeldAnswer(props.request).now !== undefined;
	const [wasHeld, setWasHeld] = useState(false);
	if (now?.named === false && unnamed === undefined) setUnnamed(now);
	// With its words there, it is taken back or sent in the form itself.
	if (isHeld !== wasHeld && (isHeld || unnamed === undefined)) setWasHeld(isHeld);
	if (unnamed === undefined)
		return <Named {...props} onPicked={() => setHasPicked(true)} onSend={setCall} onTyped={setTyped} />;
	const isTyped = typed.trim() !== "";
	const isOff = call !== undefined || wasHeld;
	const gone = call ?? (isHeld ? undefined : HELD_BEFORE);
	return (
		<SheetFrame onClose={props.onClose} title={t("needsYou")}>
			{!isOff && (isTyped || hasPicked) ? (
				<p className={styles.text}>{t(isTyped ? "typedStays" : "pickedUnsent")}</p>
			) : null}
			{call?.declines && isTyped ? <p className={styles.text}>{t("typedUnsent")}</p> : null}
			{isTyped ? (
				<ControlAndLabel label={t("typed")}>
					<TextArea readOnly rows={4} value={typed} />
				</ControlAndLabel>
			) : null}
			{isOff && gone === undefined ? <output className={styles.text}>{t("answerSending")}</output> : null}
			{isOff && gone !== undefined ? <Sent ask={unnamed} call={gone} /> : <UnnamedLink ask={unnamed} />}
		</SheetFrame>
	);
}

/** An answer or a refusal that was sent off; `ended` whichever way. */
type Call = { readonly declines: boolean; readonly ended: Promise<unknown> };

/** One the server kept and no longer does. */
const HELD_BEFORE: Call = { declines: false, ended: Promise.resolve() };

/** What became of it, as the server has it: the form that sent it is gone. */
function Sent({ ask, call }: { readonly ask: Ask; readonly call: Call }) {
	const { t } = useMessages(messages);
	const [end, setEnd] = useState<"answered" | "declined" | "unknown">();
	const hold = useHeld(Request, { request: ask.request }, []);
	const held = hold.kind === "ready" ? hold.held : undefined;
	const view = held?.can.view;
	const { overlap } = useAction(held);
	const isLoading = hold.kind === "loading";
	useEffect(() => {
		if (isLoading) return;
		let isCurrent = true;
		void (async () => {
			await call.ended;
			const now = view && (await overlap((ctx) => view.read({}, ctx)));
			const { youAnswered, youDeclined } = now?.kind === "done" ? now.value : {};
			if (isCurrent) setEnd(youDeclined ? "declined" : youAnswered ? "answered" : "unknown");
		})();
		return () => {
			isCurrent = false;
		};
	}, [call, isLoading, overlap, view]);
	const says = {
		sending: call.declines ? "declineSending" : "answerSending",
		unknown: call.declines ? "declineUnknown" : "answerUnknown",
		answered: "answerSent",
		declined: "declineSent",
	} as const;
	return (
		<>
			<output className={styles.text}>{t(says[end ?? "sending"])}</output>
			{end === "answered" || end === "declined" ? (
				<InboxLink place={ask.workspace} session={ask.session ?? undefined}>
					{t("openAsking")}
				</InboxLink>
			) : (
				<UnnamedLink ask={ask} />
			)}
		</>
	);
}

type Send = (...said: unknown[]) => Promise<void>;

/** Pi's form and those of plugins keep to themselves what is written, picked and sent. */
function Named({
	request,
	hasAnswered,
	onClose,
	onTyped,
	onPicked,
	onSend,
}: OverProps & {
	readonly onTyped: (text: string) => void;
	readonly onPicked: () => void;
	readonly onSend: (call: Call) => void;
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
	const at = useRef<HTMLDivElement>(null);
	// A form may open with what was written in it before.
	useEffect(() => {
		const before = at.current?.querySelector("textarea")?.value;
		if (before) onTyped(before);
	});
	const session = shown?.available ? shown.conversation?.session : undefined;
	const told =
		(send: Send, declines: boolean): Send =>
		(...said) => {
			const ended = send(...said);
			onSend({ declines, ended });
			return ended;
		};
	const renderForm: typeof state.renderForm = (openSheet) => {
		const form = state.renderForm(openSheet);
		if (!isValidElement<{ answer: Send; decline: Send }>(form)) return form;
		return cloneElement(form, { answer: told(form.props.answer, false), decline: told(form.props.decline, true) });
	};
	return (
		<SheetFrame onClose={onClose} title={t("needsYou")}>
			<div
				className={styles.asIs}
				onChange={({ target }) => {
					if (target instanceof HTMLTextAreaElement) onTyped(target.value);
					else if (target instanceof HTMLInputElement && target.type === "radio") onPicked();
				}}
				ref={at}
			>
				<RequestSheet state={{ ...state, renderForm }} />
			</div>
			{shown === undefined || session === undefined ? null : (
				<InboxLink place={shown.workspace} session={session}>
					{t("openAsking")}
				</InboxLink>
			)}
		</SheetFrame>
	);
}
