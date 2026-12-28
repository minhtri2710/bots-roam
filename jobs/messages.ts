// What sending a reported job back, and what a job changed, say on the page.
import { botsPlugin } from "../plugin.ts";

const en = {
	sendBack: "Send back",
	backTitle: (title: string) => `Send "${title}" back?`,
	backText:
		"The job goes on in the same session. Your note is sent there as your message, and the report stays under Details.",
	backNote: "What is still missing?",
	cancel: "Cancel",
	earlier: (name: string, when: string) => `Earlier report, sent back by ${name} ${when}`,
	backWrote: "Note",
	changed: (branch: string, files: number, plus: number, minus: number, isPart: boolean) =>
		`Changes on ${branch || "no branch"}: ${files} ${files === 1 ? "file" : "files"}, ${isPart ? "at least " : ""}+${plus} −${minus}`,
	noChanges: (branch: string) => `No changes on ${branch || "no branch"} yet`,
	changedFolder: (path: string, files: number) => `${path}/ (${files} new files)`,
	changedMore: (n: number) => `${n} more in the diff`,
	changesShared:
		"What it changed can't be told apart: its session works in the project's own folder, where other changes may be too.",
	changesNoBase: "What it changed can't be shown: Pi finds no main branch to compare its branch with.",
	changesUnread: (why: string) => `What it changed can't be read: ${why}`,
	backEmpty: "Write what is still missing.",
	backGone: "This job isn't there for you any more.",
	backHidden:
		"The coordinator can't see this job's session any more, so nothing was sent. You can write in that session yourself.",
	backUnsent:
		"The note this job was sent back with was not sent: the coordinator could no longer see the session. It is under Details.",
	backLetGo: "The session that asked for this job no longer has the coordinator, so the job can't go on.",
	backPaused: "The bot or the coordinator is paused. Resume it first, then send the job back.",
	backOff: "Jobs are off in this project. Turn them on first, then send the job back.",
	backStopping: "Its work is still being stopped. Try again in a moment.",
	backChanged:
		"The job changed since you opened this, so nothing was sent. Copy your note, close this and look again.",
	backFull: "The project has as many open jobs as it may have. Close one first.",
	backDay: "The coordinator has had all its jobs for 24 hours. Try again later.",
};
const vi: typeof en = {
	sendBack: "Trả lại",
	backTitle: (title) => `Trả lại "${title}"?`,
	backText:
		"Việc được làm tiếp trong cùng phiên. Ghi chú của bạn được gửi vào đó như tin nhắn của bạn, còn báo cáo vẫn xem được trong Chi tiết.",
	backNote: "Còn thiếu gì?",
	cancel: "Hủy",
	earlier: (name, when) => `Báo cáo trước, ${name} trả lại lúc ${when}`,
	backWrote: "Ghi chú",
	changed: (branch, files, plus, minus, isPart) =>
		`Thay đổi trên ${branch || "không có nhánh"}: ${files} tệp, ${isPart ? "ít nhất " : ""}+${plus} −${minus}`,
	noChanges: (branch) => `Chưa có thay đổi trên ${branch || "không có nhánh"}`,
	changedFolder: (path, files) => `${path}/ (${files} tệp mới)`,
	changedMore: (n) => `Còn ${n} mục trong phần so sánh`,
	changesShared:
		"Không tách riêng được những gì việc này đã đổi: phiên của nó làm ngay trong thư mục của dự án, nơi có thể có cả thay đổi khác.",
	changesNoBase: "Không hiện được những gì việc này đã đổi: Pi không tìm thấy nhánh chính để so sánh.",
	changesUnread: (why) => `Không đọc được những gì việc này đã đổi: ${why}`,
	backEmpty: "Hãy viết còn thiếu gì.",
	backGone: "Bạn không còn thấy được việc này.",
	backHidden:
		"Điều phối viên không còn thấy được phiên của việc này, nên chưa gửi gì. Bạn có thể tự viết trong phiên đó.",
	backUnsent:
		"Ghi chú khi trả lại việc này chưa được gửi: điều phối viên không còn thấy được phiên. Ghi chú nằm trong Chi tiết.",
	backLetGo: "Phiên đã giao việc này không còn điều phối viên, nên không thể làm tiếp.",
	backPaused: "Bot hoặc điều phối viên đang tạm dừng. Hãy cho chạy lại trước, rồi trả lại việc.",
	backOff: "Dự án này đang tắt việc. Hãy bật lên trước, rồi trả lại việc.",
	backStopping: "Việc này vẫn đang được dừng. Hãy thử lại sau giây lát.",
	backChanged: "Việc đã thay đổi từ khi bạn mở, nên chưa gửi gì. Hãy chép lại ghi chú, đóng khung này và xem lại.",
	backFull: "Dự án đã có đủ số việc được mở cùng lúc. Hãy đóng bớt một việc trước.",
	backDay: "Điều phối viên đã dùng hết số việc trong 24 giờ. Hãy thử lại sau.",
};

export const messages = botsPlugin.messages<typeof en, "jobs">({ en, vi }, "jobs");
