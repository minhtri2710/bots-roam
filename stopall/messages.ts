// What "Stop all work" says on the page.
import { formatTime } from "@earendil-works/pi-roam/v1";
import { botsPlugin } from "../plugin.ts";

const when = (at: number) => formatTime(at, { dateStyle: "medium", timeStyle: "short" });

const en = {
	stopAll: "Stop all work",
	title: "Stop all work?",
	text: "Every coordinator and bot you may pause is paused, and every open job you may stop is stopped, its subagents too. Go on lifts only these pauses: a stopped job stays stopped. Terminals and programs in the background go on.",
	apart: "Sessions without a job or a coordinator go on, a bot made later isn't paused, and a job that waits for approval stays open.",
	stopped: (at: number) => `Stop all work was pressed ${when(at)}`,
	paused: (n: number) => `Paused by this: ${n}. Pauses set before are kept.`,
	lifted: "The pauses are lifted. What was stopped is still ending.",
	goOn: "Go on",
	ending: "Still ending",
	looking: "Looking for what is at work…",
	left: (who: string) => `Still at work: ${who}`,
	using: (what: string) => `Still in use on this Mac: ${what}`,
	ended: "What it stopped has ended.",
	notStopped: "Not stopped",
	others: "Jobs it didn't stop, which go on",
	atWork: "Sessions where an agent still works",
	terminals: "Sessions with a program in a terminal",
	unknownTerminals: "Which terminals are open can't be told: a machine doesn't answer.",
	background:
		"Programs an agent left running in the background aren't known here. Look in the session or on the machine.",
	skipped: "Skipped, because work was paused.",
};
const vi: typeof en = {
	stopAll: "Dừng mọi việc",
	title: "Dừng mọi việc?",
	text: "Mọi điều phối viên và bot mà bạn có quyền tạm dừng sẽ tạm dừng. Mọi việc đang mở mà bạn có quyền dừng sẽ bị dừng, cả các agent phụ. Nút Tiếp tục chỉ gỡ những lần tạm dừng này: việc đã dừng vẫn dừng. Terminal và chương trình chạy nền vẫn chạy.",
	apart: "Phiên không thuộc việc hay điều phối viên nào vẫn chạy tiếp, bot tạo sau đó không bị tạm dừng, và việc đang chờ duyệt vẫn để mở.",
	stopped: (at) => `Nút Dừng mọi việc được bấm lúc ${when(at)}`,
	paused: (n) =>
		`Số bot và điều phối viên tạm dừng bởi nút này: ${n}. Những lần tạm dừng có từ trước được giữ nguyên.`,
	lifted: "Đã gỡ tạm dừng. Những việc bị dừng vẫn đang kết thúc.",
	goOn: "Tiếp tục",
	ending: "Đang kết thúc",
	looking: "Đang tìm những gì còn chạy…",
	left: (who) => `Còn đang làm: ${who.replace("the main agent", "agent chính")}`,
	using: (what) => `Vẫn đang được dùng trên máy Mac này: ${what}`,
	ended: "Những việc bị dừng đều đã kết thúc.",
	notStopped: "Không dừng được",
	others: "Việc không bị nút này dừng, vẫn chạy tiếp",
	atWork: "Phiên còn agent đang làm",
	terminals: "Phiên có chương trình trong terminal",
	unknownTerminals: "Không biết được terminal nào đang mở: có máy không trả lời.",
	background: "Ở đây không biết được chương trình mà agent để chạy nền. Hãy xem trong phiên hoặc trên máy.",
	skipped: "Đã bỏ qua vì công việc đang tạm dừng.",
};

export const messages = botsPlugin.messages<typeof en, "stop-all">({ en, vi }, "stop-all");
