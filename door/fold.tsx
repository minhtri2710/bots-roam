// What keeps the door's sheet and a session's side view short: parts that open with a press, and lists that show a few.
import { Button } from "@earendil-works/elanor-react";
import { ExpandLessIcon, ExpandMoreIcon, useMessages } from "@earendil-works/pi-roam/v1/web";
import { createContext, type ReactNode, useContext, useEffect, useRef, useState } from "react";
import { messages as viewMessages } from "../view/messages.ts";
import view from "../view/view.module.css";
import styles from "./door.module.css";
import { messages } from "./messages.ts";

const FEW = 5;
/** Set in a session's side view, where the parts of a bot's page fold and its lists are short: how the parts start. */
export const Beside = createContext<"open" | "folded" | undefined>(undefined);

/** Stands in the sheet for a part that isn't read yet: what is below comes after it, or it would move under a press. */
export function Late() {
	const { t } = useMessages(viewMessages);
	return <p className={`${view.quiet} ${styles.late}`}>{t("loading")}</p>;
}

/** `note`: what to see without opening it. `actions`: what can be done while it is open. */
export function Fold({
	title,
	note,
	count,
	starts = "folded",
	actions,
	children,
}: {
	readonly title: string;
	readonly note?: string | undefined;
	readonly count?: number | undefined;
	readonly starts?: "open" | "folded";
	readonly actions?: ReactNode;
	readonly children: ReactNode;
}) {
	const [open, setOpen] = useState(starts === "open");
	const section = useRef<HTMLElement>(null);
	const pressed = useRef(false);
	// It opens at the end of the lists, where what it holds would be out of sight.
	useEffect(() => {
		if (open && pressed.current) section.current?.scrollIntoView({ block: "nearest" });
	}, [open]);
	return (
		<section aria-label={title} className={styles.block} data-open={open || undefined} ref={section}>
			<div className={styles.fold}>
				<Button
					aria-expanded={open}
					aria-label={count === undefined ? undefined : `${title}: ${count}`}
					density="compact"
					hierarchy="tertiary"
					iconEnd={open ? <ExpandLessIcon /> : <ExpandMoreIcon />}
					onClick={() => {
						pressed.current = true;
						setOpen(!open);
					}}
				>
					{title}
				</Button>
				{count === undefined ? null : <span className={view.quiet}>{count}</span>}
				{note === undefined ? null : <span className={view.stale}>{note}</span>}
				{open ? actions : null}
			</div>
			{open ? children : null}
		</section>
	);
}

/** A list that shows its first rows, the rest with a press. Whole on a page of the Bots app, unless `always`. */
export function Few({
	always = false,
	children,
}: {
	readonly always?: boolean;
	readonly children: readonly ReactNode[];
}) {
	const { t } = useMessages(messages);
	const [all, setAll] = useState(false);
	const folds = useContext(Beside) !== undefined || always;
	return (
		<>
			<ul className={view.list}>{all || !folds ? children : children.slice(0, FEW)}</ul>
			{folds && children.length > FEW ? (
				<Button hierarchy="tertiary" onClick={() => setAll(!all)}>
					{all ? t("less") : t("more", children.length - FEW)}
				</Button>
			) : null}
		</>
	);
}
