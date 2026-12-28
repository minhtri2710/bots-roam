// Speech with a stand-in for macOS: its compiler, its transcriber and its speaker, and what is left behind.
import assert from "node:assert/strict";
import { type ChildProcess, execFileSync } from "node:child_process";
import { subscribe, unsubscribe } from "node:diagnostics_channel";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, it } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { HEX, HEX_MS } from "../hex.ts";
import { LISTEN_SWIFT } from "../listen.ts";
import { AT_ONCE, FOUND_KEEP_MS, type Machine, type RunOptions, runHere, Speech } from "../speech.ts";
import { SPOKEN_MAX, spoken } from "../text.ts";
import { isWav, plainWav, RATE, RECORDING_BYTES, RECORDING_SECONDS, wavOf } from "../wav.ts";

type Ran = { file: string; args: readonly string[]; options: RunOptions };
const VOICES = "Linh                vi_VN    # Xin chào!\nSamantha            en_US    # Hello!\n";
const SOUND = wavOf(new Float32Array(RATE));

let folder: string;
let ran: Ran[];
let spokenText: string[];
/** What the helper answers, by its first word. */
let helper: Record<string, (args: readonly string[], options: RunOptions) => Promise<string>>;
let voices: string;
let tools: boolean;

const machine = (over: Partial<Machine> = {}): Machine => ({
	platform: "darwin",
	release: "25.0.0",
	run: async (file, args, options) => {
		ran.push({ file, args, options });
		if (file === "/usr/bin/xcode-select") {
			if (!tools) throw new Error("no developer tools were found");
			return "/Library/Developer/CommandLineTools\n";
		}
		if (file === "/usr/bin/xcrun") {
			assert.equal(await readFile(args.at(-1)!, "utf8"), LISTEN_SWIFT);
			await writeFile(args[args.indexOf("-o") + 1]!, "compiled");
			return "";
		}
		if (file === "/usr/bin/say") {
			if (args[0] === "-v" && args[1] === "?") return voices;
			const text = args[args.indexOf("-f") + 1]!;
			assert.equal((await stat(text)).mode & 0o077, 0);
			assert.equal((await stat(dirname(text))).mode & 0o077, 0);
			spokenText.push(await readFile(text, "utf8"));
			await writeFile(args[args.indexOf("-o") + 1]!, "sound");
			return "";
		}
		if (file === HEX) return helper.hex!(args, options);
		assert.equal(dirname(file), folder);
		if (!existsSync(file)) throw new Error(`spawn ${file} ENOENT`);
		return helper[args[0]!]!(args.slice(1), options);
	},
	...over,
});
const speech = (over?: Partial<Machine>) => new Speech(machine(over), folder);
const left = async () => (existsSync(folder) ? (await readdir(folder)).filter((name) => name.startsWith("tmp-")) : []);
const key = async (call: Promise<unknown>) =>
	call.then(
		() => assert.fail("not refused"),
		(error: { words?: { key?: string } }) => error.words?.key?.split(".").at(-1),
	);

beforeEach(async () => {
	folder = join(await mkdtemp(join(tmpdir(), "bots-voice-")), "voice");
	ran = [];
	spokenText = [];
	voices = VOICES;
	tools = true;
	helper = { check: async () => "installed\n", transcribe: async () => " Xin chào Goat. \n" };
});
afterEach(async () => {
	assert.deepEqual(await left(), [], "a temporary folder was left behind");
	await rm(dirname(folder), { recursive: true, force: true });
});

