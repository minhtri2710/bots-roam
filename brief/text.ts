// What a brief and its settings say, in the language picked for it. Not in Pi's own list of languages: a catalog in
// Vietnamese there would turn the whole page of a Vietnamese browser to a language almost everything else lacks.
import type { Brief, BriefRow, HeldLine, Language } from "./contract.ts";

const quote = (text: string) => `“${text}”`;

const en = {
	title: "Daily brief",
	line: "One short message a day in the coordinator's own session: what needs you, what finished, what is at work and what the looks held back. Made without a model. It takes the place of the looks' daily summary. A paused coordinator sends none; “Stop all work” doesn't keep it back.",
	ownerOnly: "Only an owner of this Pi sees and turns on the daily brief.",
	nobody: "There is no coordinator here to give one.",
	from: (name: string) => `Brief from ${name}`,
	time: "Time of the brief",
	zone: (zone: string) => `Time zone: ${zone}`,
	language: "Language of the brief",
	show: "Show me one now",
	nothing: "Nothing to say now, so none would come.",
	next: (at: string) => `Next: ${at}`,
	last: (at: string) => `Last one: ${at}`,
	why: {
		paused: "It doesn't come: the coordinator is paused.",
		"not-owner": "It doesn't come: whoever turned it on is no longer an owner. Turn it off and on again.",
		"no-session": "It doesn't come: no open session has this coordinator. Give it one on its page.",
		"not-alone":
			"It doesn't come: others can open every session of this coordinator. It needs one that you alone can open.",
	} satisfies Record<Exclude<BriefRow["why"], "">, string>,
	broken: (why: string) => `The last try failed and is made again: ${why}`,
	needs: "Needs you",
	unnamed: "Something waits for you",
	done: "Finished since the last one",
	working: "Still at work",
	stopping: "stopping",
	allStopped: (at: string) => `Stop all work was pressed ${at}. “Go on” under Coordinator lifts it.`,
	stoppedJobs: "Jobs it stops",
	held: "Held back by the looks",
	state: {
		request: "waits for your answer",
		waiting: "waits for a person",
		failed: "failed",
		stopped: "stopped",
		reported: "reported, to be checked",
	} satisfies Record<Brief["needs"][number]["state"], string>,
	more: (n: number) => `and ${n} more`,
	change: ({ kind, number, title, about, more }: HeldLine): string => {
		const name = `Pull request #${number} ${quote(title)}`;
		if (kind === "pull") return `${name} was ${about || "changed"}`;
		if (kind === "review") return `${name} asks for your review`;
		if (kind === "changes") return `${name}, your own: ${quote(about)} requested changes`;
		if (kind === "run")
			return `Run ${quote(title)} failed on ${number > 0 ? `your pull request #${number}` : `the branch ${quote(about)}`}`;
		if (kind === "refs") return `New or moved branches and tags: ${title}${more > 0 ? ` and ${more} more` : ""}`;
		return quote(title);
	},
};

const PULL: Record<string, string> = { opened: "vừa được mở", merged: "đã được gộp", closed: "đã đóng" };
const vi: typeof en = {
	title: "Bản tin hằng ngày",
	line: "Mỗi ngày một tin ngắn trong phiên riêng của điều phối viên: việc cần bạn, việc đã xong, việc đang làm và những gì phần theo dõi dự án giữ lại. Không gọi mô hình. Tin này thay cho bản tóm tắt hằng ngày của phần theo dõi. Điều phối viên đang tạm dừng thì không gửi; “Dừng mọi việc” không ngăn bản tin.",
	ownerOnly: "Chỉ chủ sở hữu của Pi này mới thấy và bật được bản tin hằng ngày.",
	nobody: "Ở đây chưa có điều phối viên nào để gửi bản tin.",
	from: (name) => `Bản tin từ ${name}`,
	time: "Giờ gửi bản tin",
	zone: (zone) => `Múi giờ: ${zone}`,
	language: "Ngôn ngữ của bản tin",
	show: "Cho tôi xem thử ngay",
	nothing: "Hiện không có gì để báo, nên sẽ không có tin nào được gửi.",
	next: (at) => `Lần tới: ${at}`,
	last: (at) => `Lần gần nhất: ${at}`,
	why: {
		paused: "Chưa gửi được: điều phối viên đang tạm dừng.",
		"not-owner": "Chưa gửi được: người đã bật không còn là chủ sở hữu. Hãy tắt rồi bật lại.",
		"no-session":
			"Chưa gửi được: không có phiên nào đang mở giữ điều phối viên này. Hãy giao cho nó một phiên trên trang của nó.",
		"not-alone":
			"Chưa gửi được: mọi phiên của điều phối viên này đều có người khác mở được. Cần một phiên chỉ mình bạn mở được.",
	},
	broken: (why) => `Lần thử gần nhất bị lỗi và sẽ được thử lại: ${why}`,
	needs: "Cần bạn",
	unnamed: "Có việc đang chờ bạn",
	done: "Đã xong từ lần trước",
	working: "Đang làm",
	stopping: "đang dừng",
	allStopped: (at) => `Nút Dừng mọi việc được bấm lúc ${at}. Nút “Tiếp tục” trong phần Coordinator sẽ gỡ lệnh dừng.`,
	stoppedJobs: "Những việc nút này dừng",
	held: "Phần theo dõi giữ lại",
	state: {
		request: "chờ bạn trả lời",
		waiting: "chờ người trả lời",
		failed: "bị lỗi",
		stopped: "đã dừng",
		reported: "đã báo cáo, chờ kiểm tra",
	},
	more: (n) => `và ${n} mục nữa`,
	change: ({ kind, number, title, about, more }) => {
		const name = `Pull request #${number} ${quote(title)}`;
		if (kind === "pull") return `${name} ${PULL[about] ?? "đã thay đổi"}`;
		if (kind === "review") return `${name} chờ bạn xem xét`;
		if (kind === "changes") return `${name} của bạn: ${quote(about)} yêu cầu sửa`;
		if (kind === "run")
			return `Lượt chạy ${quote(title)} bị lỗi trên ${number > 0 ? `pull request #${number} của bạn` : `nhánh ${quote(about)}`}`;
		if (kind === "refs") return `Nhánh và thẻ mới hoặc đã đổi: ${title}${more > 0 ? ` và ${more} mục nữa` : ""}`;
		return quote(title);
	},
};

export const wordsIn = (language: Language) => (language === "vi" ? vi : en);

/** `at` by the clock the brief goes by, not the reader's. */
export const timeIn = (at: number, { language, zone }: Pick<Brief, "language" | "zone">): string =>
	new Intl.DateTimeFormat(language, { dateStyle: "medium", timeStyle: "short", timeZone: zone }).format(at);
