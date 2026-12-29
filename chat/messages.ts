// What the chat's own places say: the rail's rows and the button that stands in for the rail.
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
};

export const messages = botsPlugin.messages<typeof en, "chat">({ en, vi }, "chat");
