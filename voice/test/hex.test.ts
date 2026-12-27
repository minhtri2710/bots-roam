// Hex on a real server: a copy of the plugin that runs a stand-in for it. Who may choose it, and what happens without it.
import assert from "node:assert/strict";
import { cp, mkdtemp, readdir, readFile, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { after, before, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	type PiRoamPrincipal,
	type SessionId,
	sessionOf,
	until,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { makeThing, makeWorkspace, OneThing, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	owner as machineOwner,
	type PagePerson,
	person,
	type TestServer,
	testServer,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import { FIRST_SETTINGS, SettingsKind } from "../../contract.ts";
import { Voice } from "../contract.ts";
import { LiveVoice } from "../live-contract.ts";
import { RATE, wavOf } from "../wav.ts";

type Call = Ctx<PiRoamPrincipal>;
const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const MAC = process.platform === "darwin" ? {} : { skip: "needs macOS" };
const SILENCE = wavOf(new Float32Array(RATE));
const WORD = "zanzibarquux";

let folder: string;
let hex: string;
let t: TestServer;
let owner: PagePerson;
let session: SessionId;

const voice = async <A>(
	act: (one: ReturnType<typeof held> extends Promise<infer H> ? H : never, ctx: Call) => Promise<A>,
	who: PagePerson = owner,
): Promise<A> => (await t.client(who, context)).root(async (ctx) => act(await held(ctx), ctx), context);
const held = (ctx: Call) => ctx.get(Voice, {});
const asServer = <A>(act: (ctx: Call) => Promise<A>) => t.host.root(act, context);
/** The stand-in: what it was given, then `body`. */
const standIn = (body: string) =>
	writeFile(hex, `#!/bin/sh\necho "$@" >> '${join(folder, "given")}'\n${body}\n`, { mode: 0o700 });
const given = async () => (await readFile(join(folder, "given"), "utf8").catch(() => "")).trim().split("\n");

before(async () => {
	folder = await realpath(await mkdtemp(join(tmpdir(), "bots-hex-")));
	hex = join(folder, "hex");
	const plugin = join(folder, "bots-roam");
	await cp(ROOT, plugin, {
		recursive: true,
		filter: (path) => !/^(node_modules|\.git|test)$/.test(basename(path)),
	});
	await symlink(join(ROOT, "node_modules"), join(plugin, "node_modules"));
	const file = join(plugin, "voice", "hex.ts");
	const code = (await readFile(file, "utf8"))
		.replace(/HEX = ".*"/, `HEX = ${JSON.stringify(hex)}`)
		.replace(/HEX_MS = [\d_]+/, "HEX_MS = 2_000");
	assert.ok(code.includes(hex) && code.includes("HEX_MS = 2_000"));
	await writeFile(file, code);
	// The copy takes this Mac for as old as the file says, and looks each time.
	const server = join(plugin, "voice", "server.ts");
	const speech = join(plugin, "voice", "speech.ts");
	const aged = (await readFile(server, "utf8")).replace(
		"release: release()",
		`get release() { return existsSync(${JSON.stringify(join(folder, "old"))}) ? "24.6.0" : release(); }`,
	);
	// It has no place for another recording while the file "full" is there.
	const places = `AT_ONCE = { valueOf: () => (existsSync(${JSON.stringify(join(folder, "full"))}) ? 0 : 2) }`;
	const eager = (await readFile(speech, "utf8"))
		.replace(/FOUND_KEEP_MS = [\d_]+/, "FOUND_KEEP_MS = 0")
		.replace(/AT_ONCE = \d+/, () => places);
	assert.ok(aged.includes("get release()") && eager.includes("FOUND_KEEP_MS = 0") && eager.includes(places));
	await writeFile(server, `import { existsSync } from "node:fs";\n${aged}`);
	await writeFile(speech, eager);
	t = await testServer({ plugins: [plugin] }, context);
	owner = await machineOwner(t, context);
	session = await asServer(async (ctx) => {
		const things = await ctx.get(Things, {});
		const args = {
			workspace: await things.pi({}, ctx),
			name: "Goat",
			input: {},
			by: { kind: "person", person: owner.person },
		};
		return sessionOf((await makeWorkspace(things, SessionWorkspace, args as never, ctx)).workspace);
	});
	const [workspace, thing] = await asServer(async (ctx) => {
		const one = await ctx.get(OneThing, { kind: SettingsKind.name });
		const id = await until(one.thing, (now) => now !== "", within("the settings", ctx));
		return [await (await ctx.get(Things, {})).pi({}, ctx), id as never] as const;
	});
	await (await t.client(owner, context)).root(async (ctx) => {
		const edit = withTicks(await ctx.get(SettingsKind.contract, { workspace, thing }), "edit")!;
		await edit.set({ voice: { listen: true, language: "en" } }, ctx);
	}, context);
});
after(async () => {
	await t?.close(context);
	if (folder !== undefined) await rm(folder, { recursive: true, force: true });
});

it("is off at first, and only an Admin of the whole Pi turns it on, for every place", async () => {
	await standIn("echo 'hex 0'");
	const admin = await person(t, { name: "Ada", in: [session as never], role: "admin" }, context);
	await voice(async (one, ctx) => {
		const { hex: on, mayChange } = await one.hearing({}, ctx);
		assert.deepEqual({ on, mayChange }, { on: false, mayChange: false });
		await assert.rejects(one.setHearing({ hex: true }, ctx), /only an Admin of this Pi/);
	}, admin);
	// Settings of a place of one's own change nothing about it.
	await asServer(async (ctx) => {
		const things = await ctx.get(Things, {});
		const by = { kind: "person", person: admin.person } as const;
		const input = { settings: { ...FIRST_SETTINGS, voice: { listen: true, speak: false, language: "en" } } } as const;
		await makeThing(things, SettingsKind, { workspace: session as never, name: "Mine", input, by }, ctx);
	});
	await voice(async (one, ctx) => {
		assert.equal((await one.check({ session }, ctx)).hex, false);
		await assert.rejects(one.setHearing({ hex: true }, ctx), /only an Admin of this Pi/);
	}, admin);
	await voice(async (one, ctx) => {
		assert.equal((await one.hearing({}, ctx)).mayChange, true);
		await one.setHearing({ hex: true }, ctx);
		assert.equal((await one.hearing({}, ctx)).hex, true);
		assert.equal((await one.check({ session }, ctx)).hex, true);
	});
	await voice(async (one, ctx) => assert.equal((await one.check({ session }, ctx)).hex, true), admin);
	t = await t.restart(context);
	assert.equal(await voice(async (one, ctx) => (await one.hearing({}, ctx)).hex), true, "kept");
});

it("writes down what Hex heard, and keeps neither the recording nor the words", MAC, async () => {
	await standIn(`[ "$1" = --version ] || echo '{"status":"transcript","text":" ${WORD} "}'`);
	await voice(async (one, ctx) => {
		assert.equal((await one.hearing({}, ctx)).here, "ready");
		assert.equal((await one.check({ session }, ctx)).listen, "ready", "also without macOS's own model");
		assert.deepEqual(await one.transcribe({ session, audio: SILENCE }, ctx), { text: WORD, hexFailed: false });
	});
	const last = (await given()).at(-1)!;
	assert.match(last, /^transcribe --json --language en .*beowulf\.bots-voice\/tmp-\w+\/recording\.wav$/);
	const files = (await readdir(t.dataDir, { recursive: true, withFileTypes: true })).filter((one) => one.isFile());
	assert.ok(files.length > 3);
	for (const { parentPath, name } of files) {
		assert.doesNotMatch(join(parentPath, name), /recording\.wav/);
		assert.equal((await readFile(join(parentPath, name))).includes(WORD), false, name);
	}
	assert.deepEqual(t.errors, []);
});

it("hears by Hex alone where macOS can't, and says that neither could when Hex fails too", MAC, async () => {
	const good = `[ "$1" = --version ] || echo '{"status":"transcript","text":"${WORD}"}'`;
	const old = join(folder, "old");
	const listen = (one: Awaited<ReturnType<typeof held>>, ctx: Call) =>
		one.check({ session }, ctx).then((now) => now.listen);
	const why = (call: Promise<unknown>) =>
		call.then(
			() => assert.fail("not refused"),
			(error) => (error as { details: { message: { key: string; args?: unknown } } }).details.message,
		);
	await writeFile(old, "");
	try {
		await voice(async (one, ctx) => {
			await one.setHearing({ hex: true }, ctx);
			await standIn(good);
			assert.equal(await listen(one, ctx), "ready");
			assert.deepEqual(await one.transcribe({ session, audio: SILENCE }, ctx), { text: WORD, hexFailed: false });
			await standIn(`[ "$1" = --version ]`);
			assert.equal(await listen(one, ctx), "ready");
			const neither = await why(one.transcribe({ session, audio: SILENCE }, ctx));
			assert.match(JSON.stringify(neither), /neither.*old-macos/);
			await standIn("exit 1");
			assert.equal(await listen(one, ctx), "old-macos", "a Hex that doesn't start is no help");
			assert.equal((await one.hearing({}, ctx)).here, "broken");
			await rm(hex);
			assert.equal(await listen(one, ctx), "old-macos");
			assert.equal((await one.hearing({}, ctx)).here, "missing");
			await standIn(good);
			await one.setHearing({ hex: false }, ctx);
			assert.equal(await listen(one, ctx), "old-macos", "Hex isn't chosen");
			const alone = await why(one.transcribe({ session, audio: SILENCE }, ctx));
			assert.doesNotMatch(JSON.stringify(alone), /neither/);
		});
	} finally {
		await rm(old, { force: true });
	}
});

it(
	"says that too much is transcribed, not that neither could, when macOS has no place after Hex failed",
	MAC,
	async () => {
		const full = join(folder, "full");
		await standIn(`touch '${full}'; exit 3`);
		try {
			await voice(async (one, ctx) => {
				await one.setHearing({ hex: true }, ctx);
				await assert.rejects(one.transcribe({ session, audio: SILENCE }, ctx), (error) => {
					const { key } = (error as { details: { message: { key: string } } }).details.message;
					assert.match(key, /busy$/);
					return true;
				});
			});
			assert.ok((await given()).at(-1)?.startsWith("transcribe "), "Hex was asked first");
		} finally {
			await rm(full, { force: true });
		}
	},
);

it("falls back to macOS and says so when Hex fails, is slow or is gone", MAC, async (test) => {
	await standIn("exit 3");
	await voice(async (one, ctx) => {
		await one.setHearing({ hex: false }, ctx);
		const { listen } = await one.check({ session }, ctx);
		if (listen !== "ready") return test.skip(`no English here: ${listen}`);
		const before = (await given()).length;
		const macos = { text: "", hexFailed: true };
		assert.deepEqual(await one.transcribe({ session, audio: SILENCE }, ctx), { text: "", hexFailed: false });
		assert.equal((await given()).length, before, "Hex isn't started while it isn't chosen");
		await one.setHearing({ hex: true }, ctx);
		await one.check({ session }, ctx);
		assert.equal((await given()).length, before, "nor asked for where macOS can hear");
		assert.deepEqual(await one.transcribe({ session, audio: SILENCE }, ctx), macos);
		await standIn("exec sleep 60");
		assert.deepEqual(await one.transcribe({ session, audio: SILENCE }, ctx), macos);
		await rm(hex);
		assert.deepEqual(await one.transcribe({ session, audio: SILENCE }, ctx), macos);
	});
});

it("reads the turn closed last of the live mode once more, and only while Hex is chosen", MAC, async () => {
	await standIn(`[ "$1" = --version ] || echo '{"status":"transcript","text":" ${WORD} "}'`);
	const turn = async (hex: boolean) => {
		await voice((one, ctx) => one.setHearing({ hex }, ctx));
		return (await t.client(owner, context)).root(async (ctx) => {
			const live = await ctx.get(LiveVoice, { session, tab: `hex-${hex}` });
			await live.begin({ names: [] }, ctx);
			for (let piece = 0; piece < 5; piece++) await live.hear({ audio: new Uint8Array(RATE / 5) }, ctx);
			await live.close({}, ctx);
			const heard = [await live.hex({}, ctx), await live.hex({}, ctx)];
			await live.end(ctx);
			return heard;
		}, context);
	};
	const before = (await given()).length;
	assert.deepEqual(await turn(false), [null, null]);
	assert.equal((await given()).slice(before).filter((line) => line.startsWith("transcribe")).length, 0);
	assert.deepEqual(await turn(true), [WORD, null], "once for a turn");
	const files = await readdir(t.dataDir, { recursive: true });
	assert.ok(files.every((name) => !name.endsWith("recording.wav")));
	assert.deepEqual(t.errors, []);
});
