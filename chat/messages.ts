// What the chat's own places say: the rail's rows, the button that stands in for the rail, and the microphone's short line.
import type { CatalogShape } from "@earendil-works/pi-roam/v1";
import { botsPlugin } from "../plugin.ts";

const en = {
	page: "Whole page",
	startChat: "Press to start a chat",
	noChat: "No chat you can open",
	openNow: "Open now",
	bots: "Bots",
	waits: (n: string) => `${n} waiting for you`,
	unread: "What waits for you couldn't be read",
	giveChat: "Start a chat",
	noSession: (name: string) => `${name} has no chat you can open yet.`,
	noCoordinator:
		"There is no coordinator yet. It hands work to your projects and tells you what came of it. You talk to it here.",
	makeCoordinator: "Make a coordinator",
	coordinatorName: "Coordinator",
	greeting: (name: string) => `I'm ${name}. What should I take care of?`,
	allBots: "All bots and coordinators",
	allBotsLine: "See them on one page, and make a new coordinator there.",

	otherJobs: "Other jobs",

	details: "About the microphone",
	first: "Your recording goes to the Mac Pi runs on, which turns it into text and deletes it. The text you send goes to the coordinator's model provider.",
	start: "Start talking",
	written: "Written, not sent",
	nothingHeard: "No words heard",
	noMicrophone: "Microphone not allowed",
	notWritten: "Couldn't be written down",
	failed: "That didn't work",
	hexFailed: "Written by macOS, not Hex",
	notSpoken: "Answer not spoken",
	spokenLanguage: "Spoken language",
	vi: "Vietnamese",
	en: "English",
	languageFor: (place: string) => `For everyone in ${place}. A change ends talking live.`,
};
const vi: CatalogShape<typeof en> = {
	page: "Trang đầy đủ",
	startChat: "Bấm để bắt đầu trò chuyện",
	noChat: "Không có cuộc trò chuyện nào bạn mở được",
	openNow: "Đang mở",
	bots: "Bot",
	waits: (n) => `${n} mục đang chờ bạn`,
	unread: "Không đọc được những gì đang chờ bạn",
	giveChat: "Bắt đầu trò chuyện",
	noSession: (name) => `${name} chưa có cuộc trò chuyện nào bạn mở được.`,
	noCoordinator:
		"Chưa có điều phối viên nào. Điều phối viên giao việc cho các dự án của bạn và báo lại kết quả. Bạn trò chuyện với nó ở đây.",
	makeCoordinator: "Tạo điều phối viên",
	coordinatorName: "Điều phối viên",
	greeting: (name) => `Tôi là ${name}. Bạn muốn giao cho tôi việc gì?`,
	allBots: "Mọi bot và điều phối viên",
	allBotsLine: "Xem tất cả trên một trang và tạo điều phối viên mới ở đó.",

	otherJobs: "Việc khác",

	details: "Về micro",
	first: "Bản ghi âm được gửi đến máy Mac chạy Pi, chuyển thành chữ ở đó rồi xoá. Phần chữ bạn gửi sẽ đến nhà cung cấp mô hình của điều phối viên.",
	start: "Bắt đầu nói",
	written: "Đã ghi, chưa gửi",
	nothingHeard: "Không nghe thấy lời nào",
	noMicrophone: "Micro chưa được phép",
	notWritten: "Không ghi lại được",
	failed: "Không thực hiện được",
	hexFailed: "macOS đã ghi, không phải Hex",
	notSpoken: "Không đọc được câu trả lời",
	spokenLanguage: "Ngôn ngữ nói",
	vi: "Tiếng Việt",
	en: "Tiếng Anh",
	languageFor: (place) => `Cho mọi người ở ${place}. Khi đổi, cuộc nói chuyện trực tiếp sẽ kết thúc.`,
};

export const messages = botsPlugin.messages<typeof en, "chat">({ en, vi }, "chat");
