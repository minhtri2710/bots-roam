// Which calls of Web search send nothing out that looks like a secret, and ask for no address in here, pure.
import { isIP } from "node:net";
import { agentTool } from "@earendil-works/pi-roam/v1";
import { isPublicAddress } from "../notices/push/address.ts";
import { secretIn } from "../src/secrets.ts";

const TOOLS = "beowulf.search.tools";
/** Whose tools come under the other's name since Web search 0.3.0. */
const LOOKUP = "beowulf.search.lookup";
const READ = agentTool(TOOLS, "read");
/**
 * By the tool's whole name, with the arguments each is known with. Not "search": where a person turned a paid service on it
 * costs money, and only Web search knows, at the call, whether one is. Nor what reads pages for credits, which comes from the
 * same extension as these since Web search 0.3.0.
 */
const lookups = (from: string) =>
	[
		[agentTool(from, "code"), ["query", "limit"]],
		[agentTool(from, "docs"), ["library", "topic"]],
		[agentTool(from, "repo"), ["repo", "question"]],
	] as const;
const SENDS: ReadonlyMap<string, ReadonlyMap<string, readonly string[]>> = new Map([
	[TOOLS, new Map<string, readonly string[]>([[READ, ["url", "offset"]], ...lookups(TOOLS)])],
	[LOOKUP, new Map<string, readonly string[]>(lookups(LOOKUP))],
]);
/** More letters than that in one call are no question and no address any more. */
const MOST = 2_000;
const DECODED = 3;

/** What can be read of it is; a "%" that is only one stays. */
const decoded = (text: string) =>
	text.replaceAll("+", " ").replace(/(?:%[\da-f]{2})+/gi, (run) => {
		try {
			return decodeURIComponent(run);
		} catch {
			return run.replace(/%([\da-f]{2})/gi, (_sign, code) => String.fromCharCode(Number.parseInt(code, 16)));
		}
	});
/** `text` and what stands in it behind the signs of an address; undefined where that has no end. */
function readings(text: string): string[] | undefined {
	const all = [text];
	for (let times = 0; times < DECODED; times++) {
		const next = decoded(all.at(-1)!);
		if (next === all.at(-1)) return all;
		all.push(next);
	}
	return undefined;
}

/** A part of an address where asking alone may set something off: a hook, a build, a message. */
const ACTS =
	/^(?:(?:web|deploy|build)?[-_]?hooks?|(?:re)?deploy|restart|stop|trigger|publish|send\w*|unsubscribe|confirm|cancel|approve|delete|remove|build(?:WithParameters)?)$/i;
const partsOf = (url: URL) =>
	[...url.hostname.split("."), ...decoded(url.pathname).split("/"), ...url.searchParams.values()].map((part) =>
		part.trim().replace(/\.\w{1,5}$/, ""),
	);
/** How keys of a known form begin, also right after other letters. */
const BEGINS = /gh[pousr]_|github_pat_|glpat-|sk-(?:proj|ant)-|xox[a-z]-|A[KS]IA|AIza|npm_|hf_|eyJ/g;
/** Whether something in it looks like a secret, also where blanks break it up or letters stand right before it. */
const isSecret = (text: string) =>
	[text, text.replace(/[\s\p{Cc}]/gu, "")].some(
		(one) => secretIn(one) !== undefined || secretIn(one.replace(BEGINS, " $&")) !== undefined,
	);
/** By the name alone: where it leads, Web search looks up itself, and refuses an address that isn't public. */
function isPublic(url: URL | null): boolean {
	if (url === null || !/^https?:$/.test(url.protocol) || url.username !== "" || url.password !== "") return false;
	if (partsOf(url).some((part) => ACTS.test(part))) return false;
	const host = url.hostname.replace(/^\[|\]$/g, "").replace(/\.$/, "");
	if (isIP(host) !== 0) return isPublicAddress(host);
	return (
		host.includes(".") &&
		!/\.(?:localhost|local|localdomain|internal|intranet|lan|home|corp|private|arpa|test)$/i.test(host)
	);
}

/** Whether it is a search of Web search that gives no secret away. What it costs isn't known from here. */
export function isHarmlessSearch(
	{ name, arguments: args }: { name: string; arguments: object },
	from: string,
): boolean {
	if (from !== TOOLS || name !== agentTool(TOOLS, "search")) return false;
	const query = Object.values(args)
		.flat()
		.filter((value) => typeof value === "string")
		.join(" ");
	// As words sent to another search are looked at.
	return isHarmlessSend({ name: agentTool(TOOLS, "code"), arguments: { query } }, from);
}

export function isHarmlessSend({ name, arguments: args }: { name: string; arguments: object }, from: string): boolean {
	const known = SENDS.get(from)?.get(name);
	if (known === undefined || !Object.keys(args).every((key) => known.includes(key))) return false;
	const texts = Object.values(args).filter((value) => typeof value === "string");
	const all = texts.join("\n");
	if (all.length > MOST) return false;
	// What is sent: an address loses its line breaks and tabs.
	const url = name === READ ? URL.parse(String((args as { url?: unknown }).url)) : null;
	const sent = [...(url?.searchParams.values() ?? [])].join("");
	const read = [...texts, all, texts.join(" "), texts.join(""), url?.href ?? "", sent].map(readings);
	if (read.some((some) => some === undefined || some.some(isSecret))) return false;
	return name !== READ || isPublic(url);
}
