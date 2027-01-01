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
	goesOut: "Your answer goes out in 3 seconds.",
	choiceGoesOut: (choice: string) => `Your answer goes out in 3 seconds: ${choice}`,
	takeBack: "Take back",
};

const vi: CatalogShape<typeof en> = {
	why: "Lý do",
	matter: "Về",
	answer: "Câu trả lời của bạn",
	send: "Gửi",
	dismiss: "Bỏ qua",
	dismissLine: "Khi đã bỏ qua, chuyện này chỉ trở lại nếu có gì thay đổi.",
	goesOut: "Câu trả lời của bạn sẽ được gửi sau 3 giây.",
	choiceGoesOut: (choice) => `Câu trả lời của bạn sẽ được gửi sau 3 giây: ${choice}`,
	takeBack: "Rút lại",
};

export const messages = botsPlugin.messages<typeof en, "looks">({ en, vi }, "looks");
