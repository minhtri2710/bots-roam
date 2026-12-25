// Taking a project away for a coordinator: archived in Pi, its folder in the Trash when asked. Both can be taken back. A
// person allows the call and sees what it says; the server does it only while that is still true.
import {
	type Ctx,
	callerKeyOf,
	invalid,
	type PersonId,
	PI_WORKSPACE,
	type PiRoamPrincipal,
	type Self,
	type SessionId,
	Workspace,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { ServerRuntime, Things } from "@earendil-works/pi-roam/v1/server";
import { MachineConnections, type MachineHost, reachMachine } from "@earendil-works/pi-roam/v1/server/environments";
import { BotProjects, BotSessions, type CoordinatorId } from "../contract.ts";
import { rowsOf } from "../dream/places.ts";
import { SessionPrograms } from "../dream/programs.ts";
import { holds, isSeen } from "../jobs/follow.ts";
import { git, trash, whole } from "../looks/run.ts";
import { standingNow } from "../src/place.ts";
import { quoted } from "../src/words.ts";
import { folderOf } from "./server.ts";

type Call = Ctx<PiRoamPrincipal>;
const refused = (text: string) => invalid("args", `bots: ${text}`);
const OUT_MAX = 1_000_000;

const holdsPath = (outer: string, inner: string) => inner === outer || inner.startsWith(`${outer.replace(/\/$/, "")}/`);

/** An agent gives text back as it read it, which is quoted. */
const isSame = (said: string, now: string) => quoted(said) === quoted(now);

/** What only this folder has, in words: a person reads them before they allow it. */
async function unsavedIn(machine: MachineHost, folder: string, root: Call): Promise<string> {
	const lines = async (...args: string[]) =>
		(await whole(git(machine, folder, args, OUT_MAX, root), "git")).split("\n").filter((line) => line !== "").length;
	try {
		const found = [
			[await lines("status", "--porcelain", "--ignore-submodules=all"), "changed or new files not committed"],
			[
				await lines("log", "--ignore-missing", "--format=%h", "HEAD", "--branches", "--not", "--remotes", "--"),
				"commits not pushed",
			],
			[await lines("stash", "list", "--format=%h"), "stashes"],
			[(await lines("worktree", "list")) - 1, "other worktrees that need this folder"],
		] as const;
		const counted = found.flatMap(([n, what]) => (n > 0 ? [`${n} ${what}`] : [])).join(", ");
		return `${counted || "nothing git counts"}; files git ignores aren't counted`;
	} catch (error) {
		root.abortSignal?.throwIfAborted();
		return `not known: ${(error as Error).message}`.slice(0, 300);
	}
}

/** A coordinator's; `reader` answers the calling session, or refuses one that didn't take it on. */
export function removeMembers(
	self: Self<PiRoamPrincipal>,
	{ thing, reader }: { thing: CoordinatorId; reader: () => SessionId },
) {
	const runtime = self.registry(ServerRuntime);
	const machines = self.registry(MachineConnections);

	/** The project as it is now, with its folder where that may go to the Trash, or why it may not. */
	const look = async (project: WorkspaceId, root: Call) => {
		const asker = reader();
		const found = (await rowsOf(BotProjects.name, PI_WORKSPACE, root)).find(({ row }) => row === project);
		const seen =
			found !== undefined &&
			(await holds({ coordinator: thing, asker }, root)) &&
			(await isSeen({ coordinator: thing, project, session: null }, root));
		if (!seen) throw refused("there is no such project here: take one from list");
		if ((await standingNow(project, asker as unknown as WorkspaceId, root)).below)
			throw refused("this session is in that project: it can't take away its own place");
		const { name, parent } = found;
		const at = await folderOf(project, root);
		const none = (why: string) => ({ name, parent, folder: null, why, unsaved: "" }) as const;
		if (at === undefined) return none("it has no folder");
		const machine = await reachMachine(await root.get(Things, {}), machines.value, project, at.machine, root);
		if (!machine) return none("its machine can't be reached now");
		const real = await machine.env.canonicalPath(at.folder, root);
		if (!real.ok) return none("its folder isn't there");
		if (real.value !== at.folder) return none(`its folder is a link to ${real.value}`);
		if ([machine.home, machine.uploads, ...machine.hidden].some((kept) => holdsPath(at.folder, kept)))
			return none("its folder holds the home folder or Pi's own data");
		for (const { row, name: other } of await rowsOf(BotProjects.name, PI_WORKSPACE, root)) {
			if (row === project) continue;
			const its = await folderOf(row as WorkspaceId, root);
			if (its?.machine === at.machine && (holdsPath(at.folder, its.folder) || holdsPath(its.folder, at.folder)))
				return none(
					(await isSeen({ coordinator: thing, project: row as WorkspaceId, session: null }, root))
						? `the project ${other} uses the same folder, or one in or around it`
						: "another project uses the same folder, or one in or around it",
				);
		}
		return {
			name,
			parent,
			folder: at.folder as string,
			why: "",
			unsaved: await unsavedIn(machine, at.folder, root),
			machine,
		};
	};
	const isAtWork = async (project: WorkspaceId, root: Call): Promise<boolean> => {
		const rows = await rowsOf(BotSessions.name, project, root);
		if (rows.some(({ attention }) => attention === "working")) return true;
		const running = await (await root.get(SessionPrograms, {})).running({}, root);
		return running === null || rows.some(({ row }) => running.includes(row as unknown as SessionId));
	};

	return {
		checkRemoval: ({ project }: { project: WorkspaceId }, ctx: Call) =>
			runtime.value.host.root(async (root) => {
				const { name, folder, why, unsaved } = await look(project, root);
				return { name, folder, why, unsaved, atWork: await isAtWork(project, root) };
			}, ctx),
		removeProject: (
			{
				project,
				persons,
				...said
			}: { project: WorkspaceId; name: string; trash?: { folder: string; unsaved: string }; persons: PersonId[] },
			ctx: Call,
		) =>
			runtime.value.host.root(async (root) => {
				const now = await look(project, root);
				const things = await root.get(Things, {});
				const may = await Promise.all(
					persons.map(async (person) => {
						const of = { workspace: now.parent, thing: now.parent as never };
						const callerKey = callerKeyOf({ kind: "person", person });
						return (await things.answerOf({ ...of, callerKey }, root))?.ticks.includes("move") === true;
					}),
				);
				if (may.length === 0 || may.includes(false))
					throw refused("only a person who may archive the project has it taken away, in a run they started");
				if (!isSame(said.name, now.name)) throw refused(`the project is called ${now.name}: check it again`);
				if (await isAtWork(project, root))
					throw refused("a session or a terminal is at work in the project: have it stopped first");
				if (said.trash !== undefined) {
					if (now.folder === null) throw refused(`the folder stays: ${now.why}`);
					if (!isSame(said.trash.folder, now.folder) || !isSame(said.trash.unsaved, now.unsaved))
						throw refused("the folder, or what only it has, isn't as the person was told: check it again");
				}
				const above = withTicks(await root.get(Workspace, { workspace: now.parent }), "move");
				if (above === undefined) throw refused("the project can't be archived");
				if (said.trash !== undefined && now.folder !== null) {
					try {
						await trash(now.machine, now.folder, root);
					} catch (error) {
						root.abortSignal?.throwIfAborted();
						throw refused(`nothing was archived: ${(error as Error).message}`);
					}
				}
				await above.archiveWorkspace({ workspace: project, archived: true }, root);
				return { archived: true as const, trashed: said.trash !== undefined };
			}, ctx),
	};
}
