// The form of a coordinator's question or news, in Pi's Inbox: pick an answer, write one, or dismiss the matter.
import { Button, ControlAndLabel, TextArea } from "@earendil-works/elanor-react";
import type { Static } from "@earendil-works/pi-roam/v1";
import { plugin, type RequestFormProps, useMe, useMessages, usePageSlot } from "@earendil-works/pi-roam/v1/web";
import { useEffect } from "react";
import { botsPlugin } from "../plugin.ts";
import { Fact } from "../view/jobs.tsx";
import { Form } from "../view/requests.tsx";
import styles from "../view/view.module.css";
import { ANSWER_MAX, type PersonRequest } from "./contract.ts";
import { messages } from "./messages.ts";

type AskProps = RequestFormProps<Static<typeof PersonRequest.input>, Static<typeof PersonRequest.answer>>;

/**
 * What is written and not sent, by person and request, in this page only. Pi's own draft ends with the sheet that holds it;
 * `keepDraft` only keeps the field, and with it the focus, while the request is read again.
 */
export const Written = plugin(botsPlugin.name).pageSlot<string>("ask-written", { initial: "" });

export const AskDescription = ({ input }: Pick<AskProps, "input">) => `${input.coordinator}: ${input.what}`;

export function AskForm(form: AskProps) {
	const { t } = useMessages(messages);
	const { input, pending, answer, canAnswer, refreshing, request, mine, status } = form;
	const me = useMe();
	const person = me?.kind === "person" ? me.person : undefined;
	const [text, setText] = usePageSlot(Written, `${person ?? ""}:${request}`);
	const isOver = !refreshing && (mine !== undefined || status !== "open");
	useEffect(() => {
		if (isOver) setText("");
	}, [isOver, setText]);
	const written = text.trim();
	return (
		<Form
			acts={
				<>
					{input.choices?.map((choice) => (
						<Button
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
			declines={t("dismiss")}
			form={form}
		>
			<p className={styles.text}>{input.what}</p>
			<dl className={styles.facts}>
				<Fact name={t("why")} text={input.why} />
				<Fact name={t("matter")} text={input.matter} />
			</dl>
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
					<p className={styles.quiet}>{t("dismissLine")}</p>
				</>
			) : null}
		</Form>
	);
}
