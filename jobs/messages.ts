// What sending a reported job back, and what a job changed, say on the page.
import { botsPlugin } from "../plugin.ts";

const en = {
	sendBack: "Send back",
	backTitle: (title: string) => `Send "${title}" back?`,
	backTitleGone: "Send this job back?",
	backText:
		"The job goes on in the same session. Your note is sent there as your message, and the report stays under Details.",
	backNote: "What is still missing?",
	cancel: "Cancel",
	earlier: (name: string, when: string) => `Earlier report, sent back by ${name} ${when}`,
	backWrote: "Note",
	backNotSent: "Note, not sent",
	changed: (branch: string) => (branch ? `Changes on ${branch}` : "Changes, on no branch"),
	changesApart:
		"What it changed can't be told apart: its session works in no git worktree known to be made for it, so other changes may be there too.",
	changesUnread: "What it changed can't be read now.",
	backEmpty: "Write what is still missing.",
	backGone: "This job isn't there for you any more.",
	backHidden:
		"The coordinator can't see this job's session any more, so nothing was sent. You can write in that session yourself.",
	backUnsent: "The note this job was sent back with was not sent. It is under Details.",
	backLetGo: "The session that asked for this job no longer has the coordinator, so the job can't go on.",
	backPaused: "The bot or the coordinator is paused. Resume it first, then send the job back.",
	backOff: "Jobs are off in this project. Turn them on first, then send the job back.",
	backStopping: "Its work is still being stopped. Try again in a moment.",
	modelNotOffered: "New sessions of this project aren't offered this model.",
	modelNotAtLevel: "This model doesn't run at this thinking level.",
	allowOver: "Only a job that has begun and isn't over can be allowed more.",
	modelStays: "This job was approved or has its session already, so its model stays as it is.",
	backChanged:
		"The job changed since you opened this, so nothing was sent. Copy your note, close this and look again.",
};
const vi: typeof en = {
	sendBack: "Trả lại",
	backTitle: (title) => `Trả lại "${title}"?`,
	backTitleGone: "Trả lại việc này?",
	backText:
		"Việc được làm tiếp trong cùng phiên. Ghi chú của bạn được gửi vào đó như tin nhắn của bạn, còn báo cáo vẫn xem được trong Chi tiết.",
	backNote: "Còn thiếu gì?",
	cancel: "Hủy",
	earlier: (name, when) => `Báo cáo trước, ${name} trả lại lúc ${when}`,
	backWrote: "Ghi chú",
	backNotSent: "Ghi chú, chưa được gửi",
	changed: (branch) => (branch ? `Thay đổi trên ${branch}` : "Thay đổi, không có nhánh"),
	changesApart:
		"Không tách riêng được những gì việc này đã đổi: không rõ phiên của nó có làm trong git worktree tạo riêng cho việc này hay không, nên ở đó có thể có cả thay đổi khác.",
	changesUnread: "Hiện không đọc được những gì việc này đã đổi.",
	backEmpty: "Hãy viết còn thiếu gì.",
	backGone: "Bạn không còn thấy được việc này.",
	backHidden:
		"Điều phối viên không còn thấy được phiên của việc này, nên chưa gửi gì. Bạn có thể tự viết trong phiên đó.",
	backUnsent: "Ghi chú khi trả lại việc này chưa được gửi. Ghi chú nằm trong Chi tiết.",
	backLetGo: "Phiên đã giao việc này không còn điều phối viên, nên không thể làm tiếp.",
	backPaused: "Bot hoặc điều phối viên đang tạm dừng. Hãy cho chạy lại trước, rồi trả lại việc.",
	backOff: "Dự án này đang tắt việc. Hãy bật lên trước, rồi trả lại việc.",
	backStopping: "Việc này vẫn đang được dừng. Hãy thử lại sau giây lát.",
	modelNotOffered: "Phiên mới của dự án này không dùng được model đó.",
	modelNotAtLevel: "Model này không chạy ở mức suy nghĩ đó.",
	allowOver: "Chỉ việc đã bắt đầu và chưa kết thúc mới cho phép thêm được.",
	modelStays: "Việc này đã được đồng ý hoặc đã có phiên, nên model giữ nguyên.",
	backChanged: "Việc đã thay đổi từ khi bạn mở, nên chưa gửi gì. Hãy chép lại ghi chú, đóng khung này và xem lại.",
};

export const messages = botsPlugin.messages<typeof en, "jobs">({ en, vi }, "jobs");
