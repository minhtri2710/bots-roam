// What the notices' part of the settings says.
import { type CatalogShape, formatTime } from "@earendil-works/pi-roam/v1";
import { botsPlugin } from "../plugin.ts";

const DAY: Intl.DateTimeFormatOptions = { dateStyle: "medium" };

const en = {
	notices: "Notices on your devices",
	what: "A notice comes, also when Pi is closed, when something new waits for you in Bots or in a coordinator's session, and when a coordinator finished an answer nobody has seen. Pressing it opens the place. It never approves or answers anything.",
	limits: (perDay: number, quiet: string) =>
		`${quiet === "" ? "No quiet hours" : `None from ${quiet}`}, and at most ${perDay} in 24 hours: the numbers of the looks above, counted apart from them.`,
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
	details: "Show details",
	detailsLine:
		"Off: a notice only says that something waits. On: also what, such as a question or a job's title, which whoever sees the lock screen can read.",
};

const vi: CatalogShape<typeof en> = {
	notices: "Thông báo trên thiết bị của bạn",
	what: "Thông báo đến cả khi Pi đang đóng: khi có điều mới chờ bạn trong Bots hoặc trong phiên của điều phối viên, và khi điều phối viên trả lời xong mà chưa ai xem. Bấm vào thì mở đúng chỗ. Thông báo không bao giờ đồng ý hay trả lời thay bạn.",
	limits: (perDay, quiet) =>
		`${quiet === "" ? "Không có giờ yên lặng" : `Không gửi từ ${quiet.replace(" to ", " đến ")}`}, và tối đa ${perDay} lần trong 24 giờ: theo các số của phần theo dõi ở trên, nhưng đếm riêng.`,
	leaves:
		"Những gì rời khỏi máy này: mỗi thông báo, mã hoá cho riêng thiết bị đó, đi qua dịch vụ đẩy của hãng làm trình duyệt: Apple cho Safari và iPhone, Google cho Chrome, Mozilla cho Firefox, Microsoft cho Edge. Họ không đọc được nội dung. Họ thấy giờ gửi, kích thước, địa chỉ đẩy của thiết bị, địa chỉ internet của máy này và địa chỉ bạn dùng để mở Pi.",
	thisDevice: "Thiết bị này",
	on: "Đang bật thông báo",
	off: "Đang tắt thông báo",
	turnOn: "Báo cho thiết bị này",
	checking: "Đang xem trình duyệt này có hiện được thông báo không…",
	insecure:
		"Trình duyệt chỉ cho phép thông báo qua https, hoặc trên chính máy chạy Pi. README của Bots chỉ cách thiết lập.",
	blocked: "Cài đặt của trình duyệt này đang chặn thông báo từ Pi. Hãy cho phép ở đó rồi quay lại.",
	iphone:
		"Trên iPhone hoặc iPad, trước hết hãy thêm Pi vào Màn hình chính (Chia sẻ, rồi Thêm vào MH chính) và mở Pi từ đó.",
	unsupported: "Trình duyệt này không hiện được thông báo khi trang đã đóng.",
	dismissed: "Trình duyệt chưa cấp quyền. Hãy bấm lại và chọn Cho phép.",
	subscribeFailed: "Trình duyệt này không đăng ký được với dịch vụ đẩy của nó. Hãy thử lại sau.",
	badService: "Bots không biết dịch vụ đẩy của trình duyệt này, nên không gửi gì đến đó.",
	noSignIn: "Thông báo cần đăng nhập bằng chính Pi, mà trang này không có.",
	tooMany: "Bạn đã có 10 thiết bị. Hãy gỡ bớt một thiết bị trước.",
	devices: "Thiết bị của bạn",
	devicesLine: "Chỉ bạn thấy chúng. Đăng xuất một thiết bị thì thiết bị đó hết nhận thông báo.",
	noDevices: "Chưa có.",
	aBrowser: "Một trình duyệt",
	here: "thiết bị này",
	added: (at) => `thêm ngày ${formatTime(at, DAY)}`,
	test: "Gửi thử",
	testTo: (name) => `Gửi thử đến ${name}`,
	sent: "Đã gửi thử. Thông báo sẽ hiện trong giây lát.",
	failed: (why) => `Dịch vụ đẩy không nhận (${why}).`,
	lastFailed: (why) => `Thông báo gần nhất bị lỗi (${why})`,
	gone: "Thiết bị đó không còn đăng ký nên đã được gỡ.",
	remove: "Gỡ",
	removeName: (name) => `Gỡ ${name}`,
	removeAsk: (name) => `Gỡ ${name}?`,
	removeWhat: "Thiết bị được gỡ sẽ không nhận thông báo nữa.",
	details: "Hiện chi tiết",
	detailsLine:
		"Tắt: thông báo chỉ nói có điều đang chờ. Bật: nói cả nội dung, như câu hỏi hoặc tên việc, mà ai nhìn thấy màn hình khoá cũng đọc được.",
};

export const messages = botsPlugin.messages<typeof en, "notices">({ en, vi }, "notices");
