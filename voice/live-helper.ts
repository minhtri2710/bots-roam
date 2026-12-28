// The running helper of one live mode (./live-listen.ts), spoken to over its input and output only.
import { type ChildProcessWithoutNullStreams, spawn } from "node:child_process";
import { LOCALES, VOICES } from "./speech.ts";
import type { Language } from "./text.ts";

const START_MS = 20_000;
/** Longer than macOS takes to close what was said, also with a busy Mac. */
const CLOSE_MS = 5_000;
const SAY_MS = 20_000;

/** `turn`: how many closes came before. */
type Words = { readonly turn: number; readonly text: string };
type Said = { readonly parts: Buffer[]; rate: number; readonly done: (sound: Uint8Array | null) => void };

export class LiveHelper {
	readonly #child: ChildProcessWithoutNullStreams;
	readonly #onWords: (words: Words) => void;
	readonly #onEnd: () => void;
	readonly #ready = Promise.withResolvers<void>();
	readonly #sayings = new Map<number, Said>();
	#closing: ((words: Words) => void)[] = [];
	#turn = 0;
	#line = "";
	#closed = "";
	#next = 0;
	#over = false;

	/** `onEnd`: it ended without being told to. */
	constructor(file: string, language: Language, onWords: (words: Words) => void, onEnd: () => void) {
		this.#onWords = onWords;
		this.#onEnd = onEnd;
		this.#ready.promise.catch(() => {});
		this.#child = spawn(file, [LOCALES[language], ...VOICES[language]], { stdio: "pipe" });
		this.#child.stdout.setEncoding("utf8").on("data", (text: string) => this.#read(text));
		// Its words of a failure name no speech; they aren't kept either.
		this.#child.stderr.resume();
		this.#child.stdin.on("error", () => {});
		this.#child.on("error", () => this.#ended());
		this.#child.on("exit", () => this.#ended());
	}

	get pid(): number | undefined {
		return this.#child.pid;
	}

	started(): Promise<void> {
		return this.#within(this.#ready.promise, START_MS);
	}

	names(names: readonly string[]): void {
		this.#send("n", names.map((name) => name.replace(/\s+/g, " ")).join("\n"));
	}

	hear(sound: Uint8Array): void {
		this.#send("a", sound);
	}

	close(): Promise<Words> {
		const { promise, resolve } = Promise.withResolvers<Words>();
		this.#closing.push(resolve);
		this.#send("f");
		return this.#within(promise, CLOSE_MS);
	}

	say(text: string): Promise<Uint8Array | null> {
		const id = ++this.#next;
		const { promise, resolve } = Promise.withResolvers<Uint8Array | null>();
		this.#sayings.set(id, { parts: [], rate: 0, done: resolve });
		this.#send("s", `${id} ${text}`);
		return this.#within(promise, SAY_MS);
	}

	quiet(): void {
		this.#send("q");
		this.#drop();
	}

	end(): void {
		if (this.#over) return;
		this.#over = true;
		this.#child.kill("SIGKILL");
		this.#settle();
	}

	#ended(): void {
		if (this.#over) return;
		this.#over = true;
		this.#settle();
		this.#onEnd();
	}

	#settle(): void {
		this.#ready.reject(new Error("the voice helper ended"));
		this.#drop();
		for (const done of this.#closing.splice(0)) done({ turn: this.#turn, text: this.#closed.trim() });
	}

	#drop(): void {
		for (const { done } of this.#sayings.values()) done(null);
		this.#sayings.clear();
	}

	/** One that doesn't answer in time is broken: it ends. */
	async #within<A>(promise: Promise<A>, ms: number): Promise<A> {
		const timer = setTimeout(() => {
			this.#child.kill("SIGKILL");
			this.#ended();
		}, ms);
		try {
			return await promise;
		} finally {
			clearTimeout(timer);
		}
	}

	#send(kind: string, content: string | Uint8Array = ""): void {
		if (this.#over) return;
		const body = Buffer.from(content as string);
		const head = Buffer.alloc(5);
		head.write(kind);
		head.writeUInt32LE(body.length, 1);
		this.#child.stdin.write(Buffer.concat([head, body]));
	}

	#read(text: string): void {
		if (this.#over) return;
		const lines = (this.#line + text).split("\n");
		this.#line = lines.pop()!;
		for (const line of lines) this.#take(JSON.parse(line));
	}

	#take(one: { kind: string; text: string; id: number; rate: number; data: string }): void {
		switch (one.kind) {
			case "ready":
				this.#ready.resolve();
				break;
			case "part":
				this.#onWords({ turn: this.#turn, text: (this.#closed + one.text).trim() });
				break;
			case "text":
				this.#closed += one.text;
				this.#onWords({ turn: this.#turn, text: this.#closed.trim() });
				break;
			case "final": {
				const closed = { turn: this.#turn++, text: this.#closed.trim() };
				this.#closed = "";
				this.#onWords({ turn: this.#turn, text: "" });
				this.#closing.shift()?.(closed);
				break;
			}
			case "sound": {
				const saying = this.#sayings.get(one.id);
				if (saying === undefined) break;
				saying.rate = one.rate;
				saying.parts.push(Buffer.from(one.data, "base64"));
				break;
			}
			case "said": {
				const saying = this.#sayings.get(one.id);
				this.#sayings.delete(one.id);
				saying?.done(wav(Buffer.concat(saying.parts), saying.rate));
			}
		}
	}
}

/** 16-bit mono sound as a file a browser plays. */
function wav(sound: Buffer, rate: number): Uint8Array | null {
	if (sound.length === 0) return null;
	const head = Buffer.alloc(44);
	head.write("RIFF", 0);
	head.writeUInt32LE(36 + sound.length, 4);
	head.write("WAVEfmt ", 8);
	head.writeUInt32LE(16, 16);
	head.writeUInt16LE(1, 20);
	head.writeUInt16LE(1, 22);
	head.writeUInt32LE(rate, 24);
	head.writeUInt32LE(rate * 2, 28);
	head.writeUInt16LE(2, 32);
	head.writeUInt16LE(16, 34);
	head.write("data", 36);
	head.writeUInt32LE(sound.length, 40);
	return new Uint8Array(Buffer.concat([head, sound]));
}
