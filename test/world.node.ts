// What the page tests need on their case's server, written there as server code: projects with their bots, sessions,
// coordinators, jobs and requests, through the plugin's own stores. The loops leave these alone: no session here ran.
import { execFileSync } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	type EpochMs,
	epochNow,
	type FolderPath,
	idOf,
	type PersonId,
	type PiRoamPrincipal,
	Question,
	type RequestId,
	type SessionId,
	SessionRequestWrites,
	type Static,
	sessionOf,
	ThingsList,
	until,
	uuidv7,
	Workspace,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { makeThing, makeWorkspace, OneThing, raiseAsServer, Things } from "@earendil-works/pi-roam/v1/server";
import { AgentKind, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { agentAsks, caseServer } from "@earendil-works/pi-roam/v1/testing";
import {
	type BotId,
	BotKind,
	type CoordinatorId,
	CoordinatorKind,
	type DreamRun,
	LeaveRequest,
	type MemoryEdit,
	type ProfileEdit,
	type Proposal,
	type RoleSet,
	type SettingsEdit,
	SettingsKind,
	type StandingKind,
} from "../contract.ts";
import { DreamNotesStore } from "../dream/notes.ts";
import { DreamStore } from "../dream/store.ts";
import { CallRequest } from "../gate/contract.ts";
import { raiseAt } from "../jobs/asked.ts";
import { AskedStore, leaveKey } from "../jobs/asked-store.ts";
import { closeAsked, followJob, followProposal, leaveOf } from "../jobs/follow.ts";
import { type Quiet, QuietStore } from "../jobs/quiet-store.ts";
import { JobStore, type Step } from "../jobs/store.ts";
import { botsPlugin } from "../plugin.ts";
import { BotsStore } from "../src/store.ts";

type Call = Ctx<PiRoamPrincipal>;
const BY = { kind: "plugin", plugin: botsPlugin.name } as const;
const asServer = <A>(act: (ctx: Call) => Promise<A>): Promise<A> => caseServer().host.root(act, context);

/** Runs `act` with this process's clock `agoMs` back: what it stores is that old. */
async function earlier<A>(agoMs: number, act: () => Promise<A>): Promise<A> {
	const { now } = Date;
	if (agoMs > 0) Date.now = () => now() - agoMs;
	try {
		return await act();
	} finally {
		Date.now = now;
	}
}

export type Shop = { project: WorkspaceId; projectName: string; bot: BotId };

/** Makes a project Private and lets `person` see its bot alone. */
export async function shareBotAlone({ project, bot }: Shop, person: PersonId) {
	await asServer(async (ctx) => {
		const share = withTicks(await ctx.get(Workspace, { workspace: project }), "share")!;
		await share.setPrivate({ private: true }, ctx);
		await share.setRole({ party: { kind: "person", person }, role: "viewer", thing: bot }, ctx);
	});
}

/** A project, once it has its bot. */
export async function newProject(workspace: WorkspaceId, name: string): Promise<Shop> {
	const folder = join(caseServer().home, `${name}-${workspace}`);
	await mkdir(folder);
	return asServer(async (ctx) => {
		const machine = await until((await ctx.get(OneThing, { kind: ThisDevice.name })).thing, (id) => id !== "", ctx);
		const input = { machine, folder: folder as FolderPath } as never;
		const made = await makeWorkspace(await ctx.get(Things, {}), Project, { workspace, name, input, by: BY }, ctx);
		const bots = await ctx.get(ThingsList, { workspace: made.workspace, kind: BotKind.name, from: "" });
		const own = ({ from }: { from: unknown }) => from === null;
		const { rows } = await until(bots.list, (now) => now.rows.some(own), ctx);
		return { project: made.workspace, projectName: name, bot: idOf(BotKind, rows.find(own)!)! };
	});
}

/** Makes the folder of `newProject(workspace, name)` a git repository with somebody else's file in it, and a worktree with two changed files. */
export async function newWorktree(workspace: WorkspaceId, name: string): Promise<FolderPath> {
	const folder = join(caseServer().home, `${name}-${workspace}`);
	const git = (cwd: string, ...args: string[]) =>
		execFileSync("git", ["-c", "user.name=T", "-c", "user.email=t@example.invalid", ...args], {
			cwd,
			encoding: "utf8",
		});
	git(folder, "init", "-q", "-b", "main");
	git(folder, "commit", "-q", "--allow-empty", "-m", "First");
	await writeFile(join(folder, "someone-elses.txt"), "not the job's\n");
	const own = `${folder}-own`;
	git(folder, "worktree", "add", "-q", "-b", "job-fix", own);
	await writeFile(join(own, "cart.txt"), "a\nb\n");
	git(own, "add", ".");
	git(own, "commit", "-qm", "Fix it");
	await writeFile(join(own, "price.txt"), "c\n");
	return own as FolderPath;
}

/** Moves the session to `folder` on its machine, as its agent does. */
export async function moveSession(session: SessionId, folder: FolderPath): Promise<void> {
	await asServer(async (ctx) => {
		const workspace = session as unknown as WorkspaceId;
		const { list } = await ctx.get(ThingsList, { workspace, kind: AgentKind.name, from: "" });
		const own = ({ from }: { from: unknown }) => from === null;
		const { rows } = await until(list, (now) => now.rows.some(own), ctx);
		const agent = await ctx.get(AgentKind.contract, { workspace, thing: idOf(AgentKind, rows.find(own)!)! });
		const { machine } = (await until(agent.location, (at) => at !== null, ctx))!;
		await withTicks(agent, "configure")!.moveLocation({ location: { machine, folder } }, ctx);
	});
}

export async function newSession(workspace: WorkspaceId, name: string): Promise<SessionId> {
	return asServer(async (ctx) => {
		const args = { workspace, name, input: {}, by: BY };
		return sessionOf((await makeWorkspace(await ctx.get(Things, {}), SessionWorkspace, args, ctx)).workspace);
	});
}

/** A coordinator that `sessions` took on. */
export async function newCoordinator(workspace: WorkspaceId, name: string, sessions: SessionId[] = []) {
	return asServer(async (ctx) => {
		const args = { workspace, name, input: {}, by: BY };
		const { thing } = await makeThing(await ctx.get(Things, {}), CoordinatorKind, args, ctx);
		const store = await ctx.get(BotsStore, {});
		for (const session of sessions) await store.takeOn({ coordinator: thing, session }, ctx);
		return thing;
	});
}

export type JobOf = Shop & { coordinator: CoordinatorId; coordinatorName: string; asker: SessionId };

/** A job in the state `to` says; one that is `asked` waits with its request. `agoMs`: how long ago it came there. */
export async function newJob({ projectName, project, bot, ...of }: JobOf, title: string, to: Step, agoMs = 0) {
	return earlier(agoMs, () =>
		asServer(async (ctx) => {
			const store = await ctx.get(JobStore, {});
			const said = { goal: "Make the cart fast.", doneWhen: "The cart opens within a second." };
			const job = { ...of, bot, project, projectName, title, ...said };
			const { id } = await store.ask({ job, state: "asked" }, ctx);
			if (to.state === "asked") await followJob(id, caseServer().host, ctx);
			else await store.step({ id, from: ["asked"], to }, ctx);
			return id;
		}),
	);
}

/** Bots' own look at the job, which raises what it asks people. */
export async function followOnce(id: string): Promise<void> {
	await asServer((ctx) => followJob(id, caseServer().host, ctx));
}

/** The job's agent says where it stands. */
export async function sayProgress(id: string, text: string): Promise<void> {
	await asServer(async (ctx) => (await ctx.get(JobStore, {})).setProgress({ id, text }, ctx));
}

/** The job at work had nothing new for so many minutes, as the server's last look left it. */
export async function beQuiet(id: string, minutes: number, doing: Quiet["doing"]): Promise<void> {
	const quietMs = minutes * 60_000;
	const row = { id, mark: "m", doing, quietMs, tellMs: 2 * quietMs, lookedAt: Date.now() as EpochMs };
	await asServer(async (ctx) => {
		const job = (await (await ctx.get(JobStore, {})).jobs.one.page({ id }, 1, ctx)).items[0]!;
		const first = { ...row, session: job.session!, telling: null, request: null, rev: 1 };
		await (await ctx.get(QuietStore, {})).put({ row: first }, ctx);
	});
}

/** The job at work needs these, which people are asked for at the next look. */
export async function needLeave(id: string, kinds: StandingKind[]): Promise<void> {
	await asServer(async (ctx) => (await ctx.get(JobStore, {})).need({ id, kinds }, ctx));
}

/** The job at work asks this; `answer`: what its coordinator answered. */
export async function askQuestion(id: string, question: string, answer?: string): Promise<void> {
	await asServer(async (ctx) => {
		const store = await ctx.get(JobStore, {});
		const { number } = (await store.question({ id, question, choices: [], advice: "" }, ctx))!;
		if (answer === undefined) return;
		const by = { by: "coordinator", name: "Otto", text: answer, at: Date.now() as EpochMs } as const;
		await store.questionStep({ id, number, from: ["coordinator"], to: { state: "answered", answer: by } }, ctx);
	});
}

/** Looks at the job as Bots' loop does, which nobody wakes for a job stored here. */
export async function lookAtJob(id: string): Promise<void> {
	await asServer((ctx) => followJob(id, caseServer().host, ctx));
}

export async function stepJob(id: string, to: Step): Promise<void> {
	await asServer(async (ctx) => {
		const store = await ctx.get(JobStore, {});
		const [job] = (await store.jobs.one.page({ id }, 1, ctx)).items;
		await store.step({ id, from: [job!.state], to }, ctx);
	});
}

/** Begins the question of a job at work for what it may do, as just before it is raised; its round. */
export async function beginLeave(id: string, kinds: StandingKind[]): Promise<number> {
	return asServer(async (ctx) => {
		const store = await ctx.get(JobStore, {});
		await store.need({ id, kinds }, ctx);
		return (await store.askLeave({ id }, ctx))!.round;
	});
}

/** Stores which request asks it. */
export async function nameLeave(id: string, round: number, request: string): Promise<void> {
	const row = { id, round, request: request as never };
	await asServer(async (ctx) => (await ctx.get(JobStore, {})).leaveAsked(row, ctx));
}

/** People are asked for what the job at work needs, in a session of which no agent ran. */
export async function askLeave(id: string, kinds: StandingKind[]): Promise<void> {
	const round = await beginLeave(id, kinds);
	const { session, project, bot, projectName, title, goal } = await jobNow(id);
	const input = { job: id, workspace: project, bot, project: projectName, title, goal, needs: kinds };
	const ask = { type: LeaveRequest.name, input, why: "", conversation: "77", call: uuidv7() };
	await nameLeave(id, round, await asServer((ctx) => raiseAt(session!, ask, caseServer().host, ctx)));
}

/** The same asked at the job's project, as where its session can't ask for it. */
export async function askLeaveAtProject(id: string, kinds: StandingKind[]): Promise<RequestId> {
	const round = await beginLeave(id, kinds);
	const { session, project, bot, projectName, title, goal } = await jobNow(id);
	const input = { job: id, workspace: project, bot, project: projectName, title, goal, needs: kinds };
	const ask = { workspace: project, input, why: "", by: { kind: "agent", session }, key: uuidv7() };
	const { request } = await asServer(async (ctx) =>
		raiseAsServer(await ctx.get(Things, {}), LeaveRequest, ask as never, ctx),
	);
	await nameLeave(id, round, request);
	return request;
}

/** `person` allows on the job's row what `askLeave` asked, and Bots takes the request back. */
export async function allowOnRow(id: string, kinds: StandingKind[], person: PersonId): Promise<void> {
	const { session, project, bot, projectName, title, goal } = await jobNow(id);
	await asServer(async (ctx) => {
		const { round, open } = (await leaveOf(id, ctx))!;
		const input = { job: id, workspace: project, bot, project: projectName, title, goal, needs: kinds };
		const at = { job: id, project, session: session!, conversation: "77", call: "", why: "" };
		const row = { ...at, kind: "leave", key: leaveKey(id, round), round, request: open!.request, input } as const;
		await (await ctx.get(AskedStore, {})).begin({ row }, ctx);
		const by = { name: "Ann", person, at: Date.now() as EpochMs };
		await (await ctx.get(JobStore, {})).allow({ id, kinds, by }, ctx);
		await closeAsked(caseServer().host, ctx, id);
	});
}

/** Sends the reported job back as `person`. */
export async function sendBackAs(person: PersonId, id: string, reportedAt: EpochMs, note: string): Promise<void> {
	await asServer(async (ctx) => {
		await (await ctx.get(JobStore, {})).sendBack({ id, reportedAt, note, person, name: "Bo" }, ctx);
	});
}

/** Sends the reported job back with a note of `person`'s that never went out, as its session was deleted first. */
export async function sendBackToNobody(id: string, person: PersonId, note: string): Promise<void> {
	await asServer(async (ctx) => {
		const store = await ctx.get(JobStore, {});
		const { changedAt: reportedAt, project, session } = (await store.jobs.one.page({ id }, 1, ctx)).items[0]!;
		await store.sendBack({ id, reportedAt, note, person, name: "Ann" }, ctx);
		const at = withTicks(await ctx.get(Workspace, { workspace: project }), "move")!;
		await at.removeWorkspace({ workspace: session as unknown as WorkspaceId }, ctx);
		await followJob(id, caseServer().host, ctx);
	});
}

export async function jobNow(id: string) {
	return asServer(async (ctx) => (await (await ctx.get(JobStore, {})).jobs.one.page({ id }, 1, ctx)).items[0]!);
}

/** A question the session's agent asks. `agoMs`: how long ago it did. */
export async function ask(session: SessionId, question: string, choices?: string[], agoMs = 0): Promise<RequestId> {
	const input = { question, ...(choices && { choices }) };
	const asked = { input, why: "It has to know." };
	return earlier(agoMs, () => agentAsks(caseServer().host, session, Question, asked, context));
}

/** The session's agent takes its question back. */
export async function withdraw(session: SessionId, request: RequestId): Promise<void> {
	const principal = { kind: "worker", session } as const;
	const act = async (ctx: Call) => (await ctx.get(SessionRequestWrites, { session })).withdraw({ request }, ctx);
	await caseServer().host.root(act as never, context, { principal } as never);
}

/** A call the session's agent wants to make. */
export async function askCall(session: SessionId, tool: string): Promise<RequestId> {
	const input = { tool, arguments: "{}" };
	return agentAsks(caseServer().host, session, CallRequest, { input, why: "It wants to." }, context);
}

export async function renamePlace(workspace: WorkspaceId, name: string): Promise<void> {
	await asServer(async (ctx) => {
		await withTicks(await ctx.get(Workspace, { workspace }), "rename")!.setName({ name }, ctx);
	});
}

export async function placeName(workspace: WorkspaceId): Promise<string> {
	return asServer(async (ctx) => (await ctx.get(Workspace, { workspace })).info.value.name);
}

export async function archivePlace(parent: WorkspaceId, workspace: WorkspaceId): Promise<void> {
	await asServer(async (ctx) => {
		await withTicks(await ctx.get(Workspace, { workspace: parent }), "move")!.archiveWorkspace(
			{ workspace, archived: true },
			ctx,
		);
	});
}

/** A request of the project itself: may this job be opened? */
export async function askJob(of: JobOf, title: string): Promise<RequestId> {
	const { request } = await jobNow(await newJob(of, title, { state: "asked" }));
	return request!;
}

type Bot = { workspace: WorkspaceId; bot: BotId };
const botAt = async ({ workspace, bot }: Bot, ctx: Call) =>
	withTicks(await ctx.get(BotKind.contract, { workspace, thing: bot }), "edit")!;

export async function editBot(of: Bot, edit: Static<typeof ProfileEdit>) {
	return asServer(async (ctx) => (await botAt(of, ctx)).editProfile(edit, ctx));
}

/** Coordinators may open jobs there without a person's yes. */
export async function letJobsBegin(of: Bot) {
	return asServer(async (ctx) => (await botAt(of, ctx)).setJobs({ mode: "on", max: 1 }, ctx));
}

export async function pauseBot(of: Bot, paused = true): Promise<void> {
	await asServer(async (ctx) => (await botAt(of, ctx)).pause({ paused }, ctx));
}

/** What is stored of who the bot is. */
export async function profileOf(of: Bot) {
	return asServer(async (ctx) => (await botAt(of, ctx)).profile.value);
}

const coordinatorAt = async (workspace: WorkspaceId, thing: CoordinatorId, ctx: Call) =>
	withTicks(await ctx.get(CoordinatorKind.contract, { workspace, thing }), "edit")!;

export async function editCoordinator(workspace: WorkspaceId, thing: CoordinatorId, edit: Static<typeof ProfileEdit>) {
	return asServer(async (ctx) => (await coordinatorAt(workspace, thing, ctx)).editProfile(edit, ctx));
}

export async function rememberFor(workspace: WorkspaceId, thing: CoordinatorId, edit: MemoryEdit) {
	return asServer(async (ctx) => (await coordinatorAt(workspace, thing, ctx)).changeMemory(edit, ctx));
}

export async function pauseCoordinator(workspace: WorkspaceId, thing: CoordinatorId, paused = true): Promise<void> {
	await asServer(async (ctx) => (await coordinatorAt(workspace, thing, ctx)).pause({ paused }, ctx));
}

export async function coordinatorProfileOf(workspace: WorkspaceId, thing: CoordinatorId) {
	return asServer(async (ctx) => (await coordinatorAt(workspace, thing, ctx)).profile.value);
}

export async function setRole(of: Bot, role: Static<typeof RoleSet>) {
	return asServer(async (ctx) => (await botAt(of, ctx)).setRole(role, ctx));
}

/** Dreams of the schedule that ended, the last one last: what each read, or why it failed. */
export async function dreamt(bot: BotId, runs: Pick<DreamRun, "sessions" | "error">[]): Promise<void> {
	await asServer(async (ctx) => {
		const store = await ctx.get(DreamStore, {});
		const thing = bot as never;
		for (const run of runs) {
			await store.start({ thing, by: { kind: "plugin" } }, ctx);
			const { open } = (await store.rows.of.page({ thing }, 1, ctx)).items[0]!;
			await store.finish({ thing, id: open!.id, tokens: 10, read: [], ...run }, ctx);
		}
	});
}

/** Two dreams of a bot, and what it was left unread: one that changed nothing, then one that did. Answers their ids. */
export async function dreamtWithNews(of: Bot): Promise<string[]> {
	const thing = of.bot as never;
	const session = "s1" as SessionId;
	await dreamt(of.bot, [
		{ sessions: [session], error: "" },
		{ sessions: [session, session], error: "" },
	]);
	return asServer(async (ctx) => {
		const { runs } = (await (await ctx.get(DreamStore, {})).rows.of.page({ thing }, 1, ctx)).items[0]!;
		const { id } = runs[0]!;
		const held = await botAt(of, ctx);
		const draft = (text: string) => ({ section: "facts", text, confidence: "high" }) as const;
		const { entries } = (await held.changeMemory({ add: [draft("A."), draft("B.")] }, ctx)).memory;
		const [first, second] = entries;
		const update = [{ id: first!.id, rev: first!.rev, text: "A, now." }];
		await held.changeMemory({ id, add: [draft("C.")], update, remove: [{ id: second!.id, rev: second!.rev }] }, ctx);
		const notes = await ctx.get(DreamNotesStore, {});
		await notes.left({ thing, id, later: 1, cut: 2, shut: 1 }, ctx);
		await notes.unread({ things: [thing] }, ctx);
		return [runs[1]!.id, id];
	});
}

/** Changes the settings of all of Pi. */
export async function setSettings(edit: Static<typeof SettingsEdit>): Promise<void> {
	await asServer(async (ctx) => {
		const thing = await until((await ctx.get(OneThing, { kind: SettingsKind.name })).thing, (id) => id !== "", ctx);
		const workspace = await (await ctx.get(Things, {})).pi({}, ctx);
		const held = await ctx.get(SettingsKind.contract, { workspace, thing: thing as never });
		await withTicks(held, "edit")!.set(edit, ctx);
	});
}

/** An agent of `session` proposes this soul for the bot; answers it once its request is there. */
export async function propose({ workspace, bot }: Bot, session: SessionId, soul: string) {
	return asServer(async (ctx) => {
		const { name, profile } = await botAt({ workspace, bot }, ctx);
		const { rev, role } = profile.value;
		const now = { role, soul: profile.value.soul };
		const store = await ctx.get(JobStore, {});
		const proposal: Proposal = {
			...{ id: uuidv7(), session, at: epochNow(), why: "Clearer.", now, next: { role, soul } },
			...{ request: null, state: "open", by: null, note: "" },
		};
		const thing = bot as never;
		await store.propose({ thing, coordinator: false, name: name.value, rev, proposal }, ctx);
		const row = async () => (await store.proposals.of.page({ thing }, 1, ctx)).items[0]!;
		await followProposal(await row(), ctx);
		return (await row()).proposal;
	});
}

/** Says what came of the bot's proposal. */
export async function settle(bot: BotId, to: Proposal): Promise<void> {
	await asServer(async (ctx) => (await ctx.get(JobStore, {})).settle({ thing: bot as never, to }, ctx));
}

/** What the bot remembers, and the changes made, the newest first. */
export async function memoryOf(of: Bot) {
	return asServer(async (ctx) => {
		const held = await botAt(of, ctx);
		return { entries: held.memory.value.entries, changes: await held.memoryChanges({}, ctx) };
	});
}

/** Changes the bot's memory as Dream Mode does. */
export async function remember(of: Bot, edit: MemoryEdit, agoMs = 0) {
	return earlier(agoMs, () => asServer(async (ctx) => (await botAt(of, ctx)).changeMemory(edit, ctx)));
}

/** As `remember`, but as before the check for secrets, which reads every text normalized: it finds none in `text`. */
export async function rememberUnchecked(of: Bot, edit: MemoryEdit, text: string) {
	const { normalize } = String.prototype;
	String.prototype.normalize = function (this: string, form?: string) {
		return String(this) === text ? "" : normalize.call(this, form);
	};
	try {
		return await remember(of, edit);
	} finally {
		String.prototype.normalize = normalize;
	}
}