it("transcribes a recording in the setting's language, from a file only this user reads, gone afterwards", async () => {
	let seen = "";
	helper.transcribe = async ([, file]) => {
		seen = file!;
		assert.deepEqual(new Uint8Array(await readFile(file!)), SOUND);
		assert.equal((await stat(file!)).mode & 0o077, 0);
		assert.equal((await stat(dirname(file!))).mode & 0o077, 0);
		return " Xin chào Goat. \n";
	};
	const mac = speech();
	assert.equal(await mac.transcribe("vi", SOUND), "Xin chào Goat.");
	assert.equal(existsSync(seen), false);
	assert.equal(await mac.transcribe("en", SOUND), "Xin chào Goat.");
	const said = ran.filter(({ args }) => args[0] === "transcribe").map(({ args }) => args[1]);
	assert.deepEqual(said, ["vi-VN", "en-US"]);
	const compilers = ran.filter(({ file }) => file === "/usr/bin/xcrun");
	assert.deepEqual(
		compilers.map(({ options }) => options.family),
		[true],
		"compiled once, by a program that ends with those it starts",
	);
	assert.equal(await speech().transcribe("vi", SOUND), "Xin chào Goat.");
	assert.equal(ran.filter(({ file }) => file === "/usr/bin/xcrun").length, 1, "and kept for the next server");
});

it("removes the recording also when the transcriber fails or its caller goes away", async () => {
	let seen = "";
	helper.transcribe = async ([, file]) => {
		seen = file!;
		throw Object.assign(new Error("failed"), { stderr: "broken\n" });
	};
	assert.equal(await key(speech().transcribe("vi", SOUND)), "notWritten");
	await assert.rejects(speech().transcribe("vi", SOUND), { macos: "failed" }, "what is said when Hex failed before");
	assert.notEqual(seen, "");
	assert.equal(existsSync(seen), false);
	const away = new AbortController();
	helper.transcribe = async ([, file], { signal }) => {
		seen = file!;
		away.abort();
		signal!.throwIfAborted();
		return "";
	};
	assert.equal(await key(speech().transcribe("vi", SOUND, away.signal)), "notWritten");
	assert.equal(existsSync(seen), false);
});

const reply = (text: string) => JSON.stringify({ version: 6, status: "transcript", text });
const failed = (code: number | null, stdout = "") => Object.assign(new Error("Command failed"), { code, stdout });

it("has Hex transcribe plain samples in the setting's language, from a file gone afterwards", async () => {
	let seen = "";
	helper.hex = async (args, { timeoutMs }) => {
		seen = args.at(-1)!;
		assert.deepEqual(args.slice(0, -1), ["transcribe", "--json", "--language", "vi"]);
		assert.equal(timeoutMs, HEX_MS);
		assert.deepEqual(new Uint8Array(await readFile(seen)), plainWav(SOUND));
		assert.equal((await stat(seen)).mode & 0o077, 0);
		assert.equal((await stat(dirname(seen))).mode & 0o077, 0);
		return reply(" Mở pull request. \n");
	};
	assert.equal(await speech().transcribeByHex("vi", SOUND), "Mở pull request.");
	assert.equal(existsSync(seen), false);
	assert.deepEqual(
		ran.map(({ file }) => file),
		[HEX],
		"nothing else is started",
	);
	helper.hex = async () => {
		throw failed(4, JSON.stringify({ version: 6, status: "error", code: "no-speech", message: "no speech" }));
	};
	assert.equal(await speech().transcribeByHex("vi", SOUND), "", "silence is an answer, not a failure");
});

it("answers undefined when Hex is missing, slow, fails or says something else, and removes the recording", async () => {
	const answers: (() => string)[] = [
		() => {
			throw failed("ENOENT" as never);
		},
		() => {
			throw failed(null);
		},
		() => {
			throw failed(1, JSON.stringify({ version: 6, status: "error", code: "failed", message: "no-speech" }));
		},
		() => "Mở pull request.",
		() => "null",
		() => JSON.stringify({ version: 7, status: "started" }),
		() => JSON.stringify({ version: 7, status: "transcript", text: 5 }),
	];
	for (const answer of answers) {
		let seen = "";
		helper.hex = async (args) => {
			seen = args.at(-1)!;
			return answer();
		};
		assert.equal(await speech().transcribeByHex("vi", SOUND), undefined, String(answer));
		assert.notEqual(seen, "");
		assert.equal(existsSync(seen), false);
	}
	ran = [];
	assert.equal(await speech({ platform: "linux" }).transcribeByHex("vi", SOUND), undefined);
	assert.deepEqual(ran, []);
});

