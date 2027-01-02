// What the request says of the updates it allows, in Bots' own words: it is what a person says yes to.
import type { CatalogShape } from "@earendil-works/pi-roam/v1";
import { botsPlugin } from "../plugin.ts";

const en = {
	title: "Allows plugin updates",
	allows: (choice: string, hours: number) =>
		`Only “${choice}” allows these updates, each once, within ${hours} hours of your answer. You won't be asked again.`,
	nothing: "Any other answer, dismissing this, or writing something yourself allows no update.",
	same: "An update runs only if its files are the same as in the commit shown here. If not, you are asked.",
	plugins: "Plugins",
	source: "Source",
	from: "From commit",
	to: "To the files of commit",
	said: "What the coordinator says",
};

const vi: CatalogShape<typeof en> = {
	title: "Cho phép cập nhật plugin",
	allows: (choice, hours) =>
		`Chỉ “${choice}” cho phép các lần cập nhật này, mỗi lần một lượt, trong ${hours} giờ sau khi bạn trả lời. Bạn sẽ không bị hỏi lại.`,
	nothing: "Chọn câu khác, bỏ qua, hoặc tự viết thêm chữ thì không cho phép cập nhật gì.",
	same: "Chỉ cập nhật khi các file giống hệt commit ghi ở đây. Nếu khác, bạn sẽ được hỏi.",
	plugins: "Plugin",
	source: "Nguồn",
	from: "Từ commit",
	to: "Sang nội dung của commit",
	said: "Coordinator nói",
};

export const messages = botsPlugin.messages<typeof en, "updates">({ en, vi }, "updates");
