// What the live mode says.
import type { CatalogShape } from "@earendil-works/pi-roam/v1";
import { botsPlugin } from "../plugin.ts";

const en = {
	first: "The microphone stays on until you press the button again. When you pause, what you said is sent; before that you have a second to go on speaking. Pressing the button ends it at any time and drops what isn't sent.",
	privacy:
		"While it is on, the sound goes to the Mac Pi runs on and is turned into text there. It isn't kept. The text goes to the coordinator's model provider.",
	privacyHex:
		"While it is on, the sound goes to the Mac Pi runs on. macOS turns it into text there, and so does Hex, from a file of each turn that is then deleted. The text goes to the coordinator's model provider.",
	hint: "Press to talk freely, and press again to end: that also stops the reading and drops what isn't sent. A pause sends what you said. Requests are answered with their buttons only, never by voice.",
	talk: "Talk live",
	end: "End talking",
	on: "Microphone on",
	ready: "Getting ready…",
	starting: "Getting ready, the microphone is still off",
	listening: "Microphone on, listening",
	sending: "Microphone on, about to send",
	thinking: "Microphone on, waiting for the answer",
	speaking: "Microphone on, reading the answer, not listening now",
	over: "Microphone on, reading the answer, you can talk over it",
	kept: "Not sent, it is in the message box",
	unsure: "Not sent: it may have heard itself. The text is in the message box.",
	notSent: "Not sent. The text is in the message box.",
	silence: "Ended after a long silence",
	hidden: "Ended, as the page was hidden",
	connection: "Ended, as the connection was lost",
	microphone: "Ended, as the microphone went away",
	noMicrophone: "Microphone not allowed",
	taken: "Ended, as you started it elsewhere",
	lost: "Ended, as no sound arrived",
	off: "Ended, as something here changed",
	offMore: "Ended, as the settings, your rights or the view changed",
	failed: "Talking live failed.",
	records: "The button records now.",
	recordsForNow:
		"Talking live failed, so the button records for now. Opening the chat again checks once more whether you can talk live.",
	more: "Right-click or press the up arrow for the spoken language and privacy.",
	recordHint: "Hold to talk, or tap to start and tap again to stop.",
	recordPrivacy:
		"The recording goes to the Mac Pi runs on, is turned into text there and is then deleted. The text you send goes to the coordinator's model provider.",
	recordPrivacyHex:
		"The recording goes to the Mac Pi runs on, is turned into text there by Hex, or by macOS if Hex can't, and is then deleted. The text you send goes to the coordinator's model provider.",
	whenRecording: (line: string) => `Talk: ${line}`,
	whenLive: (line: string) => `Talk live: ${line}`,
};
const vi: CatalogShape<typeof en> = {
	first: "Micro bật cho đến khi bạn bấm nút lần nữa. Khi bạn ngừng nói, lời bạn vừa nói sẽ được gửi; trước đó bạn có một giây để nói tiếp. Bấm nút sẽ kết thúc bất cứ lúc nào và bỏ phần chưa gửi.",
	privacy:
		"Khi micro bật, âm thanh được gửi đến máy Mac chạy Pi và chuyển thành chữ ở đó, không được lưu lại. Phần chữ sẽ đến nhà cung cấp mô hình của điều phối viên.",
	privacyHex:
		"Khi micro bật, âm thanh được gửi đến máy Mac chạy Pi. macOS chuyển nó thành chữ ở đó, và Hex cũng vậy, từ một tệp của mỗi lượt nói rồi tệp bị xoá. Phần chữ sẽ đến nhà cung cấp mô hình của điều phối viên.",
	hint: "Bấm để nói tự do, bấm lần nữa để kết thúc: việc đọc cũng dừng và phần chưa gửi bị bỏ. Khi bạn ngừng nói, lời bạn được gửi đi. Yêu cầu chỉ được trả lời bằng nút, không bao giờ bằng giọng nói.",
	talk: "Nói chuyện trực tiếp",
	end: "Kết thúc nói chuyện",
	on: "Micro đang bật",
	ready: "Đang chuẩn bị…",
	starting: "Đang chuẩn bị, micro chưa bật",
	listening: "Micro đang bật, đang nghe",
	sending: "Micro đang bật, sắp gửi",
	thinking: "Micro đang bật, đang chờ câu trả lời",
	speaking: "Micro đang bật, đang đọc câu trả lời, tạm không nghe",
	over: "Micro đang bật, đang đọc câu trả lời, bạn có thể nói chen vào",
	kept: "Chưa gửi, phần chữ ở ô tin nhắn",
	unsure: "Chưa gửi: có thể máy đã nghe chính nó. Phần chữ nằm trong ô tin nhắn.",
	notSent: "Chưa gửi. Phần chữ nằm trong ô tin nhắn.",
	silence: "Đã kết thúc sau một lúc im lặng",
	hidden: "Đã kết thúc vì trang bị ẩn",
	connection: "Đã kết thúc vì mất kết nối",
	microphone: "Đã kết thúc vì micro bị ngắt",
	noMicrophone: "Micro chưa được cho phép",
	taken: "Đã kết thúc vì bạn bắt đầu ở nơi khác",
	lost: "Đã kết thúc vì không nhận được âm thanh",
	off: "Đã kết thúc vì có thay đổi ở đây",
	offMore: "Đã kết thúc vì cài đặt, quyền của bạn hoặc phần hiển thị đã thay đổi",
	failed: "Không nói trực tiếp được.",
	records: "Giờ nút này sẽ ghi âm.",
	recordsForNow:
		"Không nói trực tiếp được nên tạm thời nút này sẽ ghi âm. Khi bạn mở lại cuộc trò chuyện, hệ thống sẽ kiểm tra lại xem có nói trực tiếp được không.",
	more: "Bấm chuột phải hoặc phím mũi tên lên để xem ngôn ngữ nói và quyền riêng tư.",
	recordHint: "Giữ để nói, hoặc chạm để bắt đầu rồi chạm lần nữa để dừng.",
	recordPrivacy:
		"Bản ghi âm được gửi đến máy Mac chạy Pi, chuyển thành chữ ở đó rồi bị xoá. Phần chữ bạn gửi sẽ đến nhà cung cấp mô hình của điều phối viên.",
	recordPrivacyHex:
		"Bản ghi âm được gửi đến máy Mac chạy Pi, được Hex chuyển thành chữ ở đó, hoặc macOS nếu Hex không làm được, rồi bị xoá. Phần chữ bạn gửi sẽ đến nhà cung cấp mô hình của điều phối viên.",
	whenRecording: (line) => `Nói: ${line}`,
	whenLive: (line) => `Nói chuyện trực tiếp: ${line}`,
};

export const liveMessages = botsPlugin.messages<typeof en, "live">({ en, vi }, "live");