it("gives Hex no other bytes, no more recordings at once, and up when the caller went away", async () => {
	helper.hex = async () => assert.fail("started");
	assert.equal(await key(speech().transcribeByHex("vi", new TextEncoder().encode("RIFF, no sound"))), "badRecording");
	const going = Promise.withResolvers<string>();
	helper.hex = () => going.promise;
	const mac = speech();
	const under = Array.from({ length: AT_ONCE }, () => mac.transcribeByHex("vi", SOUND));
	assert.equal(await key(mac.transcribeByHex("vi", SOUND)), "busy");
	assert.equal(await key(mac.transcribe("vi", SOUND)), "busy");
	going.resolve(reply("a"));
	assert.deepEqual(await Promise.all(under), ["a", "a"]);
	const away = new AbortController();
	helper.hex = async () => {
		away.abort();
		throw failed(null);
	};
	assert.equal(await key(mac.transcribeByHex("vi", SOUND, away.signal)), "notWritten", "no second try for nobody");
});

it("looks whether Hex is there without giving it anything", async () => {
	helper.hex = async (args) => {
		assert.deepEqual(args, ["--version"]);
		return "hex 3.9.1\n";
	};
	const mac = speech();
	assert.deepEqual(await Promise.all([mac.hexHere(), mac.hexHere()]), ["ready", "ready"]);
	assert.equal(ran.length, 1, "once for all who ask");
	for (const [code, here] of [
		["ENOENT", "missing"],
		["EACCES", "broken"],
		[1, "broken"],
		[null, "broken"],
	] as const) {
		helper.hex = async () => {
			throw failed(code as never);
		};
		assert.equal(await speech().hexHere(), here, String(code));
	}
	assert.equal(await speech({ platform: "linux" }).hexHere(), "missing");
});

it("kills a real program that takes too long, and reads what a failing one printed", async () => {
	const script = (name: string, body: string) => {
		const file = join(dirname(folder), name);
		return writeFile(file, `#!/bin/sh\n${body}\n`, { mode: 0o700 }).then(() => file);
	};
	const slow = await script("slow", "exec sleep 60");
	const quiet = await script("quiet", `echo '{"status":"error","code":"no-speech"}'; exit 4`);
	const as = (file: string, timeoutMs: number) =>
		speech({ run: (_hex, args, { signal }) => runHere(file, args, { timeoutMs, signal }) });
	// Told by Node: macOS may take longer than the limit to let a new program say its pid itself.
	const started: ChildProcess[] = [];
	const onStart = (message: unknown) => started.push((message as { process: ChildProcess }).process);
	subscribe("child_process", onStart);
	try {
		assert.equal(await as(slow, 1_000).transcribeByHex("vi", SOUND), undefined);
	} finally {
		unsubscribe("child_process", onStart);
	}
	assert.deepEqual(
		started.map(({ spawnfile, signalCode }) => [spawnfile, signalCode]),
		[[slow, "SIGKILL"]],
	);
	assert.throws(() => process.kill(started[0]!.pid!, 0), /ESRCH/);
	assert.equal(await as(quiet, 20_000).transcribeByHex("vi", SOUND), "");
	assert.equal(await as(join(dirname(folder), "none"), 20_000).transcribeByHex("vi", SOUND), undefined);
});

it("turns the page's sound into plain samples that differ by no more than mu-law's own step", () => {
	const wave = Float32Array.from({ length: RATE }, (_none, at) => Math.sin(at / 9) * (at / RATE));
	const plain = plainWav(wavOf(wave));
	const view = new DataView(plain.buffer);
	assert.deepEqual(
		[4, 16, 24, 28, 40].map((at) => view.getUint32(at, true)),
		[plain.length - 8, 16, RATE, RATE * 2, RATE * 2],
	);
	assert.deepEqual(
		[20, 22, 32, 34].map((at) => view.getUint16(at, true)),
		[1, 1, 2, 16],
	);
	wave.forEach((sample, at) => {
		const off = Math.abs(view.getInt16(44 + at * 2, true) - sample * 0x7fff);
		assert.ok(off <= Math.abs(sample) * 0x7fff * 0.04 + 8, `${at}: ${off}`);
	});
	assert.deepEqual([...plainWav(wavOf(new Float32Array(3))).subarray(44)], [0, 0, 0, 0, 0, 0]);
});

