// What the voice part says on the page.
import type { CatalogShape } from "@earendil-works/pi-roam/v1";
import { botsPlugin } from "../plugin.ts";

/** Why macOS can't turn speech into text, also where Hex was to do it. */
const macos = {
	"old-macos": "macOS can't turn speech into text here: it needs macOS 26 or later on the machine Pi runs on.",
	"no-tools":
		"macOS can't turn speech into text here yet: the Mac Pi runs on needs Apple's Command Line Tools, once (run xcode-select --install there).",
	"no-model": "macOS has no speech model for this language yet.",
	unsupported: "macOS on the machine Pi runs on can't transcribe this language.",
};

const en = {
	...macos,
	voice: "Voice",
	talk: "Talk",
	talkHint: "Hold to talk, or tap to start and tap again to stop.",
	stopTalking: "Stop and write it down",
	starting: "Waiting for the microphone…",
	recording: (seconds: number) => `Recording, ${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`,
	discard: "Discard",
	writing: "Writing it down…",
	written: "Written into the message box. Nothing is sent until you press Send.",
	nothingHeard: "No words were heard.",
	noMicrophone: "The browser didn't let this page use a microphone. Allow it in the browser's settings for this page.",
	speaking: "Speaking the answer",
	stopSpeaking: "Stop",
	play: "Play the answer",
	privacy:
		"The recording goes to the Mac Pi runs on, is turned into text there and is then deleted. The text you send goes to the coordinator's model provider.",
	privacyHex:
		"The recording goes to the Mac Pi runs on, is turned into text there by Hex, or by macOS if Hex can't, and is then deleted. The text you send goes to the coordinator's model provider.",
	hexFailed: "Hex couldn't do it this time, so macOS turned it into text.",
	hearing: "Speech to text by",
	hearingLine:
		"For this whole Pi. Hex is a program on the Mac Pi runs on: the recording stays on that Mac with either. When Hex is missing, slow or fails, macOS does it and the page says so.",
	macos: "macOS",
	hex: "Hex",
	hexMissing: "Hex isn't in the Applications folder of the Mac Pi runs on, so macOS does it.",
	hexBroken: "Hex is on the Mac Pi runs on but doesn't start, so macOS does it.",
	/** `why`: the state macOS is in. */
	neither: (why: string) =>
		`Hex couldn't do it this time, and neither could macOS. ${macos[why as keyof typeof macos] ?? ""}`.trim(),
	adminOnly: "Only an Admin of this Pi can change this.",
	insecure:
		"There is no microphone at this address: browsers allow it only over https, or on the machine Pi runs on itself.",
	"not-macos": "There is no voice here: it needs macOS on the machine Pi runs on.",
	"no-voice": "Answers aren't spoken: this voice isn't installed on the Mac Pi runs on.",
	downloading: "macOS is getting the speech model. This can take some minutes.",
	failed: "Voice doesn't work on the machine Pi runs on.",
	download: "Download",
	downloadLine: "macOS gets the model from Apple and keeps it for the whole Mac.",
	askAdmin: "An Admin of this Pi can download it here.",
	voiceOff: "Voice is off in the settings.",
	busy: "Too much is being transcribed or spoken right now. Try again in a moment.",
	badRecording: "This isn't a recording from this page, or it is too long.",
	notWritten: "The recording couldn't be turned into text.",
	notSpoken: "The answer couldn't be spoken.",
};

