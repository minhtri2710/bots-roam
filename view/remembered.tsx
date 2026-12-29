// One quiet line in the chat where an agent changed a memory: what it remembered, changed or forgot, with Undo. The call
// says only which change it was; the words come from the memory itself, so nobody reads more here than they may there.
import { Button } from "@earendil-works/elanor-react";
import { agentTool, type JsonValue, type SessionId } from "@earendil-works/pi-roam/v1";
import { ErrorLine, useAction, useHeld, useMessages, useThing } from "@earendil-works/pi-roam/v1/web";
import type { ToolCall, ToolCard } from "@earendil-works/pi-roam/v1/web/transcript";
import { useState } from "react";
import { AboutMe } from "../about/contract.ts";
import {
	type BotId,
	BotKind,
	type CoordinatorId,
	CoordinatorKind,
	type Entry,
	type MemoryChange,
} from "../contract.ts";
import { heldBack } from "../src/memory.ts";
import { type MemoryHeld, useChanges } from "./memory.tsx";
import styles from "./remembered.module.css";
import { messages } from "./remembered-messages.ts";
import { ofBots } from "./stray.tsx";

const READ = ["memory"] as const;
const BOT_TOOL = agentTool(BotKind.name, "remember");
export const REMEMBER_TOOLS = [
	BOT_TOOL,
	agentTool(CoordinatorKind.name, "remember"),
	agentTool(CoordinatorKind.name, "remember_person"),
];

/** The change a call made. A settled script keeps its calls' subjects, one still running their details. */
function madeBy({ subject, details }: Pick<ToolCall, "subject" | "details">) {
	const { thing, change } = ((subject ?? details) || {}) as { readonly [name: string]: JsonValue | undefined };
	return typeof change === "string" ? { change, thing: typeof thing === "string" ? thing : undefined } : undefined;
}

export const rememberCard: ToolCard = {
	hasResult: (call) => call.status === "done" && madeBy(call) !== undefined,
	result: ofBots(({ call }: { readonly call: ToolCall }) => {
		const made = madeBy(call);
		if (made === undefined) return null;
		const { change, thing } = made;
		if (thing === undefined) return <OfReader change={change} />;
		const Of = call.name === BOT_TOOL ? OfBot : OfCoordinator;
		return <Of change={change} session={call.session} thing={thing} />;
	}),
};

type Of = { readonly change: string; readonly session: SessionId; readonly thing: string };

function OfBot({ change, session, thing }: Of) {
	const hold = useThing(BotKind, session, thing as BotId, READ);
	return hold.kind === "ready" ? <Line held={hold.held} id={change} /> : null;
}

function OfCoordinator({ change, session, thing }: Of) {
	const hold = useThing(CoordinatorKind, session, thing as CoordinatorId, READ);
	return hold.kind === "ready" ? <Line held={hold.held} id={change} /> : null;
}

/** What is known about a person: each reader has their own, so another's change isn't found in it. */
function OfReader({ change }: { readonly change: string }) {
	const hold = useHeld(AboutMe, {}, READ);
	if (hold.kind !== "ready") return null;
	const { held } = hold;
	return <Line held={{ ...held, can: { read: held.plain, edit: held.plain } }} id={change} />;
}

type Said = {
	readonly id: string;
	readonly text: string;
	readonly until: string | undefined;
	readonly how: "remembered" | "changed" | "confirmed" | "forgotten";
};

function saidOf({ added, removed }: MemoryChange): Said[] {
	const before = new Map(removed.map((entry) => [entry.id, entry]));
	const after = new Set(added.map(({ id }) => id));
	return [
		...added.map(({ id, text, section, confidence, until }): Said => {
			const old = before.get(id);
			if (old === undefined) return { id, text, until, how: "remembered" };
			const isSame =
				old.text === text && old.section === section && old.confidence === confidence && old.until === until;
			return { id, text, until, how: isSame ? "confirmed" : "changed" };
		}),
		...removed
			.filter(({ id }) => !after.has(id))
			.map(({ id, text, until }): Said => ({ id, text, until, how: "forgotten" })),
	];
}

/** How many entries of the change are as it left them: an undo takes back these alone. */
function leftOf({ added, removed }: MemoryChange, entries: readonly Entry[]): number {
	const now = new Map(entries.map(({ id, rev }) => [id, rev]));
	const after = new Set(added.map(({ id }) => id));
	return (
		added.filter(({ id, rev }) => now.get(id) === rev).length +
		removed.filter(({ id }) => !after.has(id) && !now.has(id)).length
	);
}

function Line({ held, id }: { readonly held: MemoryHeld; readonly id: string }) {
	const { t } = useMessages(messages);
	const action = useAction(held);
	const [isOpen, setOpen] = useState(false);
	const [isPart, setPart] = useState(false);
	const [out, setOut] = useState(0);
	const change = useChanges(held, action)?.find((one) => one.id === id);
	if (change === undefined) return null;
	const [first, ...others] = saidOf(change);
	if (first === undefined) return null;
	const wordsOf = ({ how, text, until }: Said) => t(how, until === undefined ? text : t("until", text, until));
	const words = wordsOf(first);
	const undo = held.can.edit?.undoMemory;
	const left = leftOf(change, held.data.memory.entries);
	return (
		<div data-bot-remembered="">
			<div className={styles.line}>
				<div className={styles.words}>
					<button aria-expanded={isOpen} className={styles.first} onClick={() => setOpen(!isOpen)} type="button">
						{isOpen || others.length === 0 ? words : t("more", words, others.length)}
					</button>
					{isOpen ? others.map((one) => <div key={one.id}>{wordsOf(one)}</div>) : null}
					{isOpen && change.note !== "" ? <div>{t("why", change.note)}</div> : null}
				</div>
				{change.undone ? (
					<span className={styles.end}>
						{out > 0 ? t("undoneSecret", out) : t(isPart ? "undonePart" : "undone")}
					</span>
				) : left === 0 ? (
					<span className={styles.end}>{t("changedSince")}</span>
				) : undo === undefined ? null : (
					<Button
						disabled={action.pending}
						hierarchy="tertiary"
						onClick={() => {
							setPart(left < others.length + 1);
							setOut(heldBack(change, held.data.memory.entries).length);
							void action.run((ctx) => undo({ change: id }, ctx));
						}}
					>
						{t("undo")}
					</Button>
				)}
			</div>
			{action.error === undefined ? null : <ErrorLine text={action.error} />}
		</div>
	);
}
