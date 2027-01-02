// Which calls of Web search send nothing out that looks like a secret, and ask for no address in here, pure.
import { isIP } from "node:net";
import { agentTool } from "@earendil-works/pi-roam/v1";
import { isPublicAddress } from "../notices/push/address.ts";
import { secretIn } from "../src/secrets.ts";

const TOOLS = "beowulf.search.tools";
/** Whose tools come under the other's name since Web search 0.3.0. */
const LOOKUP = "beowulf.search.lookup";
const READ = agentTool(TOOLS, "read");
/** The arguments each is known with. Not search's `deep`, which is billed; any other is for a person too. */
const lookups = (from: string) =>
	[
		[agentTool(from, "code"), ["query", "limit"]],
		[agentTool(from, "docs"), ["library", "topic"]],
		[agentTool(from, "repo"), ["repo", "question"]],
	] as const;
const SENDS: ReadonlyMap<string, ReadonlyMap<string, readonly string[]>> = new Map([
	[
		TOOLS,
		new Map<string, readonly string[]>([
			[agentTool(TOOLS, "search"), ["query", "limit", "sites", "notSites", "after", "before"]],
			[READ, ["url", "offset"]],
			...lookups(TOOLS),
		]),
	],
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

/** A part of a path where asking alone may set something off: a hook, a build, a message. */
const ACTS =
	/^(?:(?:web|deploy|build)?[-_]?hooks?|deploy|trigger|publish|send\w*|unsubscribe|confirm|approve|delete|build(?:WithParameters)?)$/i;
/** By the name alone: where it leads, Web search looks up itself, and refuses an address that isn't public. */
function isPublic(url: URL | null): boolean {
	if (url === null || !/^https?:$/.test(url.protocol) || url.username !== "" || url.password !== "") return false;
	if (
		decoded(url.pathname)
			.split("/")
			.some((part) => ACTS.test(part))
	)
		return false;
	const host = url.hostname.replace(/^\[|\]$/g, "").replace(/\.$/, "");
	if (isIP(host) !== 0) return isPublicAddress(host);
	return (
		host.includes(".") &&
		!/\.(?:localhost|local|localdomain|internal|intranet|lan|home|corp|private|arpa|test)$/i.test(host)
	);
}

export function isHarmlessSend({ name, arguments: args }: { name: string; arguments: object }, from: string): boolean {
	const known = SENDS.get(from)?.get(name);
	if (known === undefined || !Object.keys(args).every((key) => known.includes(key))) return false;
	const texts = Object.values(args)
		.flat()
		.filter((value) => typeof value === "string");
	// A list's entries could be one text in pieces.
	const parts = [texts, ...Object.values(args).filter(Array.isArray)].map((some) => some.join(""));
	const all = texts.join("\n");
	if (all.length > MOST) return false;
	// What is sent: an address loses its line breaks and tabs.
	const url = name === READ ? URL.parse(String((args as { url?: unknown }).url)) : null;
	const read = [...texts, all, texts.join(" "), ...parts, url?.href ?? ""].map(readings);
	if (read.some((some) => some === undefined || some.some((text) => secretIn(text) !== undefined))) return false;
	return name !== READ || isPublic(url);
}