it("removes what a server that was cut off left, and keeps the helper", async () => {
	await mkdir(join(folder, "tmp-old"), { recursive: true });
	await writeFile(join(folder, "tmp-old", "recording.wav"), SOUND);
	await writeFile(join(folder, "listen-1"), "");
	await speech().open(undefined);
	assert.deepEqual(await readdir(folder), ["listen-1"]);
});

it("takes only what the page records, up to the longest recording", async () => {
	const mac = speech();
	const longest = wavOf(new Float32Array((RECORDING_SECONDS + 5) * RATE));
	assert.equal(longest.length, RECORDING_BYTES);
	assert.equal(isWav(longest), true);
	const longer = new Uint8Array(RECORDING_BYTES + 1);
	longer.set(longest);
	const stereo = SOUND.slice();
	stereo[22] = 2;
	const cut = SOUND.slice(0, -1);
	for (const bad of [new Uint8Array(), new Uint8Array(1_000), longer, stereo, cut])
		assert.equal(await key(mac.transcribe("vi", bad)), "badRecording");
	assert.deepEqual(ran, [], "nothing was started for them");
});

it("refuses more than two at once, and takes the next when one is done", async () => {
	const go = Promise.withResolvers<string>();
	helper.transcribe = () => go.promise;
	const mac = speech();
	const under = Array.from({ length: AT_ONCE }, () => mac.transcribe("vi", SOUND));
	assert.equal(await key(mac.transcribe("vi", SOUND)), "busy");
	go.resolve("ok");
	assert.deepEqual(await Promise.all(under), ["ok", "ok"]);
	assert.equal(await mac.transcribe("vi", SOUND), "ok");
	const wait = Promise.withResolvers<void>();
	const slow = speech({ run: (...args) => wait.promise.then(() => machine().run(...args)) });
	const speaking = Array.from({ length: AT_ONCE }, () => slow.say("en", "Hi."));
	assert.equal(await key(slow.say("en", "Hi.")), "busy");
	wait.resolve();
	await Promise.all(speaking);
});

it("looks once for all who ask at once and shortly after, and again when a download starts or ends", async (t) => {
	t.mock.timers.enable({ apis: ["Date"] });
	let said = "missing";
	helper.check = async () => said;
	const got = Promise.withResolvers<string>();
	helper.download = () => got.promise;
	const mac = speech();
	const ask = async () => {
		const all = Array.from({ length: 20 }, () => [mac.found("canListen", "vi"), mac.found("canSpeak", "vi")]);
		const states = (await Promise.all(all.flat())).map(({ state }) => state);
		return [...new Set(states)];
	};
	const looks = () =>
		["check", "-v", "-p"].map((word) => ran.filter(({ args }) => args[0] === word && args[1] !== "Linh").length);
	assert.deepEqual(await ask(), ["no-model", "ready"]);
	t.mock.timers.tick(FOUND_KEEP_MS - 1);
	await ask();
	assert.deepEqual(looks(), [1, 1, 1]);
	assert.equal((await mac.found("canListen", "en")).state, "no-model");
	assert.deepEqual(looks(), [2, 1, 2], "each language has its own");
	t.mock.timers.tick(1);
	await ask();
	assert.deepEqual(looks(), [3, 2, 3]);
	await mac.download("vi");
	assert.equal((await mac.found("canListen", "vi")).state, "downloading");
	said = "installed";
	got.resolve("");
	await sleep(0);
	assert.equal((await mac.found("canListen", "vi")).state, "ready");
});

