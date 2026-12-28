// What a held call does and to whom, read from its arguments by the tools known here; of any other call it says nothing.
// Ids alone: whoever shows them looks the names up.
import { agentTool, Workspace } from "@earendil-works/pi-roam/v1";
import { MessagesKind } from "@earendil-works/pi-roam/v1/agent-to-agent";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { CoordinatorKind } from "../contract.ts";
import { SUBAGENTS_OWN } from "./contract.ts";
import { argumentsOf } from "./shown.ts";

/** A workspace, or a thing in it; a thing alone is where it lives now. */
export type Target = { workspace: string; thing?: string } | { workspace?: undefined; thing: string };
/** What a call sets that is only named, not told. */
export type Also = "model" | "location" | "thinking" | "opensWith";
/** `shared`: whether those who see the place above see it after the call; not there where the call doesn't say. */
type Sets = { shared?: boolean; also: Also[] };
export type Said =
	| { act: "send" | "steer" | "stop" | "remove" | "archive" | "restore" | "takeAway"; target: Target }
	| { act: "rename"; target: Target; name: string }
	| ({ act: "makeSession" | "makeProject"; target: Target; name: string } & Sets)
	| ({ act: "configure"; target: Target; name?: string } & Sets)
	/** Of one subagent in the target alone. */
	| ({ act: "configureOwn"; target: Target } & Sets)
	| { act: "move"; target: Target; to: Target }
	/** `isAlone`: also where other plugins would have to follow. */
	| { act: "turnOn" | "turnOff"; plugins: string[]; isAlone: boolean };
type Args = Record<string, unknown>;

const ALSO = ["model", "location", "thinking", "opensWith"] as const;
const setsOf = (args: Args, shared: unknown): Sets => ({
	...(typeof shared === "boolean" ? { shared } : {}),
	also: ALSO.filter((key) => args[key] !== undefined),
});

/** `own`: the session that calls, which some tools take where none is named. */
type Reads = {
	needs: readonly string[];
	takes?: readonly string[];
	said: (args: never, own: string) => Said | undefined;
};
const at = (workspace: string, thing?: string): Target => (thing === undefined ? { workspace } : { workspace, thing });

type MakeProject = { workspace: string; name: string; folder: string; private?: boolean };

