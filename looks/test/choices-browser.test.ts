// The answers an agent offers, in a real browser on a real server: a coordinator's question and a job's, at 320, 390 and 1280.
// Each button lies in its form and says all of its answer, also one of 200 characters and one with no space. Runs with
// PI_ROAM_BROWSER_TESTS=1 and CHROMIUM_BIN; screenshots go to PI_ROAM_SHOTS:
// node --import @earendil-works/pi-roam/v1/testing/register --test looks/test/choices-browser.test.ts
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	type FolderPath,
	idOf,
	type PiRoamPrincipal,
	sessionOf,
	ThingsList,
	until,
	uuidv7,
} from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { makeThing, makeWorkspace, OneThing, raiseAsServer, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { DESKTOP, openPage, owner, PHONE } from "@earendil-works/pi-roam/v1/testing";
import { BotKind, CoordinatorKind, QuestionRequest } from "../../contract.ts";
import { raiseAt } from "../../jobs/asked.ts";
import { JobStore } from "../../jobs/store.ts";
import { PersonRequest } from "../contract.ts";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const SHOTS = process.env.PI_ROAM_SHOTS ?? "/tmp/pi-roam-shots/";
const skip =
	process.env.PI_ROAM_BROWSER_TESTS === "1" && process.env.CHROMIUM_BIN !== undefined
		? false
		: "needs PI_ROAM_BROWSER_TESTS=1 and CHROMIUM_BIN";
const SHORT = ["Dùng bản cũ, bỏ bản mới", "Chưa làm gì, để tao xem đã"];
const CHOICES = [
	"Nối bản mới lên repo cũ, giữ lịch sử, cài Global, model tắt (khuyên)",
	"Giữ nguyên repo cũ, đưa bản mới lên repo public tên khác rồi cài",
	...SHORT,
	"Đưa bản mới lên một nhánh riêng của repo cũ, chạy trọn bộ test ở đó, giữ bản cũ đang cài tới khi mọi test đạt hết, rồi mới hỏi lại một lần nữa trước khi gộp vào main và cài ở Global cho tất cả project",
	"x".repeat(200),
];
const WHAT = "Nên đưa bản mới của guards-roam lên đâu?";

type Page = Awaited<ReturnType<typeof openPage>>;
/** Both questions, asked; the path to each. */
async function asked(p: Page) {
	const asServer = <A>(act: (ctx: Ctx<PiRoamPrincipal>) => Promise<A>) => p.server.host.root(act, context);
	const by = { kind: "person", person: p.as.person } as const;
	const folder = join(p.server.home, "guards");
	await mkdir(folder);
	return asServer(async (ctx) => {
		const things = await ctx.get(Things, {});
		const pi = await things.pi({}, ctx);
		const session = async (name: string) =>
			sessionOf(
				(await makeWorkspace(things, SessionWorkspace, { workspace: pi, name, input: {}, by }, ctx)).workspace,
			);
		const asker = await session("Goat's");
		const worker = await session("Move the repo");
		const machine = await until((await ctx.get(OneThing, { kind: ThisDevice.name })).thing, (id) => id !== "", ctx);
		const input = { machine, folder: folder as FolderPath } as never;
		const { workspace: project } = await makeWorkspace(
			things,
			Project,
			{ workspace: pi, name: "Guards", input, by },
			ctx,
		);
		const { list } = await ctx.get(ThingsList, { workspace: project, kind: BotKind.name, from: "" });
		const bot = idOf(BotKind, (await until(list, (now) => now.rows.length > 0, ctx)).rows[0]!)!;
		const goat = { workspace: pi, name: "Goat", input: {}, by };
		const { thing: coordinator } = await makeThing(things, CoordinatorKind, goat, ctx);

		const ask = { coordinator: "Goat", matter: "guards-roam", what: WHAT, why: "Chỉ dùng được một bản." };
		const { request: question } = await raiseAsServer(
			things,
			PersonRequest,
			{
				workspace: asker,
				input: { ...ask, choices: CHOICES },
				why: ask.why,
				by: { kind: "agent", session: asker },
				key: "guards",
			} as never,
			ctx,
		);

		const store = await ctx.get(JobStore, {});
		const title = "Move the repo";
		const job = {
			...{ coordinator, coordinatorName: "Goat", asker, bot, project, projectName: "Guards" },
			...{ title, goal: "One repo.", doneWhen: "It is installed." },
		};
		const { id } = await store.ask({ job, state: "asked" }, ctx);
		await store.step({ id, from: ["asked"], to: { state: "running", session: worker } }, ctx);
		const said = { question: WHAT, choices: CHOICES, advice: "" };
		const { number } = (await store.question({ id, ...said }, ctx))!;
		const asks = { job: id, project: "Guards", title, ...said, handed: "handed" };
		const raise = { type: QuestionRequest.name, input: asks, why: "", conversation: "77", call: uuidv7() };
		const request = await raiseAt(worker, raise, p.server.host, ctx);
		const to = { state: "person", handed: "handed", request } as const;
		await store.questionStep({ id, number, from: ["coordinator"], to }, ctx);
		return {
			coordinator: `/w/${pi}/${asker}/-/~inbox/${question}?app=pi.coding.app`,
			job: `/w/${pi}/${worker}/-/~inbox/${request}?app=pi.coding.app`,
		};
	});
}

type Box = { left: number; right: number; top: number; bottom: number };
type Seen = { text: string; button: Box; words: Box; form: Box; align: string; isWhole: boolean };
/** Each offered answer's button and Send, with the box of its words and the one of the form, which the answer field fills. */
const SEEN = `(() => {
	const box = ({ left, right, top, bottom }) => ({ left, right, top, bottom });
	const form = box(document.querySelector("textarea[maxlength='4000']").getBoundingClientRect());
	return [...document.querySelectorAll("button")]
		.filter((one) => one.checkVisibility() && [...${JSON.stringify(CHOICES)}, "Send"].includes(one.textContent))
		.map((one) => {
			const range = document.createRange();
			range.selectNodeContents(one);
			const { textAlign, textOverflow } = getComputedStyle(one);
			const isWhole = one.scrollWidth <= one.clientWidth && one.scrollHeight <= one.clientHeight && textOverflow !== "ellipsis";
			return { text: one.textContent, button: box(one.getBoundingClientRect()), words: box(range.getBoundingClientRect()), form, align: textAlign, isWhole };
		});
})()`;
const height = ({ top, bottom }: Box) => bottom - top;

for (const who of ["coordinator", "job"] as const)
	it(`shows all of each answer that a ${who} offers`, { skip, timeout: 110_000 }, async () => {
		await mkdir(SHOTS, { recursive: true });
		const p = await openPage({ plugins: [ROOT], as: owner, viewport: PHONE }, context);
		const b = p.browser;
		try {
			const paths = await asked(p);
			const wrong: string[] = [];
			for (const [size, viewport] of [
				["320", { ...PHONE, width: 320 }],
				["390", { ...PHONE, width: 390 }],
				["1280", { ...DESKTOP, width: 1280 }],
			] as const) {
				await b.size(viewport);
				await p.open(paths[who]);
				await b.wait(
					`[...document.querySelectorAll("button")].some((one) => one.textContent === ${JSON.stringify(SHORT[0])} && one.checkVisibility() && !one.disabled)`,
				);
				await b.wait(
					"document.getAnimations().every((one) => one.playState !== 'running' || one.effect.getTiming().iterations === Infinity)",
				);
				for (const scheme of ["light", "dark"] as const) {
					await b.colorScheme(scheme);
					await b.evaluate(
						`[...document.querySelectorAll("button")].filter((one) => one.textContent === "Send").at(-1).scrollIntoView({ block: "end" })`,
					);
					await b.screenshot(join(SHOTS, `choices-${who}-${size}-${scheme}.png`));
				}
				const seen = await b.evaluate<Seen[]>(SEEN);
				const send = seen.find(({ text }) => text === "Send")!;
				const offered = seen.filter((one) => one !== send);
				assert.deepEqual(
					offered.map(({ text }) => text),
					CHOICES,
				);
				const says = (is: boolean, { text }: Seen, what: string) => {
					if (!is) wrong.push(`${size}: ${text.slice(0, 20)}: ${what}`);
				};
				for (const one of offered) {
					const { button, words, form } = one;
					says(button.left >= form.left - 1 && button.right <= form.right + 1, one, "wider than the form");
					says(
						one.isWhole &&
							words.left >= button.left &&
							words.right <= button.right &&
							words.top >= button.top &&
							words.bottom <= button.bottom,
						one,
						"words cut off",
					);
					says(one.align === "start", one, "not aligned to the start");
				}
				if (size === "1280") {
					const [first, second] = offered.filter(({ text }) => SHORT.includes(text)) as [Seen, Seen];
					says(first.button.top === second.button.top, second, "not beside the other short one");
					says(height(first.button) === height(send.button), first, "not as high as Send");
				} else
					for (const [i, one] of offered.entries()) {
						const above = offered[i - 1];
						says(above === undefined || one.button.top >= above.button.bottom, one, "not below the one before");
						says(Math.abs(one.button.left - one.form.left) <= 1, one, "not at the start of the form");
						says(one.words.left - one.button.left < 24, one, "its words not at its start");
						says(height(one.button) >= 44, one, "too low for a finger");
					}
			}
			assert.deepEqual(wrong, []);
		} finally {
			await p.close(context);
		}
	});
