// The live mode on a real server with macOS's own recognizer and voice, fed with speech made by `say` into files: never a
// microphone, never aloud.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, afterEach, before, it } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	type PiRoamPrincipal,
	type SessionId,
	sessionOf,
	until,
	Workspace,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { makeWorkspace, OneThing, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	ids,
	owner as machineOwner,
	type PagePerson,
	person,
	TEST_MODEL_PROVIDER,
	type TestServer,
	testModelProvider,
	testServer,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import { type Settings, SettingsKind } from "../../contract.ts";
import { LiveVoice, LOST_MS } from "../live-contract.ts";

type Call = Ctx<PiRoamPrincipal>;
const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const MAC = process.platform === "darwin" ? {} : { skip: "needs macOS" };
/** A tenth of a second, as the page sends it. */
const PIECE = 3_200;

let t: TestServer;
let owner: PagePerson;
let session: SessionId;
let folder: string;

const asPerson = async <A>(who: PagePerson, act: (ctx: Call) => Promise<A>): Promise<A> =>
	(await t.client(who, context)).root(act, context);
/** The live helpers this test's server runs. */
const helpers = () =>
	execFileSync("/bin/ps", ["-axo", "pid=,ppid=,command="], { encoding: "utf8" })
		.split("\n")
		.filter((line) => /\/live-[0-9a-f]{16} /.test(line) && Number(line.trim().split(/\s+/)[1]) === process.pid)
		.map((line) => Number(line.trim().split(/\s+/)[0]));
const noneLeft = async () => {
	for (let tries = 0; helpers().length > 0 && tries < 40; tries++) await sleep(50);
	assert.deepEqual(helpers(), []);
};

async function set(next: Partial<Settings["voice"]>) {
	const [workspace, thing] = await t.host.root(async (ctx) => {
		const one = await ctx.get(OneThing, { kind: SettingsKind.name });
		return [
			await (await ctx.get(Things, {})).pi({}, ctx),
			(await until(one.thing, (id) => id !== "", within("the settings", ctx))) as never,
		] as const;
	}, context);
	await asPerson(owner, async (ctx) =>
		withTicks(await ctx.get(SettingsKind.contract, { workspace, thing }), "edit")!.set({ voice: next }, ctx),
	);
}
async function speech(voice: string, text: string): Promise<Uint8Array[]> {
	const file = join(folder, "said.wav");
	const args = ["-v", voice, "-o", file, "--data-format=LEI16@16000", "--", text];
	// macOS's `say` now and then never ends, whatever it is given; it only makes what this test then plays.
	for (let tries = 1; ; tries++)
		try {
			execFileSync("/usr/bin/say", args, { timeout: 10_000, killSignal: "SIGKILL" });
			break;
		} catch (error) {
			if ((error as { code?: string }).code !== "ETIMEDOUT" || tries === 5) throw error;
		}
	const wav = await readFile(file);
	const sound = wav.subarray(wav.indexOf("data") + 8);
	const pieces: Uint8Array[] = [];
	for (let at = 0; at < sound.length; at += PIECE) pieces.push(new Uint8Array(sound.subarray(at, at + PIECE)));
	for (let quiet = 0; quiet < 7; quiet++) pieces.push(new Uint8Array(PIECE));
	return pieces;
}

before(async () => {
	folder = await mkdtemp(join(tmpdir(), "bots-live-"));
	t = await testServer({ plugins: [ROOT, TEST_MODEL_PROVIDER] }, context);
	owner = await machineOwner(t, context);
	const pi = await t.host.root(async (ctx) => (await ctx.get(Things, {})).pi({}, ctx), context);
	const provider = await testModelProvider(t, { workspace: pi, by: owner }, context);
	session = await t.host.root(async (ctx) => {
		const model = { provider, model: ids.model("faux-1"), thinking: "off" } as const;
		const args = { workspace: pi, name: "Goat", input: { model }, by: { kind: "person", person: owner.person } };
		return sessionOf(
			(await makeWorkspace(await ctx.get(Things, {}), SessionWorkspace, args as never, ctx)).workspace,
		);
	}, context);
});
afterEach(noneLeft);
after(async () => {
	await t?.close(context);
	await rm(folder, { recursive: true, force: true });
});

it("does nothing while voice is off, and nothing for who can't read the session", async () => {
	await asPerson(owner, async (ctx) => {
		const live = await ctx.get(LiveVoice, { session, tab: "one" });
		await assert.rejects(live.begin({ names: [] }, ctx), /voice is off/);
		await assert.rejects(live.hear({ audio: new Uint8Array(PIECE) }, ctx), /over/);
	});
	await set({ listen: true, speak: true, language: "en" });
	await asPerson(owner, async (ctx) => {
		const live = await ctx.get(LiveVoice, { session, tab: "one" });
		assert.equal(await live.can({}, ctx), process.platform === "darwin");
	});
	const outsider = await person(t, { name: "Olaf" }, context);
	await asPerson(outsider, async (ctx) => {
		const live = await ctx.get(LiveVoice, { session, tab: "one" });
		await assert.rejects(live.begin({ names: [] }, ctx), /no such session/);
		await assert.rejects(live.can({}, ctx), /no such session/);
		await assert.rejects(live.hex({}, ctx), /over/);
	});
});

it("tells the words while they come, closes turn after turn, expects names and speaks", MAC, async () => {
	await set({ listen: true, speak: true, language: "en" });
	const turns = [
		await speech("Samantha", "Is Quillon done with Zephyrine?"),
		await speech("Samantha", "Please check the build of the shop."),
	];
	await asPerson(owner, async (ctx) => {
		const live = await ctx.get(LiveVoice, { session, tab: "one" });
		await live.begin({ names: ["Quillon", "Zephyrine"] }, ctx);
		const seen = new Set<string>();
		const texts: string[] = [];
		for (const pieces of turns) {
			for (const audio of pieces) {
				await live.hear({ audio }, ctx);
				seen.add(live.words.value.text);
				await sleep(100);
			}
			const closed = await live.close({}, ctx);
			assert.equal(closed.turn, texts.length);
			texts.push(closed.text);
		}
		assert.ok(seen.size > 4, [...seen].join(" | "));
		assert.match(texts[0]!, /Quillon.*Zephyrine/);
		assert.match(texts[1]!, /^Please check the build/);
		const sound = (await live.say({ text: "The build is green." }, ctx))!;
		assert.equal(Buffer.from(sound.subarray(0, 4)).toString(), "RIFF");
		assert.ok(sound.length > 20_000, `${sound.length} bytes`);
		const long = live.say({ text: "This is a long sentence. ".repeat(15).trim() }, ctx);
		await live.quiet(ctx);
		assert.equal(await long, null);
		assert.ok((await live.say({ text: "Yes." }, ctx)) !== null, "and speaks again");
		await live.end(ctx);
		await assert.rejects(live.hear({ audio: new Uint8Array(PIECE) }, ctx), /over/);
	});
	const kept = (await readdir(t.dataDir, { recursive: true })).filter((path) =>
		/voice\/tmp-|\.wav$|\.m4a$/.test(path),
	);
	assert.deepEqual(kept, []);
});

it("runs one helper for a person: another start takes it over and says so", MAC, async () => {
	await set({ listen: true, speak: true, language: "en" });
	await asPerson(owner, async (ctx) => {
		const [one, two] = [
			await ctx.get(LiveVoice, { session, tab: "one" }),
			await ctx.get(LiveVoice, { session, tab: "two" }),
		];
		await one.begin({ names: [] }, ctx);
		await two.begin({ names: [] }, ctx);
		await until(one.ended, (why) => why === "taken", within("taken", ctx));
		assert.equal(helpers().length, 1);
		await assert.rejects(one.hear({ audio: new Uint8Array(PIECE) }, ctx), /over/);
		await two.hear({ audio: new Uint8Array(PIECE) }, ctx);
		await Promise.allSettled([one.begin({ names: [] }, ctx), two.begin({ names: [] }, ctx)]);
		assert.equal(helpers().length, 1, "also when both start at once");
		await one.end(ctx);
		await two.end(ctx);
	});
});

it(
	"takes no sound and tells no words once it is turned off, speaks another language or the reader may not send",
	MAC,
	async () => {
		const kim = await person(t, { name: "Kim", in: [session as never], role: "editor" }, context);
		const role = (role: "viewer" | "none") =>
			asPerson(owner, async (ctx) => {
				const share = withTicks(await ctx.get(Workspace, { workspace: session as never }), "share")!;
				await share.setRole({ party: { kind: "person", person: kim.person }, role }, ctx);
			});
		const sound = await speech("Samantha", "Please check the build of the shop.");
		const reasons: [string, () => Promise<void>][] = [
			["listening off", () => set({ listen: false })],
			["another language", () => set({ language: "vi" })],
			["only reads", () => role("viewer")],
			["no role", () => role("none")],
		];
		for (const [why, happens] of reasons) {
			await set({ listen: true, speak: true, language: "en" });
			if (why === "no role")
				await asPerson(owner, async (ctx) => {
					const share = withTicks(await ctx.get(Workspace, { workspace: session as never }), "share")!;
					await share.setRole({ party: { kind: "person", person: kim.person }, role: "editor" }, ctx);
				});
			await asPerson(kim, async (ctx) => {
				const live = await ctx.get(LiveVoice, { session, tab: why });
				await live.begin({ names: [] }, ctx);
				for (const audio of sound) await live.hear({ audio }, ctx);
				assert.match((await live.close({}, ctx)).text, /check/i);
				for (const audio of sound) await live.hear({ audio }, ctx);
				await happens();
				await assert.rejects(live.hear({ audio: sound[0]! }, ctx), why);
				await assert.rejects(live.close({}, ctx), why);
				await assert.rejects(live.hex({}, ctx), why);
				await until(live.ended, (now) => now === "off", within("off", ctx));
				await noneLeft();
				await until(live.words, ({ text }) => text === "", within("no words", ctx));
				await sleep(300);
				assert.equal(live.words.value.text, "", why);
			});
		}
		await set({ listen: true, speak: true, language: "en" });
	},
);

it("drops what was said but not yet told when it is turned off", MAC, async () => {
	const sound = await speech("Samantha", "Please check the build of the shop.");
	await asPerson(owner, async (ctx) => {
		const live = await ctx.get(LiveVoice, { session, tab: "late" });
		await live.begin({ names: [] }, ctx);
		for (const audio of sound) await live.hear({ audio }, ctx);
		await set({ listen: false });
		await assert.rejects(live.close({}, ctx), /over/);
		await noneLeft();
	});
	await set({ listen: true });
});

it("ends one that is ended in the same moment as it begins", MAC, async () => {
	await set({ listen: true, speak: true, language: "en" });
	await asPerson(owner, async (ctx) => {
		const live = await ctx.get(LiveVoice, { session, tab: "short" });
		const begins = live.begin({ names: [] }, ctx);
		await live.end(ctx);
		await assert.rejects(begins, /over/);
		assert.deepEqual(helpers(), []);
		await live.begin({ names: [] }, ctx);
		await live.end(ctx);
	});
});

it("says that it ended before it takes the words back, so that the page can keep them", MAC, async () => {
	await set({ listen: true, speak: true, language: "en" });
	const sound = await speech("Samantha", "Please check the build of the shop.");
	await asPerson(owner, async (ctx) => {
		const live = await ctx.get(LiveVoice, { session, tab: "kept" });
		await live.begin({ names: [] }, ctx);
		for (const audio of sound) await live.hear({ audio }, ctx);
		await until(live.words, ({ text }) => /check/i.test(text), within("words", ctx));
		const news: string[] = [];
		const [words, ended] = [await live.words.watch(ctx), await live.ended.watch(ctx)];
		words.start(async (call) => void (call.kind === "value" && call.value.text === "" && news.push("no words")));
		ended.start(async (call) => void (call.kind === "value" && call.value !== null && news.push(call.value)));
		const other = await ctx.get(LiveVoice, { session, tab: "other" });
		await other.begin({ names: [] }, ctx);
		await until(live.words, ({ text }) => text === "", within("no words", ctx));
		await sleep(50);
		assert.deepEqual(news, ["taken", "no words"]);
		await Promise.all([words.stop(), ended.stop()]);
		await other.end(ctx);
	});
});

it("leaves none when the page lets go of it, goes quiet, or the helper crashes", MAC, async (test) => {
	await set({ listen: true, speak: true, language: "en" });
	await asPerson(owner, async (ctx) => {
		await (await ctx.get(LiveVoice, { session, tab: "gone" })).begin({ names: [] }, ctx);
		assert.equal(helpers().length, 1);
	});
	await noneLeft();
	await asPerson(owner, async (ctx) => {
		const live = await ctx.get(LiveVoice, { session, tab: "crash" });
		await live.begin({ names: [] }, ctx);
		process.kill(helpers()[0]!, "SIGKILL");
		await until(live.ended, (why) => why === "failed", within("failed", ctx));
		await live.begin({ names: [] }, ctx);
		assert.equal(live.ended.value, null, "and starts again");
		await until(live.ended, (why) => why === "lost", ctx);
		await noneLeft();
	});
	test.diagnostic(`lost after ${LOST_MS} ms`);
});
