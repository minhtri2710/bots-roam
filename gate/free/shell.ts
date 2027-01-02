// Takes a shell command apart into its simple commands, pure: also those in groups, loops, substitutions and here-documents. What
// it can't follow has no answer, so that a person is asked. It knows nothing of what a command does.

/** Stands in a word for what only the shell knows, such as a variable's value. */
export const OPEN = "\u0001";
/**
 * One simple command, its words without quotes. input: what it is given to read, as far as it stands in the command. files: what
 * the shell opens for it, to read or to write.
 */
export type Command = {
	readonly words: readonly string[];
	readonly input: readonly string[];
	readonly files: readonly string[];
};

class Unread extends Error {}
const DEEPEST = 8;
const NAME = /[A-Za-z_]\w*|[\d@*#?$!-]/y;
/** What begins a command within what isn't taken apart. */
const RUNS = /[$<>]\(|`/;
/** What may stand before a command and is none. */
const LEADS = new Set(["if", "then", "elif", "else", "while", "until", "do", "!", "{", "}"]);

class Reader {
	readonly #text: string;
	readonly #depth: number;
	readonly #found: Command[];
	/** Whether it reads what stands in "$( … )", and ends with it. */
	readonly #isNested: boolean;
	#isDone = false;
	#at: number;
	#words: string[] = [];
	#word: string | undefined;
	#input: string[] = [];
	#files: string[] = [];
	/** Where the next word goes, when it isn't one of the command. */
	#next: "read" | "write" | "string" | { strips: boolean } | undefined;
	#documents: { end: string; strips: boolean; isPlain: boolean; input: string[] }[] = [];
	#isQuoted = false;
	#groups = 0;

	constructor(text: string, { depth, found, from }: { depth: number; found: Command[]; from?: number }) {
		if (depth > DEEPEST) throw new Unread();
		this.#text = text;
		this.#depth = depth;
		this.#found = found;
		this.#at = from ?? 0;
		this.#isNested = from !== undefined;
	}

	/** Answers where it ended. */
	read(): number {
		while (!this.#isDone && this.#at < this.#text.length) this.#step();
		this.#end();
		if (this.#documents.length > 0 || this.#groups !== 0 || this.#isDone !== this.#isNested) throw new Unread();
		return this.#at;
	}

	#add(text: string) {
		this.#word = (this.#word ?? "") + text;
	}
	#has(text: string) {
		return this.#text.startsWith(text, this.#at);
	}
	#take(text: string): boolean {
		if (!this.#has(text)) return false;
		this.#at += text.length;
		return true;
	}
	/** Reads the commands up to the ")" that ends them, and stands for what they print. */
	#nested(): void {
		const inside = { depth: this.#depth + 1, found: this.#found, from: this.#at };
		this.#at = new Reader(this.#text, inside).read();
		this.#add(OPEN);
	}

	#step(): void {
		const sign = this.#text[this.#at]!;
		if (sign === "\n") {
			this.#at++;
			this.#end();
			this.#bodies();
		} else if (sign === " " || sign === "\t") {
			this.#at++;
			this.#close();
		} else if (sign === "#" && this.#word === undefined) {
			const end = this.#text.indexOf("\n", this.#at);
			this.#at = end < 0 ? this.#text.length : end;
		} else if (this.#word === undefined && this.#words.join() === "for" && this.#take("((")) {
			this.#sum(";");
			this.#words = [];
		} else if (this.#word === undefined && this.#isFirst() && this.#has("[[")) this.#test();
		else if (this.#word === undefined && this.#isFirst() && this.#take("((")) this.#sum();
		else if (/[;&|<>()]/.test(sign)) this.#sign();
		else this.#part(false);
	}
	#isFirst() {
		if (this.#words.length > 50) return false;
		return this.#words.every((word) => LEADS.has(word));
	}

	/** A piece of a word. */
	#part(isIn: boolean): void {
		const sign = this.#text[this.#at++]!;
		if (/\p{Cc}/u.test(sign) && sign !== "\n" && sign !== "\t" && sign !== OPEN) throw new Unread();
		if (sign === "\\") {
			const next = this.#text[this.#at++];
			if (next === undefined) throw new Unread();
			if (next === "\n") return;
			this.#add(isIn && !/[$`"\\]/.test(next) ? `\\${next}` : next);
			this.#isQuoted = true;
		} else if (sign === "$") this.#dollar(isIn);
		else if (sign === "`") {
			let text = "";
			for (;;) {
				const next = this.#text[this.#at++];
				if (next === undefined) throw new Unread();
				if (next === "`") break;
				if (next === "\\" && /[$`\\]/.test(this.#text[this.#at] ?? "")) text += this.#text[this.#at++];
				else text += next;
			}
			new Reader(text, { depth: this.#depth + 1, found: this.#found }).read();
			this.#add(OPEN);
		} else if (sign === "'" && !isIn) {
			const end = this.#text.indexOf("'", this.#at);
			if (end < 0) throw new Unread();
			this.#add(this.#text.slice(this.#at, end));
			this.#isQuoted = true;
			this.#at = end + 1;
		} else if (sign === '"' && !isIn) {
			this.#add("");
			this.#isQuoted = true;
			while (!this.#take('"')) {
				if (this.#at >= this.#text.length) throw new Unread();
				this.#part(true);
			}
		} else this.#add(sign);
	}

	#dollar(isIn: boolean): void {
		if (this.#take("((")) {
			// Two groups may begin so as well.
			this.#sum();
			this.#add(OPEN);
		} else if (this.#take("(")) this.#nested();
		else if (this.#take("{")) {
			const inside = this.#until("{", "}");
			if (RUNS.test(inside)) throw new Unread();
			this.#add(OPEN);
		} else if (!isIn && (this.#has("'") || this.#has('"'))) {
			// What its escapes spell isn't read.
			if (this.#has("'")) throw new Unread();
		} else {
			NAME.lastIndex = this.#at;
			const name = NAME.exec(this.#text)?.[0];
			this.#at += name?.length ?? 0;
			this.#add(name === undefined ? "$" : OPEN);
		}
	}

	/** The text up to the sign that closes what was just opened, quotes and all. */
	#until(open: string, end: string): string {
		const from = this.#at;
		for (let deep = 1; ; ) {
			const sign = this.#text[this.#at++];
			if (sign === undefined) throw new Unread();
			if (sign === "\\") this.#at++;
			else if (sign === "'" || sign === '"' || sign === "`") {
				while (this.#text[this.#at] !== sign) {
					if (this.#at >= this.#text.length) throw new Unread();
					// A quote in a substitution in quotes may end either.
					if (sign === '"' && /^(?:\$\(|`)/.test(this.#text.slice(this.#at, this.#at + 2))) throw new Unread();
					this.#at += sign !== "'" && this.#text[this.#at] === "\\" ? 2 : 1;
				}
				this.#at++;
			} else if (sign === open) deep++;
			else if (sign === end && --deep === 0) return this.#text.slice(from, this.#at - 1);
		}
	}
	/** Skips what is reckoned: nothing runs there unless a substitution does. */
	#sum(more = ""): void {
		const to = this.#text.indexOf("))", this.#at);
		const all = this.#text.slice(this.#at, to);
		const inside = more === "" ? all : all.replaceAll(more, " ");
		if (to < 0 || !/^[\w\s$+\-*/%<>=!&|^~?:,.()[\]{}#@]*$/.test(inside) || /\$\(|^[^(]*\)/.test(inside))
			throw new Unread();
		this.#at = to + 2;
	}
	/** [[ … ]], whose signs mean no command. */
	#test(): void {
		this.#at += 2;
		this.#add("[[");
		this.#close();
		for (;;) {
			if (this.#at >= this.#text.length) throw new Unread();
			if (/^\]\](?=[\s;&|)]|$)/.test(this.#text.slice(this.#at, this.#at + 3)) && this.#word === undefined) {
				this.#at += 2;
				return;
			}
			if (this.#has("<(") || this.#has(">(")) throw new Unread();
			if (/\s/.test(this.#text[this.#at]!)) {
				this.#at++;
				this.#close();
			} else this.#part(false);
		}
	}

	#sign(): void {
		const [number] = /^(?:\d+|\{\w+\})$/.exec(this.#isQuoted ? "" : (this.#word ?? "")) ?? [];
		if ((this.#has("<") || this.#has(">")) && number !== undefined) this.#word = undefined;
		if (this.#has("<(") || this.#has(">(")) {
			this.#at += 2;
			this.#nested();
			return;
		}
		if (this.#take("<<<")) this.#to("string");
		else if (this.#take("<<-")) this.#to({ strips: true });
		else if (this.#take("<<")) this.#to({ strips: false });
		else if (this.#take("<>") || this.#take("&>>") || this.#take("&>") || this.#take(">>") || this.#take(">|"))
			this.#to("write");
		else if (this.#take("<&")) this.#to("read");
		else if (this.#take(">&") || this.#take(">")) this.#to("write");
		else if (this.#take("<")) this.#to("read");
		else if (this.#take("(")) this.#group();
		else if (this.#take(")")) this.#ungroup();
		else if (this.#take("||") || this.#take("&&") || this.#take("|&")) this.#end();
		else {
			this.#at++;
			this.#end();
		}
	}
	#to(next: "read" | "write" | "string" | { strips: boolean }): void {
		this.#close();
		if (this.#next !== undefined) throw new Unread();
		this.#next = next;
	}

	#group(): void {
		const word = this.#word;
		if (word?.endsWith("=")) {
			if (RUNS.test(this.#until("(", ")"))) throw new Unread();
			this.#add(OPEN);
			return;
		}
		this.#close();
		const [name, ...more] = this.#words.filter((one) => !LEADS.has(one));
		if (/^\s*\)/.test(this.#text.slice(this.#at))) {
			// The name of a function; what it does is read where it stands.
			if (name === undefined || more.length > (name === "function" ? 1 : 0)) throw new Unread();
			this.#at = this.#text.indexOf(")", this.#at) + 1;
			this.#words = [];
			return;
		}
		if (word !== undefined || !this.#isFirst()) throw new Unread();
		this.#end();
		this.#groups++;
	}
	#ungroup(): void {
		this.#end();
		if (this.#groups > 0) this.#groups--;
		else if (this.#isNested) this.#isDone = true;
		else throw new Unread();
	}

	/** Ends the word at hand. */
	#close(): void {
		const word = this.#word;
		const isQuoted = this.#isQuoted;
		if (word === undefined) return;
		this.#word = undefined;
		this.#isQuoted = false;
		const next = this.#next;
		this.#next = undefined;
		if (next === undefined) this.#words.push(word);
		else if (next === "write") this.#files.push(word);
		else if (next === "string") this.#input.push(word);
		else if (next === "read") {
			this.#input.push(OPEN);
			this.#files.push(word);
		} else this.#documents.push({ end: word, strips: next.strips, isPlain: isQuoted, input: this.#input });
	}
	/** Ends the command at hand. */
	#end(): void {
		this.#close();
		if (this.#next !== undefined) throw new Unread();
		let from = 0;
		while (LEADS.has(this.#words[from] ?? "")) from++;
		if (this.#words[from] === "function") from += 2;
		while (LEADS.has(this.#words[from] ?? "")) from++;
		const words = this.#words.slice(from);
		// The patterns of "case" have signs of their own.
		if (words[0] === "case") throw new Unread();
		if (words.length > 0 || this.#files.length > 0 || this.#input.length > 0)
			this.#found.push({ words, input: this.#input, files: this.#files });
		this.#words = [];
		this.#input = [];
		this.#files = [];
	}
	/** The here-documents named on the line before. */
	#bodies(): void {
		for (const { end, strips, isPlain, input } of this.#documents.splice(0)) {
			let body = "";
			for (;;) {
				if (this.#at >= this.#text.length) throw new Unread();
				const stop = this.#text.indexOf("\n", this.#at);
				const line = this.#text.slice(this.#at, stop < 0 ? undefined : stop);
				this.#at = stop < 0 ? this.#text.length : stop + 1;
				if ((strips ? line.replace(/^\t+/, "") : line) === end) break;
				body += `${line}\n`;
			}
			if (!isPlain && /\$\(|`/.test(body)) throw new Unread();
			input.push(body);
		}
	}
}

/** The simple commands of text, each once; undefined where not all of it can be followed. */
export function commandsOf(text: string, depth = 0): Command[] | undefined {
	const found: Command[] = [];
	try {
		new Reader(text, { depth, found }).read();
		return found;
	} catch (error) {
		if (error instanceof Unread) return undefined;
		throw error;
	}
}
