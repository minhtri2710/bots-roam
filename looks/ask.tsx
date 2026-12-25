// The form of a coordinator's question or news, in Pi's Inbox: pick an answer, write one, or dismiss the matter.
import { Button, ControlAndLabel, TextArea } from "@earendil-works/elanor-react";
import type { Static } from "@earendil-works/pi-roam/v1";
import { type RequestFormProps, useMessages } from "@earendil-works/pi-roam/v1/web";
import { useState } from "react";
import { Fact } from "../view/jobs.tsx";
import { Form } from "../view/requests.tsx";
import styles from "../view/view.module.css";
import { ANSWER_MAX, type PersonRequest } from "./contract.ts";
import { messages } from "./messages.ts";

type AskProps = RequestFormProps<Static<typeof PersonRequest.input>, Static<typeof PersonRequest.answer>>;

export const AskDescription = ({ input }: Pick<AskProps, "input">) => `${input.coordinator}: ${input.what}`;

export function AskForm(form: AskProps) {
	const { t } = useMessages(messages);
	const { input, pending, answer, canAnswer } = form;
	const [text, setText] = useState("");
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
			{canAnswer ? (
				<>
					<ControlAndLabel label={t("answer")}>
						<TextArea maxLength={ANSWER_MAX} onValueChange={setText} rows={3} value={text} />
					</ControlAndLabel>
					<p className={styles.quiet}>{t("dismissLine")}</p>
				</>
			) : null}
		</Form>
	);
}