it("says why there is no microphone", async () => {
	const states = async (over?: Partial<Machine>) => (await speech(over).canListen("vi")).state;
	assert.equal(await states(), "ready");
	for (const [said, state] of [
		["missing", "no-model"],
		["downloading", "downloading"],
		["unsupported", "unsupported"],
		["what", "failed"],
	]) {
		helper.check = async () => `${said}\n`;
		assert.equal(await states(), state);
	}
	tools = false;
	ran = [];
	assert.equal(await states(), "no-tools");
	assert.deepEqual(
		ran.map(({ file }) => file),
		["/usr/bin/xcode-select"],
		"the compiler, which opens a window without the tools, isn't started",
	);
	assert.equal(await states({ release: "24.6.0" }), "old-macos");
	ran = [];
	assert.equal(await states({ platform: "linux" }), "not-macos");
	const linux = speech({ platform: "linux" });
	assert.equal((await linux.canSpeak("vi")).state, "not-macos");
	assert.equal(await key(linux.transcribe("vi", SOUND)), "not-macos");
	assert.equal(await key(linux.say("vi", "Chào.")), "not-macos");
	assert.deepEqual(ran, [], "nothing is started on another system");
});

it("doesn't transcribe without the model, and gets it only when asked to", async () => {
	helper.check = async () => "missing";
	const got = Promise.withResolvers<string>();
	helper.download = () => got.promise;
	const mac = speech();
	assert.equal(await key(mac.transcribe("vi", SOUND)), "no-model");
	assert.equal((await mac.canListen("vi")).state, "no-model");
	const words = () => ran.map(({ args }) => args[0]);
	assert.equal(words().includes("download") || words().includes("transcribe"), false);
	await Promise.all([mac.download("vi"), mac.download("vi")]);
	await mac.download("vi");
	assert.equal(words().filter((word) => word === "download").length, 1);
	assert.equal((await mac.canListen("vi")).state, "downloading");
	assert.equal((await mac.canListen("en")).state, "no-model", "each language has its own");
	got.reject(Object.assign(new Error("failed"), { stderr: "no network\n" }));
	await sleep(0);
	assert.deepEqual(await mac.canListen("vi"), { state: "no-model", detail: "no network" });
	helper.download = async () => {
		helper.check = async () => "installed";
		return "";
	};
	await mac.download("vi");
	await sleep(0);
	assert.equal((await mac.canListen("vi")).state, "ready");
});

it("tries again to compile the helper after a failure", async () => {
	let fails = true;
	const mac = speech({
		run: async (file, args, options) => {
			if (file === "/usr/bin/xcrun" && fails) throw Object.assign(new Error("failed"), { stderr: "no space left" });
			return machine().run(file, args, options);
		},
	});
	assert.deepEqual(await mac.canListen("vi"), { state: "failed", detail: "no space left" });
	fails = false;
	assert.equal((await mac.canListen("vi")).state, "ready");
});

it("compiles the helper again, once, when its folder was emptied while the server runs", async () => {
	const mac = speech();
	assert.equal((await mac.canListen("vi")).state, "ready");
	await rm(folder, { recursive: true });
	assert.deepEqual(await Promise.all([mac.transcribe("vi", SOUND), mac.transcribe("vi", SOUND)]), [
		"Xin chào Goat.",
		"Xin chào Goat.",
	]);
	assert.equal(ran.filter(({ file }) => file === "/usr/bin/xcrun").length, 2);
});

it("speaks with the language's voice, the text from a file only this user reads and in no argument", async () => {
	const mac = speech();
	const text = '-o /tmp/x "; rm -rf ~ $(id)';
	assert.deepEqual(new TextDecoder().decode(await mac.say("vi", text)), "sound");
	await mac.say("en", "Hello.");
	const [vi, en] = ran.map(({ args }) => args);
	assert.deepEqual([vi![1], en![1]], ["Linh", "Samantha"]);
	assert.deepEqual(spokenText, [text, "Hello."]);
	assert.doesNotMatch(JSON.stringify(ran.map(({ args }) => args)), /rm -rf|Hello/);
	assert.equal((await mac.canSpeak("vi")).state, "ready");
	voices = "Samantha            en_US    # Hello!\nLinhda            vi_VN    # Hello!\n";
	assert.equal((await mac.canSpeak("vi")).state, "no-voice");
});

