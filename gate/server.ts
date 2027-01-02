// Whose calls are held, and look_at, on the server.
import {
	allow,
	type Ctx,
	constant,
	deny,
	type FacetHost,
	forbidden,
	type Host,
	invalid,
	type PersonId,
	PI_WORKSPACE,
	type PiRoamPrincipal,
	Request,
	type RequestId,
	type Self,
	type SessionId,
	SessionRequests,
	type Static,
	until,
	type WorkspaceId,
	withAbortSignal,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import {
	callerKey,
	RequestOutcomeOf,
	ServerRuntime,
	SessionAccess,
	Things,
	WorkspaceKindOf,
} from "@earendil-works/pi-roam/v1/server";
import { MachineConnections, reachMachine } from "@earendil-works/pi-roam/v1/server/environments";
import { nearestDefaults } from "@earendil-works/pi-roam/v1/server/sessions";
import { BotProjects, type CoordinatorId } from "../contract.ts";
import { rowsOf, SettingsAnywhere, settingsAt } from "../dream/places.ts";
import { endMessage, hindrance, holds, isSeen, pausedAt } from "../jobs/follow.ts";
import { JobStore } from "../jobs/store.ts";
import { wordsOf } from "../jobs/words.ts";
import { PersonRequest } from "../looks/contract.ts";
import { checkIndex, gh, git, githubRepo, whole } from "../looks/run.ts";
import { BotsStore } from "../src/store.ts";
import { Approver, Bringer, CallRequest, Gate, type LOOK_AT, LOOKED_MAX, type LookedAt } from "./contract.ts";
import { guardsIsOn, searchIsFree } from "./free/others.ts";
import { commandOf, wholeOf } from "./look.ts";
import { repoIn, reposOf } from "./repo.ts";

type Call = Ctx<PiRoamPrincipal>;
/** The request type of a decision card, as the plugin Inbox names it. */
const CARD = "beowulf.inbox.decision";
const refused = (text: string) => invalid("args", `bots: ${text}`);

const NO_HAND = { on: false, search: false };
/** So long another plugin has to answer: one that is off may never do. */
const ANSWER_MS = 3_000;
/** Read anew for each call, so that a switch turned off counts from the next one on. */
async function handOf(
	{ session, coordinator }: { session: SessionId; coordinator: string },
	host: Pick<Host<PiRoamPrincipal>, "root">,
	ctx: Call,
): Promise<typeof NO_HAND> {
	const workspace = session as unknown as WorkspaceId;
	const limit = AbortSignal.any([AbortSignal.timeout(ANSWER_MS), ...(ctx.abortSignal ? [ctx.abortSignal] : [])]);
	const own = withAbortSignal(limit, ctx);
	/** In doubt, no. */
	const surely = (asked: Promise<boolean>) =>
		asked.catch(() => {
			ctx.abortSignal?.throwIfAborted();
			return false;
		});
	const isGiven = host.root(
		async (root) => (await settingsAt(workspace, root)).freeHand && !(await pausedAt(coordinator, true, root)),
		own,
	);
	if (!(await surely(isGiven))) return NO_HAND;
	const isGuarded = host.root((root) => guardsIsOn(session, root), own, { principal: { kind: "worker", session } });
	if (!(await surely(isGuarded))) return NO_HAND;
	return { on: true, search: await surely(host.root((root) => searchIsFree(workspace, root), own)) };
}

export function serveGate(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(
		Gate,
		(_params, principal, _admitted, self) => {
			const store = self.get(BotsStore, {});
			const runtime = self.registry(ServerRuntime);
			return {
				holds: async (_args, ctx) => {
					if (principal.kind !== "worker") throw forbidden("bots: a session's worker asks this");
					const { items } = await store.sessions.of.page({ session: principal.session }, 1, ctx);
					return items.length > 0;
				},
				freeHand: async (_args, ctx) => {
					if (principal.kind !== "worker") throw forbidden("bots: a session's worker asks this");
					const { session } = principal;
					const mine = (await store.sessions.of.page({ session }, 1, ctx)).items[0];
					if (mine === undefined) return NO_HAND;
					return handOf({ session, coordinator: mine.coordinator }, runtime.value.host, ctx);
				},
				isSettings: async ({ thing }, ctx) => {
					if (principal.kind !== "worker") throw forbidden("bots: a session's worker asks this");
					const all = await runtime.value.host.root(
						(root) => rowsOf(SettingsAnywhere.name, PI_WORKSPACE, root),
						ctx,
					);
					return all.some(({ row }) => row === thing);
				},
				messages: async ({ session: to, call }, ctx) => {
					if (principal.kind !== "worker") throw forbidden("bots: a session's worker asks this");
					const { session } = principal;
					return runtime.value.host.root(async (root) => {
						const jobs = await root.get(JobStore, {});
						const job = (await jobs.jobs.ofSession.page({ session: to }, 1, root)).items[0];
						if (job?.asker !== session || !(await isSeen(job, root))) return "no";
						// Not while either is paused. Jobs turned off keep none from ending.
						const why = await hindrance(job, root);
						return why === null || why === "off" ? jobs.message({ id: job.id, call }, root) : "no";
					}, ctx);
				},
				messaged: async ({ session: to, call }, ctx) => {
					if (principal.kind !== "worker") throw forbidden("bots: a session's worker asks this");
					const { session } = principal;
					await runtime.value.host.root(async (root) => {
						const jobs = await root.get(JobStore, {});
						const job = (await jobs.jobs.ofSession.page({ session: to }, 1, root)).items[0];
						if (job?.asker !== session || (await jobs.takesMessages({ id: job.id }, root))) return;
						// As Agent to agent names what this call sent: nothing is there under it when it sent nothing.
						const message = { from: session, requestId: `a2a:${session}:${call}` };
						await endMessage(to, message, root);
					}, ctx);
					return null;
				},
				jobTitle: async ({ job }, ctx) => {
					if (principal.kind !== "worker") throw forbidden("bots: a session's worker asks this");
					const { session } = principal;
					return runtime.value.host.root(async (root) => {
						const mine = (await store.sessions.of.page({ session }, 1, root)).items[0];
						const row = (await (await root.get(JobStore, {})).jobs.one.page({ id: job }, 1, root)).items[0];
						if (mine === undefined || row?.coordinator !== mine.coordinator) return null;
						return (await wordsOf(row, root, session)).title;
					}, ctx);
				},
			};
		},
		{
			admit: (_params, principal) =>
				constant(principal.kind === "worker" ? allow({}) : deny("bots: a session's worker asks this")),
		},
	);
}

export function serveApprover(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(
		Approver,
		(_params, principal, _admitted, self) => {
			const runtime = self.registry(ServerRuntime);
			/** A request of the calling session, of another it is refused: its type, and how it ended. */
			const read = async (asked: { request: string }, ctx: Call) => {
				const request = asked.request as RequestId;
				if (principal.kind !== "worker") throw forbidden("bots: a session's worker asks this");
				const { session } = principal;
				const { type } = await (await ctx.get(SessionRequests, { session })).read({ request }, ctx);
				const { value } = await runtime.value.host.root(
					async (root) => (await root.get(RequestOutcomeOf, { request })).outcome,
					ctx,
				);
				return { session, type, outcome: value };
			};
			/** Whether that person may type a message in the session. */
			const mayWrite = async (session: SessionId, person: PersonId, ctx: Call): Promise<boolean> => {
				// Whose typed message Pi takes there.
				const key = callerKey({ kind: "person", person, name: "" });
				const answer = await runtime.value.host.root(
					async (root) =>
						until((await root.get(SessionAccess, { session, callerKey: key })).answer, () => true, root),
					ctx,
				);
				return answer?.ticks.includes("send") === true;
			};
			return {
				allows: async ({ request, conversation, toolCall, ...call }, ctx) => {
					const { type, outcome } = await read({ request }, ctx);
					const person = outcome.kind === "resolved" ? outcome.answers[0]?.person : undefined;
					if (type !== CallRequest.name || person === undefined) return false;
					// Only people read what a request asks for: as the one who said yes to it.
					const look = () =>
						runtime.value.host.root(
							async (own) =>
								withTicks(await own.get(Request, { request: request as RequestId }), "view")?.read({}, own),
							ctx,
							{ principal: { kind: "person", person, name: "" } },
						);
					let seen = await look();
					// Pi leaves the conversation out where it can't tell within a second that they may read it.
					for (let tries = 0; tries < 2 && seen !== undefined && seen.conversation === undefined; tries++)
						seen = await look();
					const { tool, arguments: shown } = (seen?.input ?? {}) as Partial<typeof call>;
					// One yes is for one call, not for the next one like it.
					const by = seen?.conversation;
					const isIt = by?.key === conversation && by.toolCall === toolCall;
					return isIt && tool === call.tool && shown === call.arguments;
				},
				asked: async ({ request }, ctx) => {
					// Pi's own record: the matter may have been asked anew since.
					const { session, type, outcome } = await read({ request }, ctx);
					const [answer, ...others] = outcome.kind === "resolved" ? outcome.answers : [];
					if (type !== PersonRequest.name || answer === undefined || others.length > 0) return null;
					return (await mayWrite(session, answer.person, ctx)) ? answer.person : null;
				},
				goesOn: async ({ request, session: to }, ctx) => {
					const { session, type, outcome } = await read({ request }, ctx);
					if (type !== CallRequest.name || outcome.kind !== "resolved") return false;
					return runtime.value.host.root(async (root) => {
						const jobs = await root.get(JobStore, {});
						const job = (await jobs.jobs.ofSession.page({ session: to }, 1, root)).items[0];
						if (job?.asker !== session || !(await jobs.takesMessages({ id: job.id }, root))) return false;
						await jobs.messagesAllowed({ id: job.id }, root);
						return true;
					}, ctx);
				},
				of: async (asked, ctx) => {
					const { outcome } = await read(asked, ctx);
					return outcome.kind === "resolved" ? (outcome.answers[0]?.person ?? null) : null;
				},
				ended: async (asked, ctx) => {
					const { session, type, outcome } = await read(asked, ctx);
					const isDismissed = outcome.kind === "declined";
					const people = outcome.kind === "resolved" ? outcome.answers.map(({ person }) => person) : [];
					const [person, ...others] = isDismissed ? [outcome.by] : people;
					if (type !== CARD || person === undefined || others.length > 0) return null;
					if (!(await mayWrite(session, person, ctx))) return null;
					return { person, how: isDismissed ? "dismissed" : "answered" };
				},
			};
		},
		{
			admit: (_params, principal) =>
				constant(principal.kind === "worker" ? allow({}) : deny("bots: a session's worker asks this")),
		},
	);
}

export function serveBringer(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(
		Bringer,
		(_params, _principal, _admitted, self) => {
			const runtime = self.registry(ServerRuntime);
			return {
				is: async ({ plugin, folders }) => {
					const run = runtime.value.plugins.rows().applied().kinds.worker ?? [];
					return folders.every((folder) => run.some((one) => one.plugin === folder && one.name === plugin));
				},
			};
		},
		{
			admit: (_params, principal) =>
				constant(principal.kind === "worker" ? allow({}) : deny("bots: a session's worker asks this")),
		},
	);
}

/** Where a project's sessions start: its folder and the machine that has it. */
export async function folderOf(project: WorkspaceId, root: Call) {
	const { location } = await nearestDefaults(project, root);
	return location?.kind === "folder" ? location.location : undefined;
}

/** The folders on `machine` of the projects that the coordinator may not see. */
async function hiddenOn(machine: string, of: { coordinator: CoordinatorId; session: null }, root: Call) {
	const folders: string[] = [];
	for (const { row } of await rowsOf(BotProjects.name, PI_WORKSPACE, root)) {
		const project = row as WorkspaceId;
		if (await isSeen({ ...of, project }, root)) continue;
		const at = await folderOf(project, root);
		if (at?.machine === machine) folders.push(at.folder);
	}
	return folders;
}

/** A coordinator's; `reader` answers the calling session, or refuses one that didn't take it on. */
export function gateMembers(
	self: Self<PiRoamPrincipal>,
	{ thing, reader }: { thing: CoordinatorId; reader: () => SessionId },
) {
	const runtime = self.registry(ServerRuntime);
	const machines = self.registry(MachineConnections);
	return {
		lookAt: (
			{
				project,
				what,
				ref,
				repo,
				from = 0,
			}: { project: WorkspaceId; what: (typeof LOOK_AT)[number]; ref?: string; repo?: string; from?: number },
			ctx: Call,
		): Promise<Static<typeof LookedAt>> =>
			runtime.value.host.root(async (root) => {
				const asker = reader();
				const command = commandOf(what, ref);
				if ("why" in command) throw refused(command.why);
				const seen =
					(await holds({ coordinator: thing, asker }, root)) &&
					(await isSeen({ coordinator: thing, project, session: null }, root)) &&
					(await root.get(WorkspaceKindOf, { workspace: project })).kind.value === Project.name;
				if (!seen) throw refused("there is no such project here: take one from list");
				const at = await folderOf(project, root);
				const machine =
					at && (await reachMachine(await root.get(Things, {}), machines.value, project, at.machine, root));
				if (!at || !machine) throw refused("the project's machine can't be reached now");
				const inside = async () => ({
					...{ machine, folder: at.folder },
					hidden: await hiddenOn(at.machine, { coordinator: thing, session: null }, root),
				});
				const named = async (why: string) => {
					const { repos, more } = await reposOf(await inside(), root);
					const all = repos.length > 0 ? repos.join(", ") : "there is none right in its folder";
					const text = `${why.trim()}\nName one of its repositories as repo: ${all}${more ? ", and there may be more" : ""}`;
					return { ok: "no" as const, text };
				};
				try {
					const folder = repo === undefined ? at.folder : await repoIn(await inside(), repo, root);
					if (folder === undefined)
						return await named(`the project's folder has no repository of its own at ${repo}`);
					// It fails where there is no repository, too: git's diff would compare plain files there.
					if (what === "status" || what === "diff") await checkIndex(machine, folder, root);
					const [program, ...args] = command;
					const github = async () => {
						const remotes = git(machine, folder, ["remote", "-v"], LOOKED_MAX, root);
						const address = githubRepo(await whole(remotes, "git"));
						if (address === null) throw new Error("the project has no repository on github.com");
						return gh(machine, [...args, `--repo=github.com/${address}`], LOOKED_MAX, root, from);
					};
					const { exitCode, stdout, stderr, cut } = await (program === "git"
						? git(machine, folder, args, LOOKED_MAX, root, from)
						: github());
					// gh answers the checks that wait or failed with an exit code of their own.
					const ok = exitCode === 0 || (what === "checks" && stdout.trim() !== "");
					if (!ok) throw new Error(stderr || stdout);
					if (!cut) return { ok: "yes", text: stdout };
					const length = wholeOf(stdout);
					return { ok: "yes", text: stdout.slice(0, length), next: from + length };
				} catch (error) {
					root.abortSignal?.throwIfAborted();
					const { message } = error as Error;
					return /^(git: )?fatal: (not a git repository|this operation must be run in a work tree)/m.test(message)
						? named(message)
						: { ok: "no", text: message };
				}
			}, ctx),
	};
}
