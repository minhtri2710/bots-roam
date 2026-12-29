// What the live mode says.
import type { CatalogShape } from "@earendil-works/pi-roam/v1";
import { botsPlugin } from "../plugin.ts";

const en = {
	first: "The microphone stays on until you press the button again. When you pause, what you said is sent; before that you have a second to cancel or to go on speaking.",
	privacy:
		"While it is on, the sound goes to the Mac Pi runs on and is turned into text there. It isn't kept. The text goes to the coordinator's model provider.",
	privacyHex:
		"While it is on, the sound goes to the Mac Pi runs on. macOS turns it into text there, and so does Hex, from a file of each turn that is then deleted. The text goes to the coordinator's model provider.",
	hint: "Press to talk freely, and press again to end. A pause sends what you said. Requests are answered with their buttons only, never by voice.",
	talk: "Talk live",
	end: "End talking",
	on: "Microphone on",
	starting: "Getting ready…",
	notYet: "The microphone is still off. Speak when it says Microphone on.",
	listening: "Listening",
	sending: "Sending…",
	thinking: "Waiting for the answer",
	speaking: "Reading the answer",
	cancel: "Cancel",
	interrupt: "Stop reading",
	over: "You can talk over the answer.",
	notOver: "It doesn't listen while it reads. Press Stop reading to talk.",
	unsure: "Not sent: it may have heard itself. The text is in the message box.",
	notSent: "Not sent. The text is in the message box.",
	silence: "Ended after a long silence",
	hidden: "Ended, as the page was hidden",
	connection: "Ended, as the connection was lost",
	microphone: "Ended, as the microphone was taken away",
	noMicrophone: "Microphone not allowed",
	taken: "Ended, as you started it elsewhere",
	lost: "Ended, as no sound arrived",
	off: "Ended, as the settings, your rights or the view changed",
	failed: "Talking live failed.",
	records: "The button records now.",
	recordsForNow:
		"Talking live failed, so the button records for now. Opening the chat again checks once more whether you can talk live.",
};
const vi: CatalogShape<typeof en> = {
	first: "Micro bật cho đến khi bạn bấm nút lần nữa. Khi bạn ngừng nói, lời bạn vừa nói sẽ được gửi; trước đó bạn có một giây để huỷ hoặc nói tiếp.",
	privacy:
		"Khi micro bật, âm thanh được gửi đến máy Mac chạy Pi và chuyển thành chữ ở đó, không được lưu lại. Phần chữ sẽ đến nhà cung cấp mô hình của điều phối viên.",
	privacyHex:
		"Khi micro bật, âm thanh được gửi đến máy Mac chạy Pi. macOS chuyển nó thành chữ ở đó, và Hex cũng vậy, từ một tệp của mỗi lượt nói rồi tệp bị xoá. Phần chữ sẽ đến nhà cung cấp mô hình của điều phối viên.",
	hint: "Bấm để nói tự do, bấm lần nữa để kết thúc. Khi bạn ngừng nói, lời bạn được gửi đi. Yêu cầu chỉ được trả lời bằng nút, không bao giờ bằng giọng nói.",
	talk: "Nói chuyện trực tiếp",
	end: "Kết thúc nói chuyện",
	on: "Micro đang bật",
	starting: "Đang chuẩn bị…",
	notYet: "Micro chưa bật. Hãy nói khi thấy Micro đang bật.",
	listening: "Đang nghe",
	sending: "Đang gửi…",
	thinking: "Đang chờ câu trả lời",
	speaking: "Đang đọc câu trả lời",
	cancel: "Huỷ",
	interrupt: "Ngừng đọc",
	over: "Bạn có thể nói chen vào khi đang đọc.",
	notOver: "Khi đang đọc thì không nghe. Bấm Ngừng đọc để nói.",
	unsure: "Chưa gửi: có thể máy đã nghe chính nó. Phần chữ nằm trong ô tin nhắn.",
	notSent: "Chưa gửi. Phần chữ nằm trong ô tin nhắn.",
	silence: "Đã kết thúc sau một lúc im lặng",
	hidden: "Đã kết thúc vì trang bị ẩn",
	connection: "Đã kết thúc vì mất kết nối",
	microphone: "Đã kết thúc vì micro bị ngắt",
	noMicrophone: "Micro chưa được cho phép",
	taken: "Đã kết thúc vì bạn bắt đầu ở nơi khác",
	lost: "Đã kết thúc vì không nhận được âm thanh",
	off: "Đã kết thúc vì cài đặt, quyền của bạn hoặc phần hiển thị đã thay đổi",
	failed: "Không nói trực tiếp được.",
	records: "Giờ nút này sẽ ghi âm.",
	recordsForNow:
		"Không nói trực tiếp được nên tạm thời nút này sẽ ghi âm. Khi bạn mở lại cuộc trò chuyện, hệ thống sẽ kiểm tra lại xem có nói trực tiếp được không.",
};

export const liveMessages = botsPlugin.messages<typeof en, "live">({ en, vi }, "live");
