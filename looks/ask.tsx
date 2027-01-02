// The form of a coordinator's question or news, in Pi's Inbox: pick an answer, write one, or dismiss the matter.
import { Button, ControlAndLabel, TextArea } from "@earendil-works/elanor-react";
import type { Static } from "@earendil-works/pi-roam/v1";
import {
	ErrorLine,
	plugin,
	type RequestFormProps,
	useMe,
	useMessages,
	usePageSlot,
} from "@earendil-works/pi-roam/v1/web";
import { type ReactNode, useEffect } from "react";
import { botsPlugin } from "../plugin.ts";
import { Fact } from "../view/jobs.tsx";
import { Form } from "../view/requests.tsx";
import styles from "../view/view.module.css";
import { ANSWER_MAX, type PersonRequest } from "./contract.ts";
import { HeldLine, useHeldAnswer } from "./held.tsx";
import type { Answer } from "./held-contract.ts";
import { messages } from "./messages.ts";

type AskProps = RequestFormProps<Static<typeof PersonRequest.input>, Static<typeof PersonRequest.answer>>;

/**
 * What is written and not sent, by person and request, in this page only. Pi's own draft ends with the sheet that holds it;
 * `keepDraft` only keeps the field, and with it the focus, while the request is read again.
 */
export const Written = plugin(botsPlugin.name).pageSlot<string>("ask-written", { initial: "" });

export const AskDescription = ({ input }: Pick<AskProps, "input">) => `${input.coordinator}: ${input.what}`;

type AnswerProps = Pick<
	AskProps,
	| "answer"
	| "canAnswer"
	| "compact"
	| "decline"
	| "failed"
	| "mine"
	| "openSheet"
	| "pending"
	| "refreshing"
	| "request"
	| "status"
>;

/** Picks one of `choices`, or writes an answer. `isOff`: an answer would change nothing. */
export function AnswerForm({
	form,
	choices,
	declines,
	line,
	isOff = false,
	children,
}: {
	readonly form: AnswerProps;
	readonly choices: readonly string[];
	readonly declines: string;
	readonly line: string;
	readonly isOff?: boolean;
	readonly children: ReactNode;
}) {
	const { t } = useMessages(messages);
	const { canAnswer, refreshing, request, mine, status } = form;
	const held = useHeldAnswer(canAnswer || refreshing ? request : undefined);
	const answer = (said: Answer) => held.give(said, form.answer);
	const pending = form.pending || held.pending || isOff;
	const me = useMe();
	const person = me?.kind === "person" ? me.person : undefined;
	const [text, setText] = usePageSlot(Written, `${person ?? ""}:${request}`);
	const isOver = !refreshing && (mine !== undefined || status !== "open");
	useEffect(() => {
		if (isOver) setText("");
	}, [isOver, setText]);
	const written = text.trim();
	if (held.now !== undefined)
		return (
			<div className={styles.request}>
				{form.compact ? null : children}
				<HeldLine held={held} />
			</div>
		);
	return (
		<Form
			acts={
				<>
					{choices.map((choice) => (
						<Button
							className={styles.offered}
							disabled={pending}
							hierarchy="secondary"
							key={choice}
							onClick={() => void answer({ choice, ...(written && { text: written }) })}
						>
							{choice}
						</Button>
					))}
					<Button disabled={pending || written === ""} onClick={() => void answer({ text: written })}>
						{t("send")}
					</Button>
				</>
			}
			declines={declines}
			form={form}
		>
			{children}
			{held.error === undefined ? null : <ErrorLine text={held.error} />}
			{canAnswer || refreshing ? (
				<>
					<ControlAndLabel label={t("answer")}>
						<TextArea
							className={styles.written}
							disabled={person === undefined}
							maxLength={ANSWER_MAX}
							onValueChange={setText}
							rows={3}
							value={text}
						/>
					</ControlAndLabel>
					<p className={styles.quiet}>{line}</p>
				</>
			) : null}
		</Form>
	);
}

export function AskForm(form: AskProps) {
	const { t } = useMessages(messages);
	const { input } = form;
	return (
		<AnswerForm choices={input.choices ?? []} declines={t("dismiss")} form={form} line={t("dismissLine")}>
			<p className={styles.text}>{input.what}</p>
			<dl className={styles.facts}>
				<Fact name={t("why")} text={input.why} />
				<Fact name={t("matter")} text={input.matter} />
			</dl>
		</AnswerForm>
	);
}