it(
	"speaks with the real say, and keeps the text out of the error of a failure, a time out and a Stop",
	{
		skip: process.platform !== "darwin",
	},
	async () => {
		const text = "-o [[slnc 200]] a secret sentence. ".repeat(10);
		const real = (change: (args: readonly string[], options: RunOptions) => [readonly string[], RunOptions]) =>
			speech({
				run: (file, args, options) => {
					assert.doesNotMatch(args.join(" "), /secret/);
					return runHere(file, ...change(args, options));
				},
			});
		const sound = await real((args, options) => [args, options]).say("en", text);
		assert.equal(new TextDecoder().decode(sound.slice(4, 8)), "ftyp");
		const stop = new AbortController();
		const quiet = (error: Error) => {
			assert.match(error.message, /^not spoken: /);
			assert.doesNotMatch(error.message, /secret/);
			return true;
		};
		const failing = real((args, options) => [["--no-such-option", ...args], options]);
		await assert.rejects(failing.say("en", text), quiet);
		assert.deepEqual(await left(), []);
		const late = real((args, options) => [args, { ...options, timeoutMs: 20 }]);
		await assert.rejects(late.say("en", text), quiet);
		assert.deepEqual(await left(), []);
		const stopped = real((args, options) => {
			setTimeout(() => stop.abort(), 20);
			return [args, options];
		});
		await assert.rejects(stopped.say("en", text, stop.signal), quiet);
	},
);

/** A `say` that never ends the first `hangs` times: a real program, ended by the limit given here in place of the asked one. */
function hanging(hangs: number, limitMs = 300) {
	const limits: number[] = [];
	const seconds = `600.${process.pid}${Math.floor(Math.random() * 1e6)}`;
	const running = () =>
		execFileSync("/bin/ps", ["-axo", "args="], { encoding: "utf8" })
			.split("\n")
			.filter((line) => line === `/bin/sleep ${seconds}`).length;
	const mac = speech({
		run: (file, args, options) => {
			assert.equal(running(), 0, "the one before still runs");
			limits.push(options.timeoutMs);
			if (limits.length > hangs) return machine().run(file, args, options);
			return runHere("/bin/sleep", [seconds], { ...options, timeoutMs: limitMs });
		},
	});
	return { mac, limits, running };
}

it("tries again when say never ends, each time with more time for one that is only slow", async () => {
	for (const hangs of [1, 2]) {
		const { mac, limits, running } = hanging(hangs);
		assert.equal(new TextDecoder().decode(await mac.say("en", "Hello.")), "sound");
		assert.deepEqual(limits, [10_000, 20_000, 30_000].slice(0, hangs + 1));
		assert.equal(running(), 0);
	}
	const { mac, limits, running } = hanging(3);
	assert.equal(await key(mac.say("en", "Hello.")), "notSpoken");
	assert.deepEqual([limits, running()], [[10_000, 20_000, 30_000], 0]);
	assert.equal(new TextDecoder().decode(await mac.say("en", "Hello.")), "sound", "and speaks the next answer");
});

it("doesn't answer with what a say that never ended had written", async () => {
	const limits: number[] = [];
	const mac = speech({
		run: async (_file, args, options) => {
			limits.push(options.timeoutMs);
			await writeFile(args[args.indexOf("-o") + 1]!, "sou");
			throw Object.assign(new Error("Command failed"), { killed: true, signal: "SIGKILL", code: null });
		},
	});
	assert.equal(await key(mac.say("en", "Hello.")), "notSpoken");
	assert.deepEqual(limits, [10_000, 20_000, 30_000]);
});

