// Taking a project away for a coordinator: its folder in the Trash when asked, then the project archived in Pi. Both can be taken
// back. A person allows the call and sees what it says; the server does it only while that is still true.
import { createHash } from "node:crypto";
import {
	BACKGROUND_CONTEXT,
	type Ctx,
	callerKeyOf,
	idOf,
	invalid,
	type PersonId,
	PI_WORKSPACE,
	type PiRoamPrincipal,
	reportError,
	type Self,
	type SessionId,
	ThingsList,
	Workspace,
	type WorkspaceId,
	withAbortSignal,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { ServerRuntime, Things } from "@earendil-works/pi-roam/v1/server";
import { MachineConnections, type MachineHost, reachMachine } from "@earendil-works/pi-roam/v1/server/environments";
import { AgentKind, type SessionSummary } from "@earendil-works/pi-roam/v1/sessions";
import { BotProjects, type CoordinatorId } from "../contract.ts";
import { AllSessions, rowsOf } from "../dream/places.ts";
import { SessionPrograms } from "../dream/programs.ts";
import { holds, isSeen } from "../jobs/follow.ts";
import { find, git, trash, whole, workingFolders } from "../looks/run.ts";
import { standingNow } from "../src/place.ts";
import { line, quoted } from "../src/words.ts";
import { folderOf } from "./server.ts";

type Call = Ctx<PiRoamPrincipal>;
type Folder = { machine: string; folder: string };
type Going = { at: Folder; machine: MachineHost; unsaved: string };
/** The refusal that says how a removal ended, and why. */
type Ended = (how: string, why: string) => Error;
const refused = (text: string) => invalid("args", `bots: ${text}`);
const OUT_MAX = 20_000_000;
/** For all that is read of one folder. */
const READ_MS = 60_000;
const ARCHIVED = "folders of archived projects";
const NOT_COUNTED = `files git ignores, and ${ARCHIVED}`;
/** Says nothing of a place the coordinator can't see. */
const NOT_FROM_HERE = "it can't be done from here: a person does it in Pi";

const holdsPath = (outer: string, inner: string) => inner === outer || inner.startsWith(`${outer.replace(/\/$/, "")}/`);

/** An agent gives text back as it read it, which is quoted. */
const isSame = (said: string, now: string) => quoted(said) === quoted(now);

/** What Finder writes when somebody only looks into a folder. */
const isFinders = (path: string) => /(^|[/ ])\.DS_Store$/.test(path);

const some = (count: number, what: string) => (count > 0 ? [`${count} ${what}`] : []);

/**
 * What only this folder has, in words: a person reads them before they allow it. Ends with a mark of the state it was
 * read in, so that a change since is noticed where the counts stay the same. Undefined when that can't be told.
 */
async function unsavedIn(machine: MachineHost, folder: string, root: Call): Promise<string | undefined> {
	const limit = AbortSignal.any([AbortSignal.timeout(READ_MS), ...(root.abortSignal ? [root.abortSignal] : [])]);
	const ctx = withAbortSignal(limit, root);
	const state = createHash("sha256");
	const read = (cwd: string, ...args: string[]) => whole(git(machine, cwd, args, OUT_MAX, ctx), "git");
	const parts = async (end: string, cwd: string, ...args: string[]) => {
		const text = await read(cwd, ...args);
		state.update(`${args[0]}\0${text}\0`);
		return text.split(end).filter((one) => one !== "");
	};
	const isThere = async (path: string) => {
		const there = await machine.env.exists(path, ctx);
		return !there.ok || there.value;
	};
	const mark = async (paths: string[]) => {
		for (let at = 0; at < paths.length; at += 50) {
			const infos = await Promise.all(paths.slice(at, at + 50).map((path) => machine.env.fileInfo(path, ctx)));
			for (const info of infos) state.update(info.ok ? `${info.value.size} ${info.value.mtimeMs}\0` : "-\0");
		}
	};
	const filesOf = async (cwd: string) => {
		const top = (await read(cwd, "rev-parse", "--show-toplevel")).replace(/\n$/, "");
		if (!holdsPath(top, cwd)) throw new Error("its configuration names another working tree");
		const status = [
			"status",
			"--porcelain",
			"-z",
			"--no-renames",
			"--untracked-files=all",
			"--ignore-submodules=all",
		];
		const listed = (await read(cwd, ...status, "--", ".")).split("\0").filter((one) => one !== "" && !isFinders(one));
		state.update(`${listed.join("\0")}\0\0`);
		const changed = listed.map((one) => `${top}/${one.slice(3)}`);
		const tracked = await parts("\0", cwd, "ls-files", "-s", "-v", "-z");
		// Git names a repository of its own in the tree with a "/" at the end, and a submodule by its mode.
		const isRepository = (path: string) => path.endsWith("/");
		const files = changed.filter((path) => !isRepository(path));
		const unchecked = tracked.filter((one) => /^[a-zS] /.test(one));
		await mark([...files, ...unchecked.map((one) => `${cwd}/${one.slice(one.indexOf("\t") + 1)}`)]);
		return {
			changed: files.length,
			unchecked: unchecked.length,
			repositories: [
				...changed.filter(isRepository).map((path) => path.slice(0, -1)),
				...tracked.filter((one) => /^\S 160000 /.test(one)),
			],
		};
	};
	const withoutGit = async () => {
		const listed = await whole(find(machine, folder, OUT_MAX, ctx), "find");
		const files = listed.split("\0").filter((path) => path !== "" && !isFinders(path));
		state.update(files.join("\0"));
		await mark(files);
		const all = new Set(files);
		const own = files.filter(
			(path) => path.endsWith("/.git") || (path.endsWith("/HEAD") && all.has(path.replace(/HEAD$/, "config"))),
		);
		return [
			`all of it: git doesn't keep this folder, ${files.length} files`,
			...some(own.length, "repositories in it, not looked into"),
		];
	};
	const withGit = async () => {
		const { changed, unchecked, repositories } = await filesOf(folder);
		const common = (await read(folder, "rev-parse", "--path-format=absolute", "--git-common-dir")).replace(/\n$/, "");
		const trees: string[] = [];
		// Not in the mark: the other worktrees go on elsewhere.
		for (const one of (await read(folder, "worktree", "list", "--porcelain", "-z")).split("\0")) {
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
			const away: string[] = [];
			for (const line of await parts("\n", folder, "remote", "-v")) {
				const [, name, url = ""] = /^(\S+)\t(.*) \(fetch\)/.exec(line) ?? [];
				if (name === undefined) continue;
				// A remote that is itself in the folder saves nothing.
				const path = url.replace(/^file:\/\/[^/]*/i, "");
				const real = path.startsWith("/") ? await machine.env.canonicalPath(path, ctx) : undefined;
				if (real === undefined ? path.includes(":") : real.ok && !holdsPath(folder, real.value))
					away.push(`--remotes=${name}`);
			}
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
		return [...found, ...some(own, "repositories in it, not looked into")];
	};
	try {
		const top = await git(machine, folder, ["rev-parse", "--show-toplevel"], OUT_MAX, ctx);
		const isWithout =
			top.exitCode !== 0 &&
			top.stderr.startsWith("fatal: not a git repository (or any") &&
			!(await isThere(`${folder}/.git`));
		const found = await (isWithout ? withoutGit() : withGit());
		const said = `${found.join(", ") || "nothing git counts"}. Not counted: ${isWithout ? ARCHIVED : NOT_COUNTED}`;
		return `${said}. State ${state.digest("hex").slice(0, 12)}`;
	} catch {
		root.abortSignal?.throwIfAborted();
		return undefined;
	}
}

/** Whether a program on the machine, of Pi or not, has its working folder in `folder`; also when that can't be told. */
async function runsIn(machine: MachineHost, folder: string, root: Call): Promise<boolean> {
	const folders = await workingFolders(machine, root);
	// lsof writes a control character in a way that can't be told from other text.
	if (folders === undefined || /\p{Cc}/u.test(folder)) return true;
	return folders.some((path) => holdsPath(folder.normalize(), path.normalize()));
}

/** Moves the folder to the Trash, or says what became of it. Answers whether a new one stands where it was. */
async function toTrash({ at: { folder }, machine, unsaved }: Going, ended: Ended, root: Call): Promise<boolean> {
	if ((await unsavedIn(machine, folder, root)) !== unsaved || (await runsIn(machine, folder, root)))
		throw ended("nothing was taken away", "something changed in the folder, or started there, just now");
	const failed = await trash(machine, folder, root).then(
		() => undefined,
		(error: Error) => error.message,
	);
	const left = await machine.env.exists(folder, root);
	if (left.ok && !left.value) return false;
	const isWhole = left.ok && (await unsavedIn(machine, folder, root)) === unsaved;
	if (failed === undefined && left.ok && !isWhole) return true;
	const why = failed ?? "trash: the folder is still there";
	throw ended(
		isWhole ? "nothing was taken away" : "the project stays, but part of its folder may be in the Trash",
		why,
	);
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
		const unsaved = await unsavedIn(machine, at.folder, root);
		if (unsaved === undefined) return none("what only it has can't be told: git or its files can't be read whole");
		return { ...none(""), unsaved, at, machine };
	};
	/** Whether something runs in the project or what is in it, or, from anywhere, in the folder that is to go. */
	const isAtWork = async (project: WorkspaceId, going: Going | undefined, root: Call): Promise<boolean> => {
		const running = await (await root.get(SessionPrograms, {})).running({}, root);
		if (running === null) return true;
		const busyIn = async (workspace: WorkspaceId) =>
			(await rowsOf(AllSessions.name, workspace, root)).filter(({ row, attention, summary }) => {
				const its = summary as SessionSummary | null;
				const works = attention === "working" || its?.run === "busy" || (its?.busy ?? 0) > 0;
				return works || running.includes(row as unknown as SessionId);
			});
		if ((await busyIn(project)).length > 0) return true;
		if (going === undefined) return false;
		for (const { row } of await busyIn(PI_WORKSPACE))
			if (await worksIn(row as WorkspaceId, going.at, root)) return true;
		return runsIn(going.machine, going.at.folder, root);
	};

	return {
		checkRemoval: ({ project }: { project: WorkspaceId }, ctx: Call) =>
			runtime.value.host.root(async (root) => {
				const now = await look(project, root);
				const going = "at" in now ? now : undefined;
				const { name, inside, why, unsaved } = now;
				return {
					name,
					inside,
					folder: going?.at.folder ?? null,
					why,
					unsaved,
					atWork: await isAtWork(project, going, root),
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
				if (await isAtWork(project, going, root))
					throw refused(
						"a session, a terminal or another program is at work in the project or its folder: have it stopped first",
					);
				// Away from this call: a Stop leaves nothing half done.
				await runtime.value.host.root(async (rest) => {
					const ended: Ended = (how, why) => {
						// Then nobody hears the answer. The log doesn't get why: that may name folders.
						if (root.abortSignal?.aborted)
							reportError(`bots: taking the project ${line(now.name)} away, after a Stop`, how, rest);
						return refused(`${how}: ${why}`);
					};
					const isNew = going !== undefined && (await toTrash(going, ended, rest));
					try {
						// The move may take minutes, in which a session can start.
						if (going !== undefined && (await isAtWork(project, going, rest)))
							throw new Error("it stays, because something runs in it");
						if (isNew) throw new Error("it stays, because a new folder stands where the old one was");
						const parent = withTicks(await rest.get(Workspace, { workspace: now.parent }), "move");
						if (parent === undefined) throw new Error("its place is gone");
						await parent.archiveWorkspace({ workspace: project, archived: true }, rest);
					} catch (error) {
						const gone = going === undefined ? "" : "its folder is in the Trash, but ";
						throw ended(`${gone}the project couldn't be archived`, (error as Error).message);
					}
				}, BACKGROUND_CONTEXT);
				return { archived: true, trashed: going !== undefined };
			}, ctx),
	};
}