const macosVi: typeof macos = {
	"old-macos": "macOS ở đây không chuyển được lời nói thành chữ: máy chạy Pi cần macOS 26 trở lên.",
	"no-tools":
		"macOS ở đây chưa chuyển được lời nói thành chữ: máy Mac chạy Pi cần cài Command Line Tools của Apple một lần (chạy xcode-select --install trên máy đó).",
	"no-model": "macOS chưa có mô hình nhận giọng nói cho ngôn ngữ này.",
	unsupported: "macOS trên máy chạy Pi không ghi lại được ngôn ngữ này.",
};
const vi: CatalogShape<typeof en> = {
	...macosVi,
	voice: "Giọng nói",
	talk: "Nói",
	talkHint: "Giữ để nói, hoặc chạm để bắt đầu và chạm lần nữa để dừng.",
	stopTalking: "Dừng và ghi lại",
	starting: "Đang chờ micro…",
	recording: (seconds) => `Đang ghi âm, ${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`,
	discard: "Huỷ",
	writing: "Đang ghi lại thành chữ…",
	written: "Đã ghi vào ô tin nhắn. Chưa gửi gì cho đến khi bạn bấm Gửi.",
	nothingHeard: "Không nghe thấy lời nào.",
	noMicrophone:
		"Trình duyệt không cho trang này dùng micro. Hãy cho phép trong cài đặt của trình duyệt cho trang này.",
	speaking: "Đang đọc câu trả lời",
	stopSpeaking: "Dừng",
	play: "Đọc câu trả lời",
	privacy:
		"Bản ghi âm được gửi đến máy Mac chạy Pi, chuyển thành chữ ở đó rồi xoá. Phần chữ bạn gửi sẽ đến nhà cung cấp mô hình của điều phối viên.",
	privacyHex:
		"Bản ghi âm được gửi đến máy Mac chạy Pi, được Hex chuyển thành chữ ở đó, hoặc macOS nếu Hex không làm được, rồi xoá. Phần chữ bạn gửi sẽ đến nhà cung cấp mô hình của điều phối viên.",
	hexFailed: "Lần này Hex không làm được, nên macOS đã chuyển thành chữ.",
	hearing: "Chuyển lời nói thành chữ bằng",
	hearingLine:
		"Cho toàn bộ Pi này. Hex là chương trình trên máy Mac chạy Pi: dùng cách nào thì bản ghi âm cũng ở lại máy Mac đó. Khi không có Hex, hoặc Hex chậm hay bị lỗi, macOS làm thay và trang sẽ nói rõ.",
	macos: "macOS",
	hex: "Hex",
	hexMissing: "Hex không có trong thư mục Applications của máy Mac chạy Pi, nên macOS làm thay.",
	hexBroken: "Hex có trên máy Mac chạy Pi nhưng không khởi động được, nên macOS làm thay.",
	neither: (why) =>
		`Lần này Hex không làm được, macOS cũng không. ${macosVi[why as keyof typeof macosVi] ?? ""}`.trim(),
	adminOnly: "Chỉ Admin của Pi này đổi được mục này.",
	insecure: "Ở địa chỉ này không có micro: trình duyệt chỉ cho phép qua https, hoặc trên chính máy chạy Pi.",
	"not-macos": "Ở đây không có giọng nói: máy chạy Pi phải dùng macOS.",
	"no-voice": "Câu trả lời không được đọc lên: máy Mac chạy Pi chưa cài giọng này.",
	downloading: "macOS đang tải mô hình nhận giọng nói. Việc này có thể mất vài phút.",
	failed: "Giọng nói không hoạt động trên máy chạy Pi.",
	download: "Tải về",
	downloadLine: "macOS tải mô hình từ Apple và giữ lại cho cả máy Mac.",
	askAdmin: "Admin của Pi này có thể tải về tại đây.",
	voiceOff: "Giọng nói đang tắt trong cài đặt.",
	busy: "Đang có quá nhiều phần được ghi lại hoặc đọc lên. Hãy thử lại sau giây lát.",
	badRecording: "Đây không phải bản ghi âm từ trang này, hoặc nó quá dài.",
	notWritten: "Không chuyển được bản ghi âm thành chữ.",
	notSpoken: "Không đọc được câu trả lời.",
};

export const messages = botsPlugin.messages<typeof en, "voice">({ en, vi }, "voice");
