import { botsPlugin } from "./plugin.ts";

const en = {
	bot: "Bot",
	coordinator: "Coordinator",
	settings: "Bots",
	tickRead: "Read",
	tickWork: "Remember",
	tickFollow: "Follow its jobs",
	tickEdit: "Edit",
	tickEditSettings: "Change the settings",
	entryGone: "Someone removed this entry meanwhile. Nothing was saved.",
	entryChanged: "Someone changed this entry meanwhile. Nothing was saved. Look at it again.",
	noDay: "Not saved: the last day is none there is, or is over already.",
	memoryFull: (most: number, ended: number) =>
		`Not saved: the memory would be larger than ${most.toLocaleString("en")} characters. ${ended === 0 ? "Shorten or remove entries first." : `Remove what has ended first: ${ended === 1 ? "one entry" : `${ended} entries`} marked "Ended".`}`,
	undoFull: (most: number, ended: number) =>
		`Not undone: the memory would be larger than ${most.toLocaleString("en")} characters. ${ended === 0 ? "Shorten or remove entries first" : `Remove what has ended first (${ended === 1 ? "one entry" : `${ended} entries`} marked "Ended")`}, then undo this.`,
	secretPrivateKey:
		"Not saved: this looks like a private key, and a memory keeps no secrets. Write it without the value, for example where it is kept.",
	secretKey:
		"Not saved: this looks like an access key, and a memory keeps no secrets. Write it without the value, for example where it is kept.",
	secretPassword:
		"Not saved: this looks like a password, and a memory keeps no secrets. Write it without the value, for example where it is kept.",
	secretCode:
		"Not saved: this looks like a PIN or a code, and a memory keeps no secrets. Write it without the value, for example where it is kept.",
	secretCard:
		"Not saved: this looks like a card number, and a memory keeps no secrets. Write it without the value, for example where it is kept.",
	secretSignIn:
		"Not saved: this looks like a link with a sign-in in it, and a memory keeps no secrets. Write the link without it.",
	changeGone: "This change is too old to undo.",
	changeUndone: "This change was already undone.",
	textGone: "This text is no longer kept there.",
	textRemembered: "The memory still says this. Remove the entry first, then forget it.",
	requestJob: "Open a job",
	requestLeave: "Allow a job more",
	requestQuestion: "Answer a job's question",
	requestQuiet: "A job has had nothing new",
	requestProfile: "Change a bot's role or soul",
	requestCall: "Allow one call",
	requestAsk: "A coordinator asks you",
};

export const messages = botsPlugin.messages<typeof en>({ en });
/** Why a secret wasn't saved or a text not forgotten is in Vietnamese too; the others stay English. */
const vi = {
	noDay: "Chưa lưu: ngày cuối không có thật hoặc đã qua.",
	textGone: "Nội dung này không còn được giữ ở đó.",
	textRemembered: "Bộ nhớ vẫn còn ghi điều này. Hãy xoá mục đó trước, rồi quên hẳn.",
	secretPrivateKey:
		"Chưa lưu: đây có vẻ là khoá bí mật, mà bộ nhớ không giữ bí mật. Hãy ghi mà không kèm giá trị, ví dụ nơi cất giữ nó.",
	secretKey:
		"Chưa lưu: đây có vẻ là khoá truy cập, mà bộ nhớ không giữ bí mật. Hãy ghi mà không kèm giá trị, ví dụ nơi cất giữ nó.",
	secretPassword:
		"Chưa lưu: đây có vẻ là mật khẩu, mà bộ nhớ không giữ bí mật. Hãy ghi mà không kèm giá trị, ví dụ nơi cất giữ nó.",
	secretCode:
		"Chưa lưu: đây có vẻ là mã PIN hoặc mã xác nhận, mà bộ nhớ không giữ bí mật. Hãy ghi mà không kèm giá trị, ví dụ nơi cất giữ nó.",
	secretCard:
		"Chưa lưu: đây có vẻ là số thẻ, mà bộ nhớ không giữ bí mật. Hãy ghi mà không kèm giá trị, ví dụ nơi cất giữ nó.",
	secretSignIn:
		"Chưa lưu: đây có vẻ là liên kết có kèm thông tin đăng nhập, mà bộ nhớ không giữ bí mật. Hãy bỏ phần đó đi.",
};
export const vietnamese = { namespace: messages.namespace, locale: "vi", messages: vi };
