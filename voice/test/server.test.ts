// Voice on a real server: who may use it, and, on a Mac, macOS's own speaker and transcriber. Downloads nothing.
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import { existsSync } from "node:fs";
import { readdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { after, before, it } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	type EpochMs,
	type PiRoamPrincipal,
	type SessionId,
	sessionOf,
	until,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { makeWorkspace, OneThing, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionControl, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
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
import { Voice } from "../contract.ts";
import { LiveVoice } from "../live-contract.ts";
import { RATE, RECORDING_SECONDS, wavOf } from "../wav.ts";

type Call = Ctx<PiRoamPrincipal>;
const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const MAC = process.platform === "darwin" ? {} : { skip: "needs macOS" };
const SAID = "Please check the build of the shop.";
const SILENCE = wavOf(new Float32Array(RATE));

let t: TestServer;
let owner: PagePerson;
let session: SessionId;

const asPerson = async <A>(who: PagePerson, act: (ctx: Call) => Promise<A>): Promise<A> =>
	(await t.client(who, context)).root(act, context);
const voice = <A>(
	act: (one: Awaited<ReturnType<typeof held>>, ctx: Call) => Promise<A>,
	who: PagePerson = owner,
): Promise<A> => asPerson(who, async (ctx) => act(await held(ctx), ctx));
const held = (ctx: Call) => ctx.get(Voice, {});

before(async () => {
	t = await testServer({ plugins: [ROOT, TEST_MODEL_PROVIDER] }, context);
	owner = await machineOwner(t, context);
	const pi = await t.host.root(async (ctx) => (await ctx.get(Things, {})).pi({}, ctx), context);
	const provider = await testModelProvider(
		t,
		{ workspace: pi, by: owner, script: ["The build is **green**.", "```\nonly code\n```", "Two jobs are at work."] },
		context,
	);
	session = await t.host.root(async (ctx) => {
		const model = { provider, model: ids.model("faux-1"), thinking: "off" } as const;
		const args = { workspace: pi, name: "Goat", input: { model }, by: { kind: "person", person: owner.person } };
		return sessionOf(
			(await makeWorkspace(await ctx.get(Things, {}), SessionWorkspace, args as never, ctx)).workspace,
		);
	}, context);
});
after(() => t?.close(context));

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

/** One answer of the model, and when it came. */
const answer = (text: string): Promise<EpochMs> =>
	t.host.root(async (ctx) => {
		const control = await ctx.get(SessionControl, { session });
		const had = (await control.answer({}, ctx)).answers.at(-1)?.at ?? 0;
		const author = { kind: "plugin", plugin: "beowulf.bots", name: "Bots" } as never;
		await control.send({ text, author, requestId: text }, ctx);
		for (;;) {
			const at = (await control.answer({}, ctx)).answers.at(-1)?.at ?? 0;
			if (at > had) return at as EpochMs;
			await sleep(50);
		}
	}, context);

async function leftBehind(): Promise<string[]> {
	const all = await readdir(t.dataDir, { recursive: true });
	assert.ok(all.some((path) => /beowulf\.bots-voice/.test(path)) || process.platform !== "darwin", "its folder");
	return all.filter((path) => /beowulf\.bots-voice\/tmp-/.test(path));
}

it("does nothing until a person turns it on", async () => {
	await voice(async (one, ctx) => {
		const { listen, speak, canDownload } = await one.check({ session }, ctx);
		assert.deepEqual({ listen, speak, canDownload }, { listen: "off", speak: "off", canDownload: false });
		await assert.rejects(one.transcribe({ session, audio: SILENCE }, ctx), /voice is off/);
		await assert.rejects(one.speak({ session, after: 0 as EpochMs }, ctx), /voice is off/);
		await assert.rejects(one.download({ session }, ctx), /voice is off/);
	});
});

it("is only for people who may read the session, and downloads only for an Admin", async () => {
	await set({ listen: true, speak: true, language: "vi" });
	const outsider = await person(t, { name: "Olaf" }, context);
	const viewer = await person(t, { name: "Vic", in: [session as never], role: "viewer" }, context);
	await voice(async (one, ctx) => {
		const calls = [
			() => one.check({ session }, ctx),
			() => one.transcribe({ session, audio: SILENCE }, ctx),
			() => one.speak({ session, after: 0 as EpochMs }, ctx),
			() => one.download({ session }, ctx),
		];
		for (const call of calls) await assert.rejects(call(), /no such session/);
	}, outsider);
	await voice(async (one, ctx) => {
		assert.equal((await one.check({ session }, ctx)).canDownload, false);
		await assert.rejects(one.download({ session }, ctx), /only an Admin/);
	}, viewer);
});

it("says what this machine can do, by its own helper", async () => {
	await voice(async (one, ctx) => {
		for (const language of ["vi", "en"] as const) {
			await set({ language });
			const now = await one.check({ session }, ctx);
			assert.equal(now.language, language);
			if (process.platform !== "darwin") {
				assert.deepEqual([now.listen, now.speak], ["not-macos", "not-macos"]);
				continue;
			}
			assert.ok(["ready", "no-model", "no-tools", "old-macos", "unsupported"].includes(now.listen), now.listen);
			assert.equal(now.canDownload, now.listen === "no-model", "the owner is an Admin");
			assert.equal(now.detail, "");
			if (now.listen === "no-model")
				await assert.rejects(one.transcribe({ session, audio: SILENCE }, ctx), /can't transcribe: no-model/);
		}
	});
	assert.deepEqual(await leftBehind(), []);
});

it("speaks the newest finished answer once, and nothing where it is only code", MAC, async () => {
	await set({ speak: true, language: "en" });
	const first = await answer("How is the build?");
	await voice(async (one, ctx) => {
		const sound = await one.speak({ session, after: (first - 1) as EpochMs }, ctx);
		assert.equal(new TextDecoder("latin1").decode(sound!.subarray(4, 8)), "ftyp", "an MPEG-4 file");
		assert.ok(sound!.length > 5_000);
		assert.equal(await one.speak({ session, after: first }, ctx), null);
		await answer("Show me.");
		assert.equal(await one.speak({ session, after: first }, ctx), null);
	});
	assert.deepEqual(await leftBehind(), []);
});

it(
	"gives a person's other pages nothing to read while they talk live, also what was being made then",
	MAC,
	async () => {
		await set({ listen: true, speak: true, language: "en" });
		const at = await answer("What runs?");
		const other = await person(t, { name: "Uma", in: [session as never], role: "viewer" }, context);
		const after = (at - 1) as EpochMs;
		await voice(async (one, ctx) => {
			const live = await ctx.get(LiveVoice, { session, tab: "live" });
			assert.notEqual(await one.speak({ session, after }, ctx), null);
			const [late] = await Promise.all([one.speak({ session, after }, ctx), live.begin({ names: [] }, ctx)]);
			assert.equal(late, null, "it was being made when the microphone opened");
			assert.equal(await one.speak({ session, after }, ctx), null);
			assert.notEqual(await voice((hers, ctx) => hers.speak({ session, after }, ctx), other), null, "hers is read");
			await live.end(ctx);
			assert.notEqual(await one.speak({ session, after }, ctx), null, "read again afterwards");
		});
		assert.deepEqual(await leftBehind(), []);
	},
);

it("writes down English speech where macOS has the model", MAC, async (test) => {
	await set({ language: "en" });
	await voice(async (one, ctx) => {
		const { listen } = await one.check({ session }, ctx);
		if (listen !== "ready") return test.skip(`no English here: ${listen}`);
		const file = join(t.home, "said.wav");
		const args = ["-v", "Samantha", "-o", file, `--data-format=LEI16@${RATE}`, "--", SAID];
		// macOS's `say` now and then never ends; here it only makes the recording.
		for (let tries = 1; ; tries++)
			try {
				execFileSync("/usr/bin/say", args, { timeout: 10_000, killSignal: "SIGKILL" });
				break;
			} catch (error) {
				if ((error as { code?: string }).code !== "ETIMEDOUT" || tries === 5) throw error;
			}
		const wav = await readFile(file);
		const pcm = wav.subarray(wav.indexOf("data") + 8);
		const samples = Float32Array.from({ length: pcm.length >> 1 }, (_none, at) => pcm.readInt16LE(at * 2) / 0x8000);
		const { text } = await one.transcribe({ session, audio: wavOf(samples) }, ctx);
		assert.equal(text.toLowerCase().replace(/[^a-z ]/g, ""), "please check the build of the shop");
		assert.equal((await one.transcribe({ session, audio: SILENCE }, ctx)).text, "");
		// The longest recording passes the page's link.
		const longest = new Float32Array(RECORDING_SECONDS * RATE);
		longest.set(samples);
		assert.match((await one.transcribe({ session, audio: wavOf(longest) }, ctx)).text, /build/);
	});
	assert.deepEqual(await leftBehind(), []);
});

it("leaves no compiler running when its server closes", MAC, async (test) => {
	const other = await testServer({ plugins: [ROOT] }, context);
	const compiling = () =>
		execFileSync("/bin/ps", ["-axo", "command="], { encoding: "utf8" })
			.split("\n")
			.filter((line) => line.includes("swift-frontend") && line.includes(other.dataDir));
	let checked: Promise<unknown> | undefined;
	try {
		const by = await machineOwner(other, context);
		const [workspace, thing, session] = await other.host.root(async (ctx) => {
			const one = await ctx.get(OneThing, { kind: SettingsKind.name });
			const things = await ctx.get(Things, {});
			const pi = await things.pi({}, ctx);
			const args = { workspace: pi, name: "Goat", input: {}, by: { kind: "person", person: by.person } };
			const made = await makeWorkspace(things, SessionWorkspace, args as never, ctx);
			const settings = await until(one.thing, (id) => id !== "", within("the settings", ctx));
			return [pi, settings as never, sessionOf(made.workspace)] as const;
		}, context);
		const client = await other.client(by, context);
		await client.root(async (ctx) => {
			const settings = await ctx.get(SettingsKind.contract, { workspace, thing });
			await withTicks(settings, "edit")!.set({ voice: { listen: true } }, ctx);
		}, context);
		checked = client
			.root(async (ctx) => (await ctx.get(Voice, {})).check({ session }, ctx), context)
			.then(
				(state) => state.listen,
				() => undefined,
			);
		while (compiling().length === 0) {
			const listen = await Promise.race([checked, sleep(20, "compiling")]);
			if (listen !== "compiling") return test.skip(`nothing is compiled here: ${listen}`);
		}
	} finally {
		await other.close(context);
	}
	assert.deepEqual(compiling(), []);
	await checked;
});

it("ends the helper and removes the recording when its server is killed", MAC, async (test) => {
	await set({ language: "en" });
	const { listen } = await voice((one, ctx) => one.check({ session }, ctx));
	if (listen !== "ready") return test.skip(`no English here: ${listen}`);
	const helper = (await readdir(t.dataDir, { recursive: true })).find((path) =>
		/beowulf\.bots-voice\/listen-\w+$/.test(path),
	);
	const file = join(t.home, "left.wav");
	const script = `const { pid } = require("node:child_process").spawn(process.argv[1], ["transcribe", "en-US", process.argv[2]], { stdio: "ignore" });
		console.log(pid); setInterval(() => {}, 1000);`;
	const runs = (pid: number) => {
		try {
			return process.kill(pid, 0);
		} catch {
			return false;
		}
	};
	// Before the helper looks at its server, and while it transcribes.
	for (const after of [0, 100]) {
		await writeFile(file, wavOf(new Float32Array(RECORDING_SECONDS * RATE)));
		const server = spawn(process.execPath, ["-e", script, join(t.dataDir, helper!), file], {
			stdio: ["ignore", "pipe", "inherit"],
		});
		const pid = Number(String((await once(server.stdout, "data"))[0]));
		await sleep(after);
		server.kill("SIGKILL");
		while (runs(pid)) await sleep(20);
		assert.equal(existsSync(file), false, `killed after ${after} ms`);
	}
});
