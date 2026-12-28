// Speech to text and back by macOS's own programs. Everything is started by path with a list of arguments, never a shell.
import { execFile, execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";
import type { MessageData } from "@earendil-works/pi-roam/v1";
import type { HEX_HERE, VoiceState } from "./contract.ts";
import { HEX, HEX_MS, heardIn } from "./hex.ts";
import { LISTEN_SWIFT } from "./listen.ts";
import { LIVE_SWIFT } from "./live-listen.ts";
import { messages } from "./messages.ts";
import type { Language } from "./text.ts";
import { isWav, plainWav } from "./wav.ts";

type State = VoiceState["listen"];
type Found = { readonly state: State; readonly detail: string };
/** `family`: the program starts others, which end with it. */
export type RunOptions = {
	readonly timeoutMs: number;
	readonly signal?: AbortSignal | undefined;
	readonly family?: boolean;
};
/** The machine: a test gives its own. `run` answers what a program printed and fails when it did. */
export type Machine = {
	readonly platform: string;
	readonly release: string;
	readonly run: (file: string, args: readonly string[], options: RunOptions) => Promise<string>;
};

/** How many recordings are transcribed, and answers spoken, at once. */
export const AT_ONCE = 2;
/** How long what was found here is told again without looking. */
export const FOUND_KEEP_MS = 5_000;
/** macOS's `say` now and then never ends; else it takes 2 s. Each try has longer, for a Mac so busy that it is only slow. */
const SAY_MS = [10_000, 20_000, 30_000];
const TRANSCRIPT_MAX = 20_000;
/** macOS 26. */
const DARWIN_MIN = 25;
export const LOCALES = { vi: "vi-VN", en: "en-US" } as const;
export const VOICES = { vi: ["Linh", "vi_VN"], en: ["Samantha", "en_US"] } as const;
const TEMPORARY = "tmp-";
const SOURCES = { listen: LISTEN_SWIFT, live: LIVE_SWIFT } as const;
const LISTEN_STATES: Readonly<Record<string, State>> = {
	installed: "ready",
	downloading: "downloading",
	missing: "no-model",
	unsupported: "unsupported",
};

export class VoiceError extends Error {
	readonly words: MessageData;
	/** What keeps macOS from hearing; undefined when it wasn't asked. */
	readonly macos: State | undefined;

	constructor(text: string, words: MessageData, macos?: State) {
		super(text);
		this.words = words;
		this.macos = macos;
	}
}

/** Ends what `pid` started, each in a process group of its own; at once, as a closing server waits for nothing. */
function endChildren(pid: number): void {
	try {
		// Stopped, it starts no more.
		process.kill(pid, "SIGSTOP");
		const lines = execFileSync("/bin/ps", ["-axo", "pid=,ppid="], { encoding: "utf8", timeout: 5_000 }).split("\n");
		const all = lines.map((line) => line.trim().split(/\s+/).map(Number));
		const family = [pid];
		for (const parent of family) for (const [child, of] of all) if (of === parent) family.push(child!);
		for (const child of family.slice(1)) process.kill(child, "SIGKILL");
	} catch {
		// It has ended, or a child has.
	}
}

export const runHere: Machine["run"] = async (file, args, { timeoutMs, signal, family = false }) => {
	signal?.throwIfAborted();
	const ends = family ? AbortSignal.any([AbortSignal.timeout(timeoutMs), ...(signal ? [signal] : [])]) : signal;
	let pid: number | undefined;
	// Before the program's own end, which `execFile` listens for after this.
	const onEnd = () => pid !== undefined && endChildren(pid);
	if (family) ends?.addEventListener("abort", onEnd, { once: true });
	try {
		const running = promisify(execFile)(file, [...args], {
			timeout: family ? 0 : timeoutMs,
			killSignal: "SIGKILL",
			maxBuffer: 1024 * 1024,
			signal: ends,
		});
		pid = running.child.pid;
		return (await running).stdout;
	} finally {
		ends?.removeEventListener("abort", onEnd);
	}
};

const whyOf = (error: unknown) => {
	const { stderr, message } = error as { stderr?: string; message: string };
	return (stderr?.trim() || message).slice(0, 300);
};

export class Speech {
	readonly #machine: Machine;
	/** This plugin's own: the helper, and a temporary folder for each call. */
	readonly #folder: string;
	readonly #downloads = new Map<Language, "under-way" | { readonly failed: string }>();
	readonly #found = new Map<string, { readonly answer: Promise<unknown>; until: number }>();
	readonly #helpers = new Map<keyof typeof SOURCES, Promise<string>>();
	#transcribing = 0;
	#speaking = 0;
	#live: AbortSignal | undefined;

	constructor(machine: Machine, folder: string) {
		this.#machine = machine;
		this.#folder = folder;
	}

	/** Removes what a server that was cut off left behind. A download and the compiler end with `live`. */
	async open(live: AbortSignal | undefined): Promise<void> {
		this.#live = live;
		const left = await readdir(this.#folder).catch(() => []);
		for (const name of left)
			if (name.startsWith(TEMPORARY)) await rm(join(this.#folder, name), { recursive: true, force: true });
	}

	/** `canListen` or `canSpeak`, looked up once for all who ask at once and shortly after. */
	found(what: "canListen" | "canSpeak", language: Language): Promise<Found> {
		return this.#once(`${what} ${language}`, () => this[what](language));
	}

	hexHere(): Promise<(typeof HEX_HERE)[number]> {
		return this.#once("hex", async () => {
			if (this.#machine.platform !== "darwin") return "missing";
			return this.#machine.run(HEX, ["--version"], { timeoutMs: 5_000 }).then(
				() => "ready",
				(error) => (error.code === "ENOENT" ? "missing" : "broken"),
			);
		});
	}

	#once<A>(key: string, look: () => Promise<A>): Promise<A> {
		const had = this.#found.get(key);
		if (had !== undefined && Date.now() < had.until) return had.answer as Promise<A>;
		const now = { answer: look(), until: Number.POSITIVE_INFINITY };
		this.#found.set(key, now);
		void now.answer.then(() => {
			now.until = Date.now() + FOUND_KEEP_MS;
		});
		return now.answer;
	}

	async canListen(language: Language): Promise<Found> {
		const missing = await this.#missing();
		if (missing !== undefined) return { state: missing, detail: "" };
		const download = this.#downloads.get(language);
		if (download === "under-way") return { state: "downloading", detail: "" };
		try {
			const said = await this.#listen(["check", LOCALES[language]], { timeoutMs: 20_000 });
			const state = LISTEN_STATES[said.trim()] ?? "failed";
			return { state, detail: state === "no-model" ? (download?.failed ?? "") : "" };
		} catch (error) {
			return { state: "failed", detail: whyOf(error) };
		}
	}

	async canSpeak(language: Language): Promise<Found> {
		if (this.#machine.platform !== "darwin") return { state: "not-macos", detail: "" };
		const [name, locale] = VOICES[language];
		try {
			const voices = await this.#machine.run("/usr/bin/say", ["-v", "?"], { timeoutMs: 20_000 });
			const has = voices.split("\n").some((line) => line.startsWith(`${name} `) && line.includes(` ${locale} `));
			return { state: has ? "ready" : "no-voice", detail: "" };
		} catch (error) {
			return { state: "failed", detail: whyOf(error) };
		}
	}

	/** What Hex heard; undefined when it is missing, slow or fails, for the caller to ask macOS. */
	transcribeByHex(language: Language, audio: Uint8Array, signal?: AbortSignal): Promise<string | undefined> {
		return this.#hearing(audio, async () => {
			if (this.#machine.platform !== "darwin") return undefined;
			return this.#temporary(async (folder) => {
				const file = join(folder, "recording.wav");
				await writeFile(file, plainWav(audio), { mode: 0o600 });
				const args = ["transcribe", "--json", "--language", language, file];
				const printed = await this.#machine.run(HEX, args, { timeoutMs: HEX_MS, signal }).catch((error) => {
					if (signal?.aborted) throw error;
					return String((error as { stdout?: unknown }).stdout);
				});
				return heardIn(printed)?.trim().slice(0, TRANSCRIPT_MAX);
			});
		});
	}

	transcribe(language: Language, audio: Uint8Array, signal?: AbortSignal): Promise<string> {
		return this.#hearing(audio, async () => {
			const { state } = await this.canListen(language);
			if (state !== "ready")
				throw new VoiceError(
					`can't transcribe: ${state}`,
					messages.message(state === "off" ? "voiceOff" : state),
					state,
				);
			return await this.#temporary(async (folder) => {
				const file = join(folder, "recording.wav");
				await writeFile(file, audio, { mode: 0o600 });
				const said = await this.#listen(["transcribe", LOCALES[language], file], { timeoutMs: 120_000, signal });
				return said.trim().slice(0, TRANSCRIPT_MAX);
			});
		});
	}

	/** One of the few recordings worked on at once. */
	async #hearing<A>(audio: Uint8Array, act: () => Promise<A>): Promise<A> {
		if (!isWav(audio)) throw new VoiceError("not a recording of the page", messages.message("badRecording"));
		if (this.#transcribing >= AT_ONCE) throw new VoiceError("busy", messages.message("busy"));
		this.#transcribing++;
		try {
			return await act();
		} catch (error) {
			if (error instanceof VoiceError) throw error;
			throw new VoiceError(`not transcribed: ${whyOf(error)}`, messages.message("notWritten"), "failed");
		} finally {
			this.#transcribing--;
		}
	}

	async say(language: Language, text: string, signal?: AbortSignal): Promise<Uint8Array> {
		if (this.#machine.platform !== "darwin") throw new VoiceError("not macOS", messages.message("not-macos"));
		if (this.#speaking >= AT_ONCE) throw new VoiceError("busy", messages.message("busy"));
		this.#speaking++;
		try {
			return await this.#temporary(async (folder) => {
				const file = join(folder, "answer.m4a");
				// Not as an argument: those are in the Mac's process list, and in the error of a program that failed.
				const words = join(folder, "answer.txt");
				await writeFile(words, text, { mode: 0o600 });
				const args = ["-v", VOICES[language][0], "-o", file, "--data-format=aac", "-f", words];
				for (const timeoutMs of SAY_MS)
					try {
						await this.#machine.run("/usr/bin/say", args, { timeoutMs, signal });
						break;
					} catch (error) {
						// Ended by its limit, and gone by now.
						const ranOut = (error as { killed?: boolean }).killed === true;
						if (!ranOut || signal?.aborted || timeoutMs === SAY_MS.at(-1)) throw error;
					}
				return new Uint8Array(await readFile(file));
			});
		} catch (error) {
			throw new VoiceError(`not spoken: ${whyOf(error)}`, messages.message("notSpoken"));
		} finally {
			this.#speaking--;
		}
	}

	/** Starts it and answers; one per language at once. */
	async download(language: Language): Promise<void> {
		if ((await this.canListen(language)).state !== "no-model" || this.#downloads.get(language) === "under-way")
			return;
		this.#downloads.set(language, "under-way");
		this.#found.clear();
		this.#listen(["download", LOCALES[language]], { timeoutMs: 60 * 60_000, signal: this.#live })
			.then(
				() => this.#downloads.delete(language),
				(error) => this.#downloads.set(language, { failed: whyOf(error) }),
			)
			.then(() => this.#found.clear());
	}

	async #missing(): Promise<State | undefined> {
		const { platform, release, run } = this.#machine;
		if (platform !== "darwin") return "not-macos";
		if (Number.parseInt(release, 10) < DARWIN_MIN) return "old-macos";
		// Asked first: without the tools, starting the compiler opens a window on that Mac.
		return run("/usr/bin/xcode-select", ["-p"], { timeoutMs: 20_000 }).then(
			() => undefined,
			() => "no-tools" as const,
		);
	}

	async #listen(args: readonly string[], options: RunOptions): Promise<string> {
		return this.#machine.run(await this.#helper("listen"), args, options);
	}

	/** The program of the live mode, once macOS can hear the language. */
	async liveHelper(language: Language): Promise<string> {
		const { state } = await this.canListen(language);
		if (state !== "ready") throw new VoiceError(`can't listen: ${state}`, messages.message(state as "failed"), state);
		return this.#helper("live").catch((error) => {
			throw new VoiceError(`no live helper: ${whyOf(error)}`, messages.message("failed"), "failed");
		});
	}

	async #helper(name: keyof typeof SOURCES): Promise<string> {
		const made = () => {
			const now = this.#helpers.get(name) ?? this.#compiled(name);
			this.#helpers.set(name, now);
			return now;
		};
		const had = made();
		try {
			const helper = await had;
			// A program that cleans up may empty the cache folder while the server runs.
			if (existsSync(helper)) return helper;
			if (this.#helpers.get(name) === had) this.#helpers.delete(name);
			return await made();
		} catch (error) {
			this.#helpers.delete(name);
			throw error;
		}
	}

	/** The helper's path, compiled once for each text of it. */
	async #compiled(name: keyof typeof SOURCES): Promise<string> {
		const digest = createHash("sha256").update(SOURCES[name]).digest("hex").slice(0, 16);
		const helper = join(this.#folder, `${name}-${digest}`);
		if (existsSync(helper)) return helper;
		return this.#temporary(async (folder) => {
			const [source, made] = [join(folder, "listen.swift"), join(folder, "listen")];
			await writeFile(source, SOURCES[name]);
			const target = [`${process.arch === "arm64" ? "arm64" : "x86_64"}-apple-macos26.0`];
			const args = ["-O", "-swift-version", "5", "-target", ...target, "-module-cache-path", join(folder, "cache")];
			await this.#machine.run("/usr/bin/xcrun", ["swiftc", ...args, "-o", made, source], {
				timeoutMs: 180_000,
				signal: this.#live,
				family: true,
			});
			await rename(made, helper);
			return helper;
		});
	}

	/** A folder of its own for one call, only this user's, gone when the call ends in any way. */
	async #temporary<A>(act: (folder: string) => Promise<A>): Promise<A> {
		await mkdir(this.#folder, { recursive: true, mode: 0o700 });
		const folder = await mkdtemp(join(this.#folder, TEMPORARY));
		try {
			return await act(folder);
		} finally {
			await rm(folder, { recursive: true, force: true });
		}
	}
}
