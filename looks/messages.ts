// What the looks' request says on the page.
import type { CatalogShape } from "@earendil-works/pi-roam/v1";
import { botsPlugin } from "../plugin.ts";

const en = {
	why: "Why",
	matter: "About",
	answer: "Your answer",
	send: "Send",
	dismiss: "Dismiss",
	dismissLine: "Dismissed, it comes back only if the matter changes.",
};

const vi: CatalogShape<typeof en> = {
	why: "Lý do",
	matter: "Về việc",
	answer: "Câu trả lời của bạn",
	send: "Gửi",
	dismiss: "Bỏ qua",
	dismissLine: "Bỏ qua thì câu hỏi chỉ trở lại khi chuyện này thay đổi.",
};

export const messages = botsPlugin.messages<typeof en, "looks">({ en, vi }, "looks");
