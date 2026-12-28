// Who a bot is: name, role, soul and look, in one form for editing a bot and making a coordinator.
import { Button, ControlAndLabel, Input, TextArea } from "@earendil-works/elanor-react";
import { SheetFrame, useMessages } from "@earendil-works/pi-roam/v1/web";
import { type ReactNode, type SyntheticEvent, useLayoutEffect, useRef, useState } from "react";
import { EXPRESSIONS, type Look, MOTIONS, NAME_MAX, SHAPES, SOUL_MAX } from "../contract.ts";
import { Fold } from "../door/fold.tsx";
import { Avatar } from "./avatar.tsx";
import { COLORS, randomLook } from "./look.ts";
import { messages } from "./messages.ts";
import { Choices, SaveError } from "./parts.tsx";
import styles from "./view.module.css";

export type Draft = { readonly name: string; readonly role: string; readonly soul: string; readonly look: Look };

/** How long Save takes nothing once there is something to read first. */
const READ_MS = 800;
const NOTICE_ROOM = 96;

/**
 * Whether a Save was meant by someone who could have read `notice`: not in the first moment it shows, nor from a press
 * that began before that was over, as a key held down, which submits again and again. `press` is told of each press.
 */
function useReadFirst(notice: object | undefined) {
	const until = useRef(0);
	/** When the latest press began that made no Save yet; a repeated key began before. */
	const began = useRef<number>(undefined);
	useLayoutEffect(() => {
		until.current = notice === undefined ? 0 : performance.now() + READ_MS;
	}, [notice]);
	return {
		press: ({ timeStamp }: SyntheticEvent, isRepeated = false) => {
			began.current = isRepeated ? 0 : timeStamp;
		},
		isMeant: ({ timeStamp }: SyntheticEvent) => {
			const since = began.current ?? timeStamp;
			began.current = undefined;
			return since >= until.current;
		},
	};
}

export function BotForm({
	title,
	first,
	action,
	changed = false,
	folds = false,
	note = null,
	notice,
	onSave,
	onClose,
}: {
	readonly title: string;
	readonly first: Draft;
	readonly action: { readonly pending: boolean; readonly error: string | undefined };
	/** Whether what it edits changed since the form opened. */
	readonly changed?: boolean;
	/** Whether all but the name and the look as a whole is behind a press. */
	readonly folds?: boolean;
	/** What there is to know before the next Save. */
	readonly note?: ReactNode;
	/** What in `note` has to be read before a Save counts: another object is another notice. */
	readonly notice?: object | undefined;
	readonly onSave: (draft: Draft) => void;
	readonly onClose: () => void;
}) {
	const { t } = useMessages(messages);
	const [draft, setDraft] = useState(first);
	const { press, isMeant } = useReadFirst(notice);
	/** Why the last Save failed. It stays while the next one runs: without it Save moves from under a double click. */
	const [error, setError] = useState(action.error);
	if (!action.pending && error !== action.error) setError(action.error);
	/** What the form said at the last Save, and how high: a shorter answer leaves Save, and the form's edge, where they were. */
	const says = useRef<HTMLDivElement>(null);
	const [last, setLast] = useState<{ readonly height: number; readonly notice?: object | undefined }>({ height: 0 });
	/** A new notice moves Save down instead, by more than its height also where the form grows to both sides. */
	const room = last.height + (notice === undefined || notice === last.notice ? 0 : NOTICE_ROOM);
	const set = (fields: Partial<Draft>) => setDraft((now) => ({ ...now, ...fields }));
	const { look } = draft;
	const setLook = (fields: Partial<Look>) => set({ look: { ...look, ...fields } });
	const colors = Object.keys(COLORS) as (keyof typeof COLORS)[];
	const color = colors.find((name) => COLORS[name] === look.color) ?? "";
	const words = (
		<>
			<ControlAndLabel description={t("roleHint")} label={t("role")}>
				<Input maxLength={NAME_MAX} onValueChange={(role) => set({ role })} value={draft.role} />
			</ControlAndLabel>
			<ControlAndLabel description={t("soulHint")} label={t("soul")}>
				<TextArea maxLength={SOUL_MAX} onValueChange={(soul) => set({ soul })} rows={5} value={draft.soul} />
			</ControlAndLabel>
		</>
	);
	const looks = (
		<>
			<Choices
				label={t("color")}
				name={(name) => t(name)}
				onPick={(name) => setLook({ color: COLORS[name] })}
				options={colors}
				value={color}
			>
				{(name) => <span className={styles.swatch} style={{ background: COLORS[name] }} />}
			</Choices>
			<label className={styles.own}>
				{t("ownColor")}
				<input onChange={(event) => setLook({ color: event.target.value })} type="color" value={look.color} />
			</label>
			<Choices
				label={t("shape")}
				name={(shape) => t(shape)}
				onPick={(shape) => setLook({ shape })}
				options={SHAPES}
				value={look.shape}
			>
				{(shape) => <Avatar look={{ ...look, shape, motion: "still" }} size={32} />}
			</Choices>
			<Choices
				label={t("expression")}
				name={(expression) => t(expression)}
				onPick={(expression) => setLook({ expression })}
				options={EXPRESSIONS}
				value={look.expression}
			>
				{(expression) => <Avatar look={{ ...look, expression, motion: "still" }} size={32} />}
			</Choices>
			<Choices
				label={t("motion")}
				name={(motion) => t(motion)}
				onPick={(motion) => setLook({ motion })}
				options={MOTIONS}
				value={look.motion}
			>
				{(motion) => <span className={styles.choiceText}>{t(motion)}</span>}
			</Choices>
		</>
	);
	return (
		<SheetFrame onClose={onClose} title={title}>
			<form
				className={styles.form}
				onKeyDownCapture={(event) => press(event, event.repeat)}
				onPointerDownCapture={(event) => press(event)}
				onSubmit={(event) => {
					event.preventDefault();
					if (!isMeant(event)) return;
					setLast({ height: says.current?.getBoundingClientRect().height ?? 0, notice });
					onSave({ ...draft, name: draft.name.trim(), role: draft.role.trim(), soul: draft.soul.trim() });
				}}
			>
				<ControlAndLabel label={t("name")}>
					<Input maxLength={NAME_MAX} onValueChange={(name) => set({ name })} required value={draft.name} />
				</ControlAndLabel>
				{folds ? null : words}
				<div className={styles.lookHead}>
					<Avatar look={look} size={72} />
					<div>
						<p>
							{[t(look.shape), t(look.expression), t(look.motion), color === "" ? t("ownColor") : t(color)].join(
								", ",
							)}
						</p>
						<Button hierarchy="secondary" onClick={() => set({ look: randomLook() })}>
							{t("shuffle")}
						</Button>
					</div>
				</div>
				{folds ? (
					<Fold title={t("restOfBot")}>
						<div className={styles.form}>
							{words}
							{looks}
						</div>
					</Fold>
				) : (
					looks
				)}
				{error === undefined && note === null && room === 0 ? null : (
					<div className={styles.answer} ref={says} style={{ minBlockSize: room }}>
						<SaveError {...{ changed, error }} />
						{note}
					</div>
				)}
				<div className={styles.ends}>
					<Button hierarchy="secondary" onClick={onClose}>
						{t("cancel")}
					</Button>
					<Button disabled={draft.name.trim() === ""} hierarchy="primary" pending={action.pending} type="submit">
						{t("save")}
					</Button>
				</div>
			</form>
		</SheetFrame>
	);
}
