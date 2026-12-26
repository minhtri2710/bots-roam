// What a coordinator's page says of what it waits for.
import { formatTime } from "@earendil-works/pi-roam/v1";
import { botsPlugin } from "../plugin.ts";

const when = (at: number) => formatTime(at, { dateStyle: "medium", timeStyle: "short" });

const en = {
	waits: "Waits for",
	line: "Checked without a model. It is woken once: when it happens, or when the deadline passes.",
	none: "Nothing.",
	pull: (ref: string) => `Pull request #${ref} to be merged or closed`,
	run: (ref: string) => `Run ${ref} to finish`,
	job: "A job to be closed",
	until: (at: number) => `Until ${when(at)}`,
	held: "Not checked while the coordinator is paused. What happened meanwhile is told after.",
	met: "It happened. The coordinator is told at its next wake.",
	passed: "The deadline passed. The coordinator is told at its next wake.",
	gone: "Its project or its job can't be seen any more. The coordinator is told at its next wake.",
	broken: (why: string) => `The last check failed: ${why}`,
	cancel: "Cancel",
	cancelOne: (title: string) => `Stop waiting for "${title}"`,
};
const vi: typeof en = {
	waits: "Đang đợi",
	line: "Được kiểm tra mà không dùng mô hình. Điều phối viên được đánh thức một lần: khi việc xảy ra hoặc khi hết hạn.",
	none: "Không đợi gì.",
	pull: (ref) => `Pull request #${ref} được merge hoặc đóng`,
	run: (ref) => `Lượt chạy ${ref} kết thúc`,
	job: "Một việc được đóng",
	until: (at) => `Đến ${when(at)}`,
	held: "Không kiểm tra khi điều phối viên đang tạm dừng. Những gì xảy ra trong lúc đó sẽ được báo sau.",
	met: "Đã xảy ra. Điều phối viên sẽ được báo ở lần đánh thức tới.",
	passed: "Đã hết hạn. Điều phối viên sẽ được báo ở lần đánh thức tới.",
	gone: "Không còn xem được dự án hoặc việc này. Điều phối viên sẽ được báo ở lần đánh thức tới.",
	broken: (why) => `Lần kiểm tra gần nhất bị lỗi: ${why}`,
	cancel: "Hủy",
	cancelOne: (title) => `Không đợi "${title}" nữa`,
};

export const messages = botsPlugin.messages<typeof en, "waits">({ en, vi }, "waits");