const PLACES = "pi.harness.places";
/** By the extension that brings the tool, then its name: another plugin may give a tool of its own the same one. */
const KNOWN: ReadonlyMap<string, ReadonlyMap<string, Reads>> = new Map([
	[
		MessagesKind.name,
		new Map<string, Reads>([
			[
				agentTool(MessagesKind.name, "send"),
				{
					needs: ["session", "message"],
					takes: ["steer"],
					said: ({ session, steer }: { session: string; steer?: boolean }) => ({
						act: steer === true ? "steer" : "send",
						target: at(session),
					}),
				},
			],
			[
				agentTool(MessagesKind.name, "stop"),
				{ needs: ["session"], said: ({ session }: { session: string }) => ({ act: "stop", target: at(session) }) },
			],
		]),
	],
	[
		PLACES,
		new Map<string, Reads>([
			[
				agentTool(Workspace.name, "rename"),
				{
					needs: ["name"],
					takes: ["workspace", "thing"],
					said: ({ name, workspace, thing }: { name: string; workspace?: string; thing?: string }, own) => ({
						act: "rename",
						target: at(workspace ?? own, thing),
						name,
					}),
				},
			],
			[
				agentTool(Workspace.name, "remove"),
				{
					needs: [],
					takes: ["workspace", "thing"],
					said: ({ workspace, thing }: { workspace?: string; thing?: string }, own) =>
						workspace === undefined && thing === undefined
							? undefined
							: { act: "remove", target: at(workspace ?? own, thing) },
				},
			],
			...(["archive", "restore"] as const).map((act): [string, Reads] => [
				agentTool(Workspace.name, act),
				{ needs: ["workspace"], said: ({ workspace }: { workspace: string }) => ({ act, target: at(workspace) }) },
			]),
			[
				agentTool(Workspace.name, "move"),
				{
					needs: ["to"],
					takes: ["workspace", "thing"],
					said: ({ to, workspace, thing }: { to: string; workspace?: string; thing?: string }) => {
						const target =
							workspace !== undefined ? at(workspace, thing) : thing !== undefined ? { thing } : undefined;
						return target && { act: "move", target, to: at(to) };
					},
				},
			],
		]),
	],
	[
		SessionWorkspace.name,
		new Map<string, Reads>([
			[
				agentTool(SessionWorkspace.name, "make"),
				{
					needs: ["workspace", "name"],
					takes: ["model", "location", "shared"],
					said: ({ workspace, name, ...sets }: { workspace: string; name: string; shared?: boolean }) => ({
						act: "makeSession",
						target: at(workspace),
						name,
						...setsOf(sets, sets.shared),
					}),
				},
			],
			[
				agentTool(SessionWorkspace.name, "configure"),
				{
					needs: [],
					takes: ["session", "name", "model", "location", "shared", "opensWith", "thinking"],
					// Its own session's only where the main agent calls: the gate gives another conversation's call another `from`, or none.
					said: ({ session, name, ...sets }: { session?: string; name?: string; shared?: boolean }, own) => {
						const { shared, also } = setsOf(sets, sets.shared);
						if (name === undefined && shared === undefined && also.length === 0) return undefined;
						return {
							act: "configure",
							target: at(session ?? own),
							...(name === undefined ? {} : { name }),
							...(shared === undefined ? {} : { shared }),
							also,
						};
					},
				},
			],
		]),
	],
	[
		SUBAGENTS_OWN,
		new Map<string, Reads>([
			[
				agentTool(SessionWorkspace.name, "configure"),
				{
					needs: [],
					takes: ["session", "model", "location", "thinking"],
					// Pi refuses a subagent any other session.
					said: ({ session, ...sets }: { session?: string }, own) => {
						const { also } = setsOf(sets, undefined);
						if (also.length === 0 || (session !== undefined && session !== own)) return undefined;
						return { act: "configureOwn", target: at(own), also };
					},
				},
			],
		]),
	],
	[
		Project.name,
		new Map<string, Reads>([
			[
				agentTool(Project.name, "make"),
				{
					needs: ["workspace", "name", "folder"],
					takes: ["machine", "model", "private"],
					said: ({ workspace, name, folder, ...sets }: MakeProject) => ({
						act: "makeProject",
						target: at(workspace),
						name,
						...setsOf({ ...sets, location: folder }, sets.private !== true),
					}),
				},
			],
		]),
	],
	[
		CoordinatorKind.name,
		new Map<string, Reads>([
			[
				agentTool(CoordinatorKind.name, "remove_project"),
				{
					needs: ["project", "name"],
					takes: ["inside"],
					said: ({ project }: { project: string }) => ({ act: "takeAway", target: at(project) }),
				},
			],
		]),
	],
	[
		"pi.control.tools",
		new Map<string, Reads>([
			[
				"pi__control__plugins__switch",
				{
					needs: [],
					takes: ["plugins", "on", "others"],
					said: ({ plugins, on, others }: { plugins?: string[]; on?: boolean; others?: string }) =>
						!Array.isArray(plugins) || plugins.length === 0 || typeof on !== "boolean"
							? undefined
							: { act: on ? "turnOn" : "turnOff", plugins: [...new Set(plugins)], isAlone: others === "leave" },
				},
			],
		]),
	],
]);

/** `from`: the extension whose tool it is, as the gate saw it; without it nobody knows what the call does. */
export function saidOf(call: { tool: string; arguments: string; from?: string }, own: string): Said | undefined {
	const reads = call.from === undefined ? undefined : KNOWN.get(call.from)?.get(call.tool);
	const args = reads && argumentsOf(call.arguments);
	if (args === undefined) return undefined;
	const { needs, takes = [], said } = reads!;
	const isKnown = Object.keys(args).every((key) => needs.includes(key) || takes.includes(key));
	// The tool's own schema was checked before the call was held: only what it may have got since is left to look at.
	return isKnown && needs.every((key) => typeof args[key] === "string") ? said(args as Args as never, own) : undefined;
}
