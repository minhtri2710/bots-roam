import { type CatalogShape, formatNumber } from "@earendil-works/pi-roam/v1";
import { botsPlugin } from "./plugin.ts";

const en = {
	bot: "Bot",
	coordinator: "Coordinator",
	settings: "Bots",
	tickRead: "Read",
	tickWork: "Remember",
	tickFollow: "Follow its jobs",
	tickEdit: "Edit",
	tickEditSettings: "Change the settings",
	entryGone: "Someone removed this entry meanwhile. Nothing was saved.",
	entryChanged: "Someone changed this entry meanwhile. Nothing was saved. Look at it again.",
	memoryFull: (most: number) =>
		`Not saved: the memory would be larger than ${most.toLocaleString("en")} characters. Shorten or remove entries first.`,
	undoFull: (most: number) =>
		`Not undone: the memory would be larger than ${most.toLocaleString("en")} characters. Shorten or remove entries first, then undo this.`,
	changeGone: "This change is too old to undo.",
	changeUndone: "This change was already undone.",
	requestJob: "Open a job",
	requestProfile: "Change a bot's role or soul",
	requestCall: "Allow one call",
	requestAsk: "A coordinator asks you",
};

const vi: CatalogShape<typeof en> = {
	bot: "Bot",
	coordinator: "Điều phối viên",
	settings: "Bots",
	tickRead: "Đọc",
	tickWork: "Ghi nhớ",
	tickFollow: "Xem các việc của nó",
	tickEdit: "Sửa",
	tickEditSettings: "Đổi cài đặt",
	entryGone: "Có người vừa xoá mục này. Chưa lưu gì cả.",
	entryChanged: "Có người vừa đổi mục này. Chưa lưu gì cả. Hãy xem lại mục đó.",
	memoryFull: (most) =>
		`Chưa lưu: bộ nhớ sẽ vượt quá ${formatNumber(most)} ký tự. Hãy rút ngắn hoặc xoá bớt mục trước.`,
	undoFull: (most) =>
		`Chưa hoàn tác: bộ nhớ sẽ vượt quá ${formatNumber(most)} ký tự. Hãy rút ngắn hoặc xoá bớt mục trước, rồi hoàn tác.`,
	changeGone: "Thay đổi này đã quá cũ, không hoàn tác được nữa.",
	changeUndone: "Thay đổi này đã được hoàn tác rồi.",
	requestJob: "Mở một việc",
	requestProfile: "Đổi vai trò hoặc tính cách của bot",
	requestCall: "Cho phép một lần gọi",
	requestAsk: "Điều phối viên hỏi bạn",
};

export const messages = botsPlugin.messages<typeof en>({ en, vi });