it("doesn't try say again after a failure, nor for a reader who left", async () => {
	let tries = 0;
	const failing = speech({
		run: (_file, _args, options) => {
			tries++;
			return runHere("/usr/bin/false", [], options);
		},
	});
	assert.equal(await key(failing.say("en", "Hello.")), "notSpoken");
	assert.equal(tries, 1);
	const { mac, limits } = hanging(3, 60_000);
	const stop = new AbortController();
	const speaking = key(mac.say("en", "Hello.", stop.signal));
	while (limits.length === 0) await sleep(5);
	stop.abort();
	assert.equal(await speaking, "notSpoken");
	assert.equal(limits.length, 1);
	// Left just as the time ran out.
	const late = new AbortController();
	let ranOut = 0;
	const both = speech({
		run: async () => {
			ranOut++;
			late.abort();
			throw Object.assign(new Error("Command failed"), { killed: true, signal: "SIGKILL", code: null });
		},
	});
	assert.equal(await key(both.say("en", "Hello.", late.signal)), "notSpoken");
	assert.equal(ranOut, 1);
});

it("ends what a program started when it is stopped or takes too long", async () => {
	for (const how of ["stopped", "too long"]) {
		const stop = new AbortController();
		const began = Date.now();
		const file = join(dirname(folder), "child");
		// With job control the child gets a process group of its own, as the Swift compiler's do.
		const args = ["-c", 'set -m; sleep 60 & echo $! > "$0"; wait', file];
		const running = runHere("/bin/bash", args, {
			timeoutMs: how === "stopped" ? 60_000 : 1_500,
			signal: stop.signal,
			family: true,
		});
		const ended = assert.rejects(running);
		let child = 0;
		while (child === 0) {
			assert.ok(Date.now() - began < 20_000);
			await sleep(20);
			child = existsSync(file) ? Number(await readFile(file, "utf8")) : 0;
		}
		if (how === "stopped") stop.abort();
		await ended;
		const lives = () => {
			try {
				return process.kill(child, 0);
			} catch {
				return false;
			}
		};
		for (let tries = 0; lives() && tries < 50; tries++) await sleep(20);
		const left = lives();
		if (left) process.kill(child, "SIGKILL");
		assert.equal(left, false, how);
		await rm(file);
	}
});

it("takes time in step with an answer's length, whatever the answer repeats", () => {
	// Patterns that look ahead from every mark took a minute for one of these.
	const units = [
		"[",
		"![",
		"[a](",
		"[)!",
		"[a]",
		"<a",
		"</a ",
		"```\n",
		"~~~a\n",
		"`",
		"|",
		"\n ",
		"https://",
		"1.",
		"(",
		"](",
	];
	for (const unit of units) {
		const began = performance.now();
		spoken(unit.repeat(200_000 / unit.length), "en");
		const took = performance.now() - began;
		assert.ok(took < 3_000, `${JSON.stringify(unit)}: ${Math.round(took)} ms`);
	}
	assert.equal(spoken(`\`\`\`\n${"code\n".repeat(40_000)}\`\`\`\nIt is done.`, "en"), "It is done.");
});

it("speaks the first sentences only, without code, tables, links and Markdown", () => {
	const answer = [
		"## Kết quả",
		"Bản dựng **bị lỗi** ở [trang này](https://example.com/x).",
		"```sh",
		"rm -rf build",
		"```",
		"| a | b |",
		"- Xem `npm test` nhé: https://example.com",
	].join("\n");
	assert.equal(spoken(answer, "vi"), "Kết quả\nBản dựng bị lỗi ở trang này.\nXem npm test nhé:");
	assert.equal(spoken("```ts\nconst a = 1;\n```", "en"), "");
	assert.equal(spoken("Look:\n```\nnever closed\nsecret", "en"), "Look:");
	assert.equal(spoken("One.\n~~~\n```\ncode\n~~~\nTwo.", "en"), "One.\nTwo.");
	assert.equal(
		spoken("See [Foo](https://example.com/Foo_(bar)) and ![a](b.png)<b>this</b>.", "en"),
		"See Foo) and this.",
	);
	assert.equal(spoken("a [[slnc 99999999]] b\u0000", "en"), "a slnc 99999999 b");
	const long = spoken("This is a sentence of the answer. ".repeat(50), "en");
	assert.ok(long.length <= SPOKEN_MAX && long.length > SPOKEN_MAX / 2 && long.endsWith("answer."));
	const endless = spoken("word ".repeat(500), "en");
	assert.ok(endless.length <= SPOKEN_MAX && endless.endsWith("word"));
});
