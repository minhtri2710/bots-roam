// What the door says on the page.
import { formatTime } from "@earendil-works/pi-roam/v1";
import { botsPlugin } from "../plugin.ts";

const WHEN: Intl.DateTimeFormatOptions = { dateStyle: "medium", timeStyle: "short" };
const changes = (n: number) => (n === 1 ? "1 change waits" : `${n} changes wait`);

const en = {
	coordinator: "Coordinator",
	open: "Open the coordinator",
	buttonNeeds: (count: string) => `Coordinator: ${count} waiting for you`,
	buttonNeedsUnread: (count: string) =>
		`Coordinator: ${count} waiting for you, and some of what waits couldn't be read`,
	buttonUnread: "Coordinator: what waits for you couldn't be read",
	nothingNeeds: "Nothing waits for you.",
	running: "Running",
	runs: (n: number) => `${n} running`,
	needYou: (n: number) => (n === 1 ? "needs you" : "need you"),
	noneNeeds: "Nothing needs you",
	atWork: (n: number | "?") => `${n} running`,
	readsNeeds: "Loading…",
	nothingRuns: "No job is running.",
	done: "Done today",
	nothingDone: "No job was closed in the last 24 hours.",
	more: (n: number) => `${n} more`,
	less: "Show less",
	conversation: "Conversation",
	conversationWith: (name: string) => `Conversation with ${name}`,
	talkTo: "Talk to",
	choose: "Choose a coordinator",
	pickUnread: "Which coordinator you picked couldn't be read, so none is shown. Reload the page to try again.",
	slow: "This takes longer than usual. Reload the page to try again.",
	pickedGone: "The conversation you picked is no longer there. Choose whom to talk to.",
	none: "There is no coordinator yet. Make one in the Bots app with New coordinator. You talk to it here.",
	openBots: "Open Bots",
	looks: "Looks at projects",
	looksBroken: (n: number) => (n === 1 ? "1 look failed" : `${n} looks failed`),
	looksOff: "Off. An Admin turns looks on in the Bots settings.",
	looksNext: (at: number) => `Next look: ${formatTime(at, WHEN)}`,
	wakes: (n: number, most: number) => `Woken ${n} of at most ${most} times in the last 24 hours.`,
	wakesOnly: (n: number) => `Woken ${n} ${n === 1 ? "time" : "times"} in the last 24 hours.`,
	held: (n: number) => `${changes(n)} to be told.`,
	noLooks: "No project was looked at yet.",
	lookLast: (at: number) => `Last look: ${formatTime(at, WHEN)}`,
	lookNever: "Not looked at yet",
	lookBroken: (why: string) => `The last look failed: ${why}`,
	muted: "Muted: changes here don't wake it",
	mute: "Mute",
	unmute: "Unmute",
	muteProject: (name: string) => `Mute ${name}`,
	unmuteProject: (name: string) => `Unmute ${name}`,
	about: "What it knows about you",
};

export const messages = botsPlugin.messages<typeof en, "door">({ en }, "door");
/** The texts of the door that are in Vietnamese too; the others stay English. */
const vi = {
	slow: "Việc này lâu hơn bình thường. Hãy tải lại trang để thử lại.",
	needYou: () => "cần bạn",
	noneNeeds: "Chưa có gì chờ",
	atWork: (n: number | "?") => `${n} đang chạy`,
	readsNeeds: "Đang tải…",
};
export const vietnamese = { namespace: messages.namespace, locale: "vi", messages: vi };
