// What the reminder says on the page.
import { botsPlugin } from "../plugin.ts";

const en = {
	reminder: "Reminder",
	off: "Off",
	after: "Remind me after",
	hours: (n: number) => (n === 1 ? "1 hour" : `${n} hours`),
	line: "When a request has waited for you this long, on any page of Pi. For each request once, not in the quiet hours, and no more often a day than the looks may wake a coordinator.",
	waited: (n: number) => (n === 1 ? "A request has waited for you" : `${n} requests have waited for you`),
	unnamed: "Something waits for you",
	close: "Close the reminder",
};
const vi: typeof en = {
	reminder: "Nhắc",
	off: "Tắt",
	after: "Nhắc tôi sau",
	hours: (n) => `${n} giờ`,
	line: "Khi một yêu cầu đã chờ bạn lâu như vậy, trên mọi trang của Pi. Mỗi yêu cầu chỉ được nhắc một lần, không nhắc trong giờ yên lặng, và số lần nhắc mỗi ngày không quá số lần được đánh thức điều phối viên.",
	waited: (n) => (n === 1 ? "Có một yêu cầu đang chờ bạn" : `Có ${n} yêu cầu đang chờ bạn`),
	unnamed: "Có việc đang chờ bạn",
	close: "Đóng lời nhắc",
};

export const messages = botsPlugin.messages<typeof en, "remind">({ en, vi }, "remind");
