// Taking a project away for a coordinator: archived in Pi, then its folder in the Trash when asked. Both can be taken
// back. A person allows the call and sees what it says; the server does it only while that is still true.
import { createHash } from "node:crypto";
import {
	type Ctx,
	callerKeyOf,
	idOf,
	invalid,
	type PersonId,
	PI_WORKSPACE,
	type PiRoamPrincipal,
	type Self,
	type SessionId,
	ThingsList,
	Workspace,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { ServerRuntime, Things } from "@earendil-works/pi-roam/v1/server";
import { MachineConnections, type MachineHost, reachMachine } from "@earendil-works/pi-roam/v1/server/environments";
import { AgentKind, type SessionSummary } from "@earendil-works/pi-roam/v1/sessions";
import { BotProjects, type CoordinatorId } from "../contract.ts";
import { AllSessions, rowsOf } from "../dream/places.ts";
import { SessionPrograms } from "../dream/programs.ts";
import { holds, isSeen } from "../jobs/follow.ts";
import { git, trash, whole } from "../looks/run.ts";
import { standingNow } from "../src/place.ts";
import { quoted } from "../src/words.ts";
import { folderOf } from "./server.ts";

type Call = Ctx<PiRoamPrincipal>;
type Folder = { machine: string; folder: string };
const refused = (text: string) => invalid("args", `bots: ${text}`);
const OUT_MAX = 20_000_000;
const NOT_COUNTED = "files git ignores, and folders of archived projects";
/** Says nothing of a place the coordinator can't see. */
const NOT_FROM_HERE = "it can't be done from here: a person does it in Pi";

const holdsPath = (outer: string, inner: string) => inner === outer || inner.startsWith(`${outer.replace(/\/$/, "")}/`);

/** An agent gives text back as it read it, which is quoted. */
const isSame = (said: string, now: string) => quoted(said) === quoted(now);

const some = (count: number, what: string) => (count > 0 ? [`${count} ${what}`] : []);

/**
 * What only this folder has, in words: a person reads them before they allow it. Ends with a mark of the state it was
 * read in, so that a change since is noticed where the counts stay the same.
 */
async function unsavedIn(machine: MachineHost, folder: string, root: Call): Promise<string> {
	const state = createHash("sha256");
	const read = async (cwd: string, ...args: string[]) => {
		const text = await whole(git(machine, cwd, args, OUT_MAX, root), "git");
		state.update(`${args[0]}\0${text}\0`);
		return text;
	};
	const parts = async (end: string, cwd: string, ...args: string[]) =>
		(await read(cwd, ...args)).split(end).filter((one) => one !== "");
	const isThere = async (path: string) => {
		const there = await machine.env.exists(path, root);
		return !there.ok || there.value;
	};
	const filesOf = async (cwd: string) => {
		const top = (await read(cwd, "rev-parse", "--show-toplevel")).replace(/\n$/, "");
		const status = [
			"status",
			"--porcelain",
			"-z",
			"--no-renames",
			"--untracked-files=all",
			"--ignore-submodules=all",
		];
		const changed = (await parts("\0", cwd, ...status, "--", ".")).map((one) => `${top}/${one.slice(3)}`);
		const tracked = await parts("\0", cwd, "ls-files", "-s", "-v", "-z");
		for (let at = 0; at < changed.length; at += 50) {
			const some = changed.slice(at, at + 50);
			for (const info of await Promise.all(some.map((path) => machine.env.fileInfo(path, root))))
				state.update(info.ok ? `${info.value.size} ${info.value.mtimeMs}\0` : "-\0");
		}
		// Git names a repository of its own in the tree with a "/" at the end, and a submodule by its mode.
		const isRepository = (path: string) => path.endsWith("/");
		return {
			changed: changed.filter((path) => !isRepository(path)).length,
			unchecked: tracked.filter((one) => /^[a-zS] /.test(one)).length,
			repositories: [
				...changed.filter(isRepository).map((path) => path.slice(0, -1)),
				...tracked.filter((one) => /^\S 160000 /.test(one)),
			],
		};
	};
	try {
		const { changed, unchecked, repositories } = await filesOf(folder);
		const common = (await read(folder, "rev-parse", "--path-format=absolute", "--git-common-dir")).replace(/\n$/, "");
		const trees: string[] = [];
		for (const one of await parts("\0", folder, "worktree", "list", "--porcelain", "-z")) {
			const path = one.startsWith("worktree ") ? one.slice(9) : folder;
			if (path !== folder && (await isThere(path))) trees.push(path);
		}
		const inside = trees.filter((tree) => holdsPath(folder, tree));
		const found = [
			...some(changed, "changed or new files not committed"),
			...some(unchecked, "files git is told not to check"),
		];
		let lost = 0;
		for (const tree of inside) {
			const its = await filesOf(tree);
			lost += its.changed + its.unchecked;
			repositories.push(...its.repositories);
		}
		if (inside.length > 0) found.push(`${inside.length} worktrees in it, with ${lost} files not committed`);
		if (holdsPath(folder, common)) {
			// A remote that is itself in the folder saves nothing.
			const away = (await parts("\n", folder, "remote", "-v")).flatMap((line) => {
				const [, name, url = ""] = /^(\S+)\t(.*) \(fetch\)/.exec(line) ?? [];
				const path = url.replace(/^file:\/\//, "");
				const isAway = path.startsWith("/") ? !holdsPath(folder, path) : path.includes(":");
				return name !== undefined && isAway ? [`--remotes=${name}`] : [];
			});
			const all = ["--exclude=refs/stash", "--exclude=refs/remotes/*", "--all", "--not", ...away, "--"];
			const commits = await parts("\n", folder, "log", "--ignore-missing", "--format=%H", ...all);
			const stashes = await parts("\n", folder, "stash", "list", "--format=%H");
			found.push(
				...some(commits.length, "commits not pushed"),
				...some(stashes.length, "stashes"),
				...some(trees.length - inside.length, "worktrees elsewhere that need this folder"),
			);
		} else {
			const refs = ["HEAD", "--not", "--branches", "--tags", "--remotes", "--"];
			const loose = await parts("\n", folder, "log", "--ignore-missing", "--format=%H", ...refs);
			found.push(...some(loose.length, "commits on no branch"), `its other commits are kept in ${common}`);
		}
		const own = repositories.filter((path) => !inside.includes(path)).length;
		found.push(...some(own, "repositories in it, not looked into"));
		const mark = state.digest("hex").slice(0, 12);
		return `${found.join(", ") || "nothing git counts"}. Not counted: ${NOT_COUNTED}. State ${mark}`;
	} catch (error) {
		root.abortSignal?.throwIfAborted();
		const why = (error as Error).message.slice(0, 300);
		return `not known, and a change from now on isn't noticed: ${why}. Not counted either: ${NOT_COUNTED}`;
	}
}

/** Whether one of the session's agents works in `folder`. */
async function worksIn(session: WorkspaceId, { machine, folder }: Folder, root: Call): Promise<boolean> {
	const { list } = await root.get(ThingsList, { workspace: session, kind: AgentKind.name, from: "" });
	const rows = await list.watch(root);
	const thing = rows.value.rows.map((row) => idOf(AgentKind, row)).find((id) => id !== undefined);
	await rows.stop();
	if (thing === undefined) return false;
	const agent = await root.get(AgentKind.contract, { workspace: session, thing });
	const settings = await agent.settings.watch(root);
	const places = [agent.location.value, ...settings.value.rows.map(({ location }) => location)];
	await settings.stop();
	return places.some((at) => at != null && at.machine === machine && holdsPath(folder, at.folder));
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
		const canSee = (row: string) => isSeen({ coordinator: thing, project: row as WorkspaceId, session: null }, root);
		const found = (await rowsOf(BotProjects.name, PI_WORKSPACE, root)).find(({ row }) => row === project);
		if (found === undefined || !(await holds({ coordinator: thing, asker }, root)) || !(await canSee(project)))
			throw refused("there is no such project here: take one from list");
		if ((await standingNow(project, asker as unknown as WorkspaceId, root)).below)
			throw refused("this session is in that project: it can't take away its own place");
		const { name, parent } = found;
		const inside: string[] = [];
		for (const { row, name: other } of await rowsOf(BotProjects.name, project, root)) {
			if (!(await canSee(row))) throw refused(NOT_FROM_HERE);
			inside.push(other);
		}
		const none = (why: string) => ({ name, parent, inside, why, unsaved: "" });
		const at = await folderOf(project, root);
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
			if (its?.machine !== at.machine) continue;
			const now = await machine.env.canonicalPath(its.folder, root);
			const theirs = now.ok ? now.value : its.folder;
			if (!holdsPath(at.folder, theirs) && !holdsPath(theirs, at.folder)) continue;
			return none(
				(await canSee(row)) ? `the project ${other} uses the same folder, or one in or around it` : NOT_FROM_HERE,
			);
		}
		return { ...none(""), unsaved: await unsavedIn(machine, at.folder, root), at, machine };
	};
	/** Whether something runs in the project or what is in it, or, from anywhere in Pi, in the folder that is to go. */
	const isAtWork = async (project: WorkspaceId, folder: Folder | undefined, root: Call): Promise<boolean> => {
		const running = await (await root.get(SessionPrograms, {})).running({}, root);
		if (running === null) return true;
		const busyIn = async (workspace: WorkspaceId) =>
			(await rowsOf(AllSessions.name, workspace, root)).filter(({ row, attention, summary }) => {
				const its = summary as SessionSummary | null;
				const works = attention === "working" || its?.run === "busy" || (its?.busy ?? 0) > 0;
				return works || running.includes(row as unknown as SessionId);
			});
		if ((await busyIn(project)).length > 0) return true;
		if (folder === undefined) return false;
		for (const { row } of await busyIn(PI_WORKSPACE))
			if (await worksIn(row as WorkspaceId, folder, root)) return true;
		return false;
	};

	return {
		checkRemoval: ({ project }: { project: WorkspaceId }, ctx: Call) =>
			runtime.value.host.root(async (root) => {
				const now = await look(project, root);
				const at = "at" in now ? now.at : undefined;
				const { name, inside, why, unsaved } = now;
				return {
					name,
					inside,
					folder: at?.folder ?? null,
					why,
					unsaved,
					atWork: await isAtWork(project, at, root),
				};
			}, ctx),
		removeProject: (
			{
				project,
				persons,
				...said
			}: {
				project: WorkspaceId;
				name: string;
				inside: string[];
				trash?: { folder: string; unsaved: string };
				persons: PersonId[];
			},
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
				if (said.inside.length !== now.inside.length || !now.inside.every((one, i) => isSame(said.inside[i]!, one)))
					throw refused("the projects in it aren't as the person was told: check it again");
				if (said.trash !== undefined) {
					if (!("at" in now)) throw refused(`the folder stays: ${now.why}`);
					if (!isSame(said.trash.folder, now.at.folder) || !isSame(said.trash.unsaved, now.unsaved))
						throw refused("the folder, or what only it has, isn't as the person was told: check it again");
				}
				const going = said.trash !== undefined && "at" in now ? now : undefined;
				if (await isAtWork(project, going?.at, root))
					throw refused("a session or a terminal is at work in the project or its folder: have it stopped first");
				const above = withTicks(await root.get(Workspace, { workspace: now.parent }), "move");
				if (above === undefined) throw refused("the project can't be archived");
				// First, so that a failure leaves the folder where it is.
				await above.archiveWorkspace({ workspace: project, archived: true }, root);
				if (going === undefined) return { archived: true, trashed: false };
				try {
					await trash(going.machine, going.at.folder, root);
				} catch (error) {
					root.abortSignal?.throwIfAborted();
					const left = await going.machine.env.exists(going.at.folder, root);
					if (!left.ok || left.value)
						throw refused(
							`the project is archived, but its folder may still be there: ${(error as Error).message}`,
						);
				}
				return { archived: true, trashed: true };
			}, ctx),
	};
}
