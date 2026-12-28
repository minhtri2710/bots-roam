// What the calendar's part of a coordinator's page says.
import { formatTime } from "@earendil-works/pi-roam/v1";
import { botsPlugin } from "../plugin.ts";
import { AHEAD_DAYS } from "./contract.ts";

const when = (at: number) => formatTime(at, { dateStyle: "medium", timeStyle: "short" });

const en = {
	calendar: "Google Calendar",
	line: "This coordinator can read the calendar and change nothing in it.",
	off: "No calendar is connected.",
	noTemporal: "The Node that runs this Pi lacks something calendars need (Temporal), so none can be read here.",
	connect: "Connect",
	replace: "Replace link",
	test: "Test",
	remove: "Remove",
	cancel: "Cancel",
	works: (at: number) => `Connected. Last read ${when(at)}.`,
	notYet: "Connected, not read yet.",
	stale: (at: number) =>
		`Until it works again, what was read ${when(at)} is used, and the coordinator is told how old it is.`,
	missed: (n: number) =>
		`Events of the next ${AHEAD_DAYS} days that can't be placed: ${n}. The coordinator is told not to call these days free.`,
	"unknown-repeat": "A repeat rule isn't known here.",
	"unknown-time-zone": "A time zone isn't known here.",
	unreadable: "An event can't be read.",
	"too-much": "The calendar is too much to go through whole.",
	offline: "Google can't be reached from this Pi.",
	slow: "Reading it took too long.",
	refused: "Google refused the link. If you reset it there, paste the new one.",
	moved: "Google sent the request to another address. That isn't followed.",
	failed: "Google answered with an error. Try again later.",
	"too-large": "The calendar is too large to read.",
	"not-calendar": "What came from Google isn't a whole calendar.",
	lost: "The link can't be read from Pi's Secrets any more. Paste it again.",
	other: "Another owner connected it. Only sessions that they alone can open may read it.",
	link: "Secret address in iCal format",
	linkHint: "It is kept in Pi's Secrets and never shown again.",
	where: 'On a computer: Google Calendar, Settings, your calendar on the left, Integrate calendar, then copy "Secret address in iCal format".',
	help: "Google's help",
	key: "Whoever has this link can read the calendar. Never put it into a chat.",
	reads: "What the coordinator reads goes to its model provider and stays in that conversation. It reads only in a session nobody but you can open. What it writes into a job can repeat an event: once you allow the job, everyone who can open the project sees it.",
	jobs: "Once a session has read the calendar, whatever lasts waits for your yes until the session is deleted: what it wants to remember, pausing a bot, opening or closing a job, also where jobs open by themselves. A session that is given its words asks too.",
	reset: "To make a link useless everywhere, press Reset at Google, in the same place as the secret address.",
	removeTitle: "Remove the calendar",
	removeText:
		"The link and everything kept from the calendar are deleted here. What a coordinator already read stays in its conversations. The link itself works until you reset it at Google.",
	notAnAddress:
		"This isn't the secret iCal address of a Google calendar. It begins with https://calendar.google.com/calendar/ical/ and ends with /basic.ics.",
};
const vi: typeof en = {
	calendar: "Google Lịch",
	line: "Điều phối viên này đọc được lịch và không thay đổi gì trong đó.",
	off: "Chưa kết nối lịch nào.",
	noTemporal: "Node đang chạy Pi này thiếu một phần cần để đọc lịch (Temporal), nên ở đây không đọc được lịch nào.",
	connect: "Kết nối",
	replace: "Thay liên kết",
	test: "Kiểm tra",
	remove: "Gỡ bỏ",
	cancel: "Hủy",
	works: (at) => `Đã kết nối. Đọc lần cuối ${when(at)}.`,
	notYet: "Đã kết nối, chưa đọc lần nào.",
	stale: (at) =>
		`Cho đến khi đọc lại được, bản đọc lúc ${when(at)} vẫn được dùng, và điều phối viên được báo bản đó cũ bao lâu.`,
	missed: (n) =>
		`Số sự kiện trong ${AHEAD_DAYS} ngày tới không xếp được vào ngày nào: ${n}. Điều phối viên được dặn không coi những ngày này là trống.`,
	"unknown-repeat": "Có quy tắc lặp lại không nhận ra được ở đây.",
	"unknown-time-zone": "Có múi giờ không nhận ra được ở đây.",
	unreadable: "Có sự kiện không đọc được.",
	"too-much": "Lịch quá nặng nên không xem hết được.",
	offline: "Pi này không kết nối được với Google.",
	slow: "Đọc lịch mất quá nhiều thời gian.",
	refused: "Google từ chối liên kết. Nếu bạn đã đặt lại liên kết ở đó, hãy dán liên kết mới.",
	moved: "Google chuyển yêu cầu sang địa chỉ khác. Bots không đi theo.",
	failed: "Google báo lỗi. Hãy thử lại sau.",
	"too-large": "Lịch quá lớn nên không đọc được.",
	"not-calendar": "Dữ liệu Google gửi về không phải một lịch trọn vẹn.",
	lost: "Không còn đọc được liên kết từ kho bí mật của Pi. Hãy dán lại.",
	other: "Một chủ sở hữu khác đã kết nối lịch này. Chỉ phiên mà riêng người đó mở được mới đọc được lịch.",
	link: "Địa chỉ bí mật ở định dạng iCal",
	linkHint: "Liên kết được giữ trong kho bí mật của Pi và không bao giờ hiện lại.",
	where: 'Trên máy tính: Google Lịch, Cài đặt, chọn lịch của bạn ở bên trái, Tích hợp lịch, rồi sao chép "Địa chỉ bí mật ở định dạng iCal".',
	help: "Trợ giúp của Google",
	key: "Ai có liên kết này đều đọc được lịch. Đừng bao giờ dán nó vào cuộc trò chuyện.",
	reads: "Những gì điều phối viên đọc sẽ gửi đến nhà cung cấp mô hình của nó và nằm lại trong cuộc trò chuyện đó. Nó chỉ đọc trong phiên mà ngoài bạn không ai mở được. Những gì nó viết cho một việc có thể nhắc lại một sự kiện: khi bạn đồng ý mở việc đó, ai mở được dự án đều thấy.",
	jobs: "Khi một phiên đã đọc lịch, mọi thay đổi có tác dụng lâu dài đều chờ bạn đồng ý cho đến khi phiên bị xóa: điều phiên muốn ghi nhớ, tạm dừng bot, mở hay đóng việc, kể cả ở nơi việc được tự mở. Phiên nào nhận được lời của phiên đó cũng sẽ hỏi bạn.",
	reset: "Để liên kết mất tác dụng ở mọi nơi, hãy nhấn Đặt lại tại Google, cùng chỗ với địa chỉ bí mật.",
	removeTitle: "Gỡ bỏ lịch",
	removeText:
		"Liên kết và mọi thứ giữ lại từ lịch sẽ bị xóa ở đây. Những gì điều phối viên đã đọc vẫn nằm trong các cuộc trò chuyện của nó. Bản thân liên kết còn dùng được cho đến khi bạn đặt lại nó tại Google.",
	notAnAddress:
		"Đây không phải địa chỉ iCal bí mật của Google Lịch. Địa chỉ đó bắt đầu bằng https://calendar.google.com/calendar/ical/ và kết thúc bằng /basic.ics.",
};

export const messages = botsPlugin.messages<typeof en, "calendar">({ en, vi }, "calendar");
