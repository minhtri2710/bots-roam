// Which calls are ordinary work, which a coordinator with a free hand does by itself in every run, pure. All else is asked about.
import { agentTool } from "@earendil-works/pi-roam/v1";
import { isHarmlessSearch } from "../web.ts";
import { alwaysAsks } from "./rules.ts";

type Call = { readonly name: string; readonly arguments: object };
/** The tools that run a command in bash, by the extension that brings them, with the arguments each is known with. */
const COMMANDS: ReadonlyMap<string, readonly [tool: string, args: readonly string[]]> = new Map([
	["pi.tools.coding", ["bash", ["command", "timeout"]]],
	["beowulf.lane.tools", [agentTool("beowulf.lane.tools", "run"), ["command", "timeout", "fresh"]]],
]);
/** Of what else passes only in a run that people alone started. Not projects, nor renaming and archiving places. */
const WORK: ReadonlySet<string> = new Set([
	...["beowulf.schedule.tools", "pi.markdown-documents.document", "pi.canvas.board", "pi.vcs.tools"],
	...["pi.agent-to-agent.messages", "pi.sessions.session"],
]);

/** What a call is: `search`, it costs nothing only where no paid service is on. `isForPeople`: it passes where people started the run. */
export function ordinary(call: Call, from: string, isForPeople: boolean): "work" | "search" | undefined {
	if (isHarmlessSearch(call, from)) return "search";
	const [tool, known] = COMMANDS.get(from) ?? [];
	if (tool === undefined || tool !== call.name) return isForPeople && WORK.has(from) ? "work" : undefined;
	const { command } = call.arguments as { command?: unknown };
	const isKnown = typeof command === "string" && Object.keys(call.arguments).every((key) => known!.includes(key));
	return isKnown && !alwaysAsks(command) ? "work" : undefined;
}
