// What the line in the chat says under an agent's change of a memory.
import type { CatalogShape } from "@earendil-works/pi-roam/v1";
import { botsPlugin } from "../plugin.ts";
import { dayOf } from "./messages.ts";

const en = {
	until: (text: string, day: string) => `${text} (until ${dayOf(day)})`,
	remembered: (text: string) => `Remembered: ${text}`,
	changed: (text: string) => `Changed: ${text}`,
	confirmed: (text: string) => `Still true: ${text}`,
	forgotten: (text: string) => `Forgotten: ${text}`,
	more: (first: string, others: number) => `${first} and ${others} more`,
	why: (note: string) => `Why: ${note}`,
	undo: "Undo",
	undone: "Undone",
	undonePart: "Undone, except what changed since",
	undoneSecret: (out: number) =>
		`Undone, except ${out} that ${out === 1 ? "looks" : "look"} like a secret: a memory keeps none`,
	changedSince: "Changed since",
};
const vi: CatalogShape<typeof en> = {
	until: (text, day) => `${text} (đến hết ${dayOf(day)})`,
	remembered: (text) => `Đã ghi nhớ: ${text}`,
	changed: (text) => `Đã sửa: ${text}`,
	confirmed: (text) => `Vẫn đúng: ${text}`,
	forgotten: (text) => `Đã quên: ${text}`,
	more: (first, others) => `${first} và ${others} mục khác`,
	why: (note) => `Lý do: ${note}`,
	undo: "Hoàn tác",
	undone: "Đã hoàn tác",
	undonePart: "Đã hoàn tác, trừ phần đã thay đổi sau đó",
	undoneSecret: (out) => `Đã hoàn tác, trừ ${out} mục có vẻ là bí mật: bộ nhớ không giữ bí mật`,
	changedSince: "Đã thay đổi sau đó",
};

export const messages = botsPlugin.messages<typeof en, "remembered">({ en, vi }, "remembered");
