// What the notices' part of the settings says.
import { formatTime } from "@earendil-works/pi-roam/v1";
import { botsPlugin } from "../plugin.ts";

const DAY: Intl.DateTimeFormatOptions = { dateStyle: "medium" };

const en = {
	notices: "Notices on your devices",
	what: "A notice comes, also when Pi is closed, when something new waits for you in Bots or in a coordinator's session, and when a coordinator finished an answer nobody has seen. While “Every question that waits for me” is on, also when a question waits in any other session you can open. Pressing it opens the place. It never approves or answers anything.",
	limits: (perDay: number, from: string, to: string) =>
		`${from === to ? "No quiet hours" : `None from ${from} to ${to}`}, and at most ${perDay} in 24 hours, and as many again of other sessions' questions while those are on: the numbers of the looks above, counted apart from them.`,
	leaves:
		"What leaves this machine: each notice, encrypted for that device alone, goes to the push service of its browser's maker: Apple for Safari and iPhone, Google for Chrome, Mozilla for Firefox, Microsoft for Edge. They can't read it. They see when it is sent, its size, the device's push address, this machine's internet address, and the address you opened Pi at.",
	thisDevice: "This device",
	on: "Notices are on",
	off: "Notices are off",
	turnOn: "Notify this device",
	checking: "Looking whether this browser can show notices…",
	insecure:
		"Browsers allow notices only over https, or on the machine Pi runs on. The README of Bots says how to set that up.",
	blocked: "Notices from Pi are blocked in this browser's settings. Allow them there, then come back.",
	iphone:
		"On an iPhone or iPad, first add Pi to the Home Screen (Share, then Add to Home Screen), and open it from there.",
	unsupported: "This browser can't show notices of a closed page.",
	dismissed: "The browser gave no permission. Press again and choose Allow.",
	subscribeFailed: "This browser could not sign up at its push service. Try again later.",
	badService: "This browser's push service isn't one Bots knows, so nothing is sent to it.",
	noSignIn: "Notices need a sign-in of Pi's own, which this page doesn't have.",
	tooMany: "You have 10 devices already. Remove one first.",
	devices: "Your devices",
	devicesLine: "Only you see them. Signing a device out ends its notices.",
	noDevices: "None yet.",
	aBrowser: "A browser",
	here: "this device",
	added: (at: number) => `added ${formatTime(at, DAY)}`,
	test: "Send a test",
	testTo: (name: string) => `Send a test to ${name}`,
	sent: "Test sent. It should show in a moment.",
	failed: (why: string) => `The push service didn't take it (${why}).`,
	lastFailed: (why: string) => `The last notice failed (${why})`,
	gone: "That device was no longer signed up, so it is removed.",
	remove: "Remove",
	removeName: (name: string) => `Remove ${name}`,
	removeAsk: (name: string) => `Remove ${name}?`,
	removeWhat: "It gets no more notices.",
	every: "Every question that waits for me",
	everyLine:
		"Off: only those of Bots, its coordinators and jobs. On: also those of any other session you can open, from now on. A notice of these never says what is asked, and at most as many a day come as of the others, counted apart.",
	details: "Show details",
	detailsLine:
		"Off: a notice only says that something waits. On: also what, such as a question or a job's title, which whoever sees the lock screen can read.",
};

export const messages = botsPlugin.messages<typeof en, "notices">({ en }, "notices");
/** What is said of the choice "every", here and above it, is in Vietnamese too; the rest stays English. */
const vi = {
	what: "Thông báo đến, cả khi Pi đang đóng, khi có việc mới đang chờ bạn trong Bots hoặc trong phiên của một điều phối viên, và khi một điều phối viên đã trả lời xong mà chưa ai xem. Khi “Mọi câu hỏi đang chờ tôi” đang bật, cả khi có câu hỏi đang chờ ở phiên khác mà bạn mở được. Nhấn vào thông báo sẽ mở đúng chỗ đó. Thông báo không bao giờ tự đồng ý hay trả lời điều gì.",
	limits: (perDay: number, from: string, to: string) =>
		`${from === to ? "Không có giờ yên lặng" : `Không có thông báo từ ${from} đến ${to}`}, nhiều nhất ${perDay} thông báo trong 24 giờ, và thêm chừng ấy cho câu hỏi của các phiên khác khi chúng được bật: theo các con số của những lần xem ở trên, nhưng đếm riêng.`,
	every: "Mọi câu hỏi đang chờ tôi",
	everyLine:
		"Tắt: chỉ câu hỏi của Bots, của các điều phối viên và công việc của họ. Bật: từ lúc này, cả câu hỏi của mọi phiên khác mà bạn mở được. Thông báo về những câu hỏi này không bao giờ nói nội dung, và mỗi ngày đến nhiều nhất bằng số thông báo kia, được đếm riêng.",
};
export const vietnamese = { namespace: messages.namespace, locale: "vi", messages: vi };
