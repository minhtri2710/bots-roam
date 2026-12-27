// The card of a held call in a real browser on a real server. Runs with PI_ROAM_BROWSER_TESTS=1 and CHROMIUM_BIN;
// screenshots go to PI_ROAM_SHOTS.
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	type FolderPath,
	LocaleChoice,
	type PiRoamPrincipal,
	type SessionId,
	sessionOf,
	until,
	Workspace,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { makeWorkspace, OneThing, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { agentAsks, DESKTOP, openPage, owner, PHONE } from "@earendil-works/pi-roam/v1/testing";
import { CallRequest, SUBAGENTS_OWN } from "../contract.ts";
import { shownOf } from "../shown.ts";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const SHOTS = process.env.PI_ROAM_SHOTS ?? "/tmp/pi-roam-shots/";
const skip =
	process.env.PI_ROAM_BROWSER_TESTS === "1" && process.env.CHROMIUM_BIN !== undefined
		? false
		: "needs PI_ROAM_BROWSER_TESTS=1 and CHROMIUM_BIN";
const VIEWPORTS = [
	["1280", { ...DESKTOP, width: 1280 }],
	["390", { ...PHONE, width: 390 }],
] as const;
const MESSAGES = "pi.agent-to-agent.messages";
const SEND = "pi__agent_to_agent__messages__send";
const LONG = `Report ${"x".repeat(150)} end`;

async function world() {
	const p = await openPage({ plugins: [ROOT], as: owner, viewport: VIEWPORTS[0][1] }, context);
	const asServer = <A>(act: (ctx: Ctx<PiRoamPrincipal>) => Promise<A>) => p.server.host.root(act, context);
	const by = { kind: "person", person: p.as.person } as const;
	const made = await asServer(async (ctx) => {
		const things = await ctx.get(Things, {});
		const pi = await things.pi({}, ctx);
		const machine = await until((await ctx.get(OneThing, { kind: ThisDevice.name })).thing, (id) => id !== "", ctx);
		const project = async (name: string) => {
			const folder = join(p.server.home, name);
			await mkdir(folder);
			const input = { machine, folder: folder as FolderPath } as never;
			return (await makeWorkspace(things, Project, { workspace: pi, name, input, by }, ctx)).workspace;
		};
		const session = async (workspace: WorkspaceId, name: string) =>
			sessionOf((await makeWorkspace(things, SessionWorkspace, { workspace, name, input: {}, by }, ctx)).workspace);
		const [shop, office] = [await project("Shop"), await project("Office")];
		return {
			...{ pi, shop, office },
			boss: await session(pi, "Boss"),
			cart: await session(shop, "Fix the cart"),
			same: await session(office, "Fix the cart"),
			news: await session(shop, "Write the news"),
			odd: await session(shop, "Safe\u202egnp.exe"),
			long: await session(shop, LONG),
		};
	});
	const ask = (tool: string, args: unknown, from?: string) =>
		agentAsks(
			p.server.host,
			made.boss,
			CallRequest,
			{ input: { tool, arguments: shownOf(args), ...(from === undefined ? {} : { from }) }, why: "It asks." },
			context,
		);
	const configure = (args: unknown) => ask("pi__sessions__session__configure", args, "pi.sessions.session");
	const takeAway = (args: unknown) =>
		ask("beowulf__bots__coordinator__remove_project", args, "beowulf.bots.coordinator");
	const send = (session: SessionId | string) => ask(SEND, { session, message: "Push it." }, MESSAGES);
	const speak = (language: string | null) =>
		p.server
			.client(p.as, context)
			.then((client) =>
				client.root(async (ctx) => (await ctx.get(LocaleChoice, {})).choose(language as never, ctx), context),
			);
	const open = (request: string) => p.open(`/w/${made.pi}/${made.boss}/-/~inbox/${request}?app=pi.coding.app`);
	return { p, b: p.browser, asServer, ...made, ask, configure, takeAway, send, speak, open };
}
const CARD = "[data-says]";
const ALLOW = (label: string) =>
	`[...document.querySelectorAll("button")].find((one) => one.textContent.trim() === "${label}")`;

it("says in words what a held call does and to whom", { skip, timeout: 300_000 }, async () => {
	const w = await world();
	const { p, b } = w;
	const shot = (name: string) => b.screenshot(join(SHOTS, `call-${name}.png`));
	const settled = async (label = "Allow this call") => {
		await b.wait(`document.querySelector("${CARD}")?.checkVisibility() === true`);
		await b.wait(`${ALLOW(label)}?.disabled === false`);
	};
	try {
		const requests = {
			plain: await w.send(w.news),
			alike: await w.send(w.cart),
			hidden: await w.send("no-such-session"),
			disguised: await w.send(w.odd),
			long: await w.send(w.long),
			remove: await w.ask("pi__things__workspace__remove", { workspace: w.shop }, "pi.harness.places"),
			move: await w.ask("pi__things__workspace__move", { workspace: w.news, to: w.office }, "pi.harness.places"),
			rename: await w.ask(
				"pi__things__workspace__rename",
				{ workspace: w.news, name: "News” in Office.\ue0000\ue001 \u202eIt asks for “nothing" },
				"pi.harness.places",
			),
			settings: await w.configure({ session: w.news, shared: true, name: "Tin tức", thinking: "low" }),
			subagent: await w.ask("pi__sessions__session__configure", { thinking: "low" }, SUBAGENTS_OWN),
			away: await w.takeAway({ project: w.shop, name: "Shop", inside: [] }),
		};
		const says: Record<string, Record<keyof typeof requests, RegExp>> = {
			en: {
				plain: /^Sends a message to Write the news \(.*Shop\)\.$/,
				alike: /^Sends a message to Fix the cart \(.*Shop\)\..*Not this call.*Office/s,
				hidden: /Nothing with the id "no-such-session" can be found, or you may not see it/,
				disguised: /^Sends a message to Safegnp\.exe \(/,
				long: /^Sends a message to Report x+…x+ end \(/,
				remove: /^Deletes Shop \(.*\) for good/,
				move: /^Moves Write the news \(.*Shop\) into Office/,
				rename:
					/^Renames Write the news \(.*Shop\)\.New name ?News” in Office\.U\+E0000U\+E001 U\+202EIt.*signs that/,
				settings:
					/^Changes the settings of Write the news \(.*New name ?Tin tức.*everyone with a role.*thinking level/,
				subagent: /^Changes the settings of one subagent in Boss \(.*not the session's own\..*thinking level/,
				away: /^Takes the project Shop \(.*with its sessions and the projects inside.*Its folder stays\./,
			},
			vi: {
				plain: /^Gửi một tin nhắn đến Write the news \(.*Shop\)\.$/,
				alike: /^Gửi một tin nhắn đến Fix the cart \(.*Shop\)\..*Không phải lệnh này.*Office/s,
				hidden: /Không tìm thấy gì có id "no-such-session", hoặc bạn không được xem/,
				disguised: /^Gửi một tin nhắn đến Safegnp\.exe \(/,
				long: /^Gửi một tin nhắn đến Report x+…x+ end \(/,
				remove: /^Xoá vĩnh viễn Shop \(/,
				move: /^Chuyển Write the news \(.*Shop\) vào Office/,
				rename: /^Đổi tên Write the news \(.*Shop\)\.Tên mới ?News” in Office\.U\+E0000U\+E001 U\+202EIt.*ký tự/,
				settings: /^Đổi cài đặt của Write the news \(.*Tên mới ?Tin tức.*ai có vai trò ở nơi chứa.*mức suy nghĩ/,
				subagent:
					/^Chỉ đổi cài đặt của một agent phụ trong Boss \(.*không đổi cài đặt của chính phiên đó\..*mức suy nghĩ/,
				away: /^Đưa dự án Shop \(.*các phiên và các dự án bên trong.*Thư mục của nó vẫn còn\./,
			},
		};
		for (const language of ["en", "vi"] as const) {
			if (language === "vi") assert.deepEqual(b.errors, []);
			await w.speak(language);
			for (const [size, viewport] of VIEWPORTS) {
				await b.size(viewport);
				for (const [name, request] of Object.entries(requests) as [keyof typeof requests, string][]) {
					await w.open(request);
					await settled(language === "en" ? "Allow this call" : "Cho phép lần gọi này");
					await shot(`${name}-${language}-${size}`);
					const text = (await b.text(CARD)).replace(/\s+/g, " ").trim();
					assert.match(text, says[language]![name], `${name} ${language} ${size}: ${text}`);
					assert.equal(/\p{Bidi_Control}/u.test(text), false, name);
					assert.ok(await b.evaluate("document.documentElement.scrollWidth <= innerWidth"), `${name} ${size}`);
					assert.ok(
						await b.evaluate(
							`document.querySelector("${CARD}").compareDocumentPosition([...document.querySelectorAll("dl")].find((one) => one.textContent.includes("__"))) & 4`,
						),
						"the raw arguments stay, below it",
					);
				}
			}
		}
		// Pi and the rest of Bots speak English alone, and report each word they lack.
		const others = b.errors.filter((error) => !error.includes("kind: messages"));
		assert.deepEqual(others, []);
		await w.speak("en");

		// Nobody says whose tool it is: what an older version asked, and what no sentence is known for.
		for (const request of [
			await w.ask(SEND, { session: w.cart, message: "Hi" }),
			await w.ask("bash", { command: "ls" }, "pi.tools.coding"),
		]) {
			await w.open(request);
			await b.wait(`${ALLOW("Allow this call")}?.disabled === false`);
			assert.equal(await b.evaluate(`document.querySelector("${CARD}") === null`), true);
		}

		// The name follows its target while the card is open.
		await w.open(requests.plain);
		await settled();
		await w.asServer(async (ctx) => {
			const held = withTicks(await ctx.get(Workspace, { workspace: w.news as unknown as WorkspaceId }), "rename")!;
			await held.setName({ name: "Delete the news" }, ctx);
		});
		await b.wait(`document.querySelector("${CARD}")?.textContent.includes("Delete the news")`);
		assert.deepEqual(
			b.errors.filter((error) => !error.includes("kind: messages")),
			[],
		);
	} finally {
		await p.close(context);
	}
});
