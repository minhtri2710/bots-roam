// What the tests of what Dream Mode reads share: a server with one owner, projects, sessions that say what a test tells
// them, and a dream with a model that answers at once and keeps what it was sent.
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	type FolderPath,
	type PiRoamPrincipal,
	type SessionId,
	sessionOf,
	type ThingId,
	ThingsList,
	until,
	uuidv7,
	Workspace,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import type { ConversationKey, ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import { SessionModels } from "@earendil-works/pi-roam/v1/providers";
import { makeThing, makeWorkspace, OneThing, Things } from "@earendil-works/pi-roam/v1/server";
import { AgentConversation, SessionControl, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	ids,
	owner as machineOwner,
	type PagePerson,
	TEST_MODEL_PROVIDER,
	type TestServer,
	testModelProvider,
	testServer,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import { BotKind, type CoordinatorId, CoordinatorKind, type Settings, SettingsKind } from "../../contract.ts";
import { followJob } from "../../jobs/follow.ts";
import { JobStore } from "../../jobs/store.ts";
import { archiveIdle } from "../archive.ts";
import { DreamWork } from "../contract.ts";
import { dream, startDue } from "../dream.ts";
import { DreamNotesStore } from "../notes.ts";
import { agentOf, botsNow, rowNow } from "../places.ts";
import { DreamStore } from "../store.ts";

export type Call = Ctx<PiRoamPrincipal>;
export const HOUR = 3_600_000;
const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const ANSWER = JSON.stringify({ add: [], note: "Nothing." });

/** `said`: what the model answers in every session. */
export async function newWorld(plugins: string[] = [ROOT], said = "Fine.") {
	let t: TestServer = await testServer({ plugins: [...plugins, TEST_MODEL_PROVIDER] }, context);
	const owner: PagePerson = await machineOwner(t, context);
	const by = { kind: "person", person: owner.person } as const;
	const asServer = <A>(act: (ctx: Call) => Promise<A>): Promise<A> => t.host.root(act, context);
	const asOwner = async <A>(act: (ctx: Call) => Promise<A>): Promise<A> =>
		(await t.client(owner, context)).root(act, context);
	const pi = await asServer(async (ctx) => (await ctx.get(Things, {})).pi({}, ctx));
	const provider = await testModelProvider(t, { workspace: pi, by: owner, script: [said] }, context);
	const at = (session: SessionId) => session as unknown as WorkspaceId;
	let made = 0;

	const newProject = async (): Promise<WorkspaceId> => {
		const name = `App ${++made}`;
		const folder = join(t.home, `app-${made}`);
		await mkdir(folder);
		return asServer(async (ctx) => {
			const machine = await until(
				(await ctx.get(OneThing, { kind: ThisDevice.name })).thing,
				(id) => id !== "",
				ctx,
			);
			const input = { machine, folder: folder as FolderPath } as never;
			const args = { workspace: pi, name, input, by };
			const { workspace } = await makeWorkspace(await ctx.get(Things, {}), Project, args, ctx);
			const bots = await ctx.get(ThingsList, { workspace, kind: BotKind.name, from: "" });
			await until(bots.list, ({ rows }) => rows.length > 0, within("the bot", ctx));
			return workspace;
		});
	};
	const newSession = (workspace: WorkspaceId, name: string): Promise<SessionId> =>
		asServer(async (ctx) => {
			const input = { model: { provider, model: ids.model("faux-1"), thinking: "off" } } as const;
			const args = { workspace, name, input, by };
			return sessionOf((await makeWorkspace(await ctx.get(Things, {}), SessionWorkspace, args, ctx)).workspace);
		});
	const row = (session: SessionId) => asServer((ctx) => rowNow(session, ctx));
	const rests = async (session: SessionId, before: number): Promise<void> => {
		for (let tries = 0; tries < 400; tries++) {
			const { summary } = (await row(session)) ?? {};
			if (summary?.run === "idle" && summary.busy === 0 && summary.answeredAt > before) return;
			await sleep(25);
		}
		assert.fail("the session never rested");
	};
	/** Has `text` said in `session`, and waits until it is answered and rests. */
	const say = async (session: SessionId, text: string): Promise<void> => {
		const before = (await row(session))?.summary?.answeredAt ?? 0;
		await asServer(async (ctx) => {
			const author = { kind: "plugin", plugin: "beowulf.bots", name: "Bots" };
			const input = { text, author, requestId: uuidv7(), whenBusy: "followUp" };
			await (await ctx.get(SessionControl, { session })).send(input as never, ctx);
		});
		await rests(session, before);
	};
	const thingOf = (app: WorkspaceId) =>
		asServer(async (ctx) => (await botsNow(ctx)).find(({ workspace }) => workspace === app)!.thing);
	const kept = (thing: ThingId) =>
		asServer(async (ctx) => (await (await ctx.get(DreamStore, {})).rows.of.page({ thing }, 1, ctx)).items[0]);

	type Said = { text: string; tokens: number; error: string };
	type Question = { conversation: ConversationKey; model: ModelChoice; system: string; prompt: string };
	type Ready = { setTo: ModelChoice | null };
	/** Takes the bot's open run to its end, or one begun now. Answers each prompt. `asked`: what happens while the model is at work. */
	const dreams = async (app: WorkspaceId, asked: () => Promise<unknown> = async () => {}, text = ANSWER) =>
		dreamsOf(await thingOf(app), { asked, text });
	/** `ctx`, where `get` answers what `instead` does, unless that is undefined. */
	const spiedOn = (ctx: Call, instead: (contract: unknown, params: never) => Promise<unknown> | undefined): Call =>
		new Proxy(ctx, {
			get: (target, name) => {
				const own = Reflect.get(target, name, target);
				if (name !== "get") return typeof own === "function" ? own.bind(target) : own;
				return (contract: unknown, params: never, ...rest: unknown[]) =>
					instead(contract, params) ??
					(own as (...all: unknown[]) => unknown).call(target, contract, params, ...rest);
			},
		});
	/** Nobody can tell which models `untold` may use. */
	const isUntold = (contract: unknown, params: { workspace?: unknown }, untold: SessionId | undefined) =>
		contract === SessionModels && untold !== undefined && params.workspace === untold;
	/**
	 * `starting`: what happens while the session that calls the model starts, after all was read. `sending`: what happens once
	 * the model may be asked; the session's own worker asks it then, instead of this test.
	 */
	const dreamsOf = async (
		thing: ThingId,
		{
			asked = async () => {},
			starting = async () => {},
			sending,
			text = ANSWER,
			unreadable,
			untold,
		}: {
			asked?: () => Promise<unknown>;
			starting?: (session: SessionId) => Promise<unknown>;
			sending?: () => Promise<unknown>;
			text?: string;
			unreadable?: SessionId;
			untold?: SessionId;
		} = {},
	) => {
		const prompts: string[] = [];
		await asServer(async (ctx) => {
			const store = await ctx.get(DreamStore, {});
			if (((await kept(thing))?.open ?? null) === null) await store.start({ thing, by: { kind: "plugin" } }, ctx);
			const { open, read } = (await kept(thing))!;
			const spied = spiedOn(ctx, (contract, params) => {
				if (isUntold(contract, params, untold)) return Promise.reject(new Error("the models can't be told"));
				if (contract === AgentConversation && (params as { session: SessionId }).session === unreadable)
					return Promise.reject(new Error("the session can't be read"));
				if (contract !== DreamWork) return undefined;
				const ask = async (question: Question): Promise<Said> => {
					prompts.push(question.prompt);
					if (sending !== undefined) {
						await sending();
						return (await ctx.get(DreamWork, params)).ask(question, ctx);
					}
					await asked();
					return { text, tokens: 100, error: "" };
				};
				const ready = async (args: Ready) => {
					if (sending !== undefined) await (await ctx.get(DreamWork, params)).ready(args, ctx);
					await starting((params as { session: SessionId }).session);
					return null;
				};
				return Promise.resolve({ ask, ready });
			});
			await dream((await botsNow(ctx)).find((one) => one.thing === thing)!, open!, read, spied);
		});
		return prompts;
	};
	/** A job of `session` that its coordinator just accepted; answers a look of the job loop at it. */
	const acceptJob = async (app: WorkspaceId, session: SessionId) => {
		const { id } = await asServer(async (ctx) => {
			const args = { workspace: pi, name: "Goat", input: {}, by };
			const coordinator = (await makeThing(await ctx.get(Things, {}), CoordinatorKind, args, ctx)).thing;
			const store = await ctx.get(JobStore, {});
			const its = { bot: (await thingOf(app)) as never, coordinator, project: app, asker: session };
			const said = { coordinatorName: "Goat", projectName: "App", title: "Job", goal: "Do it.", doneWhen: "Done." };
			const job = await store.ask({ job: { ...its, ...said }, state: "opening" }, ctx);
			const closed = { outcome: "accepted", by: { kind: "person", person: owner.person }, note: "" } as never;
			const to = { state: "closed", session, closed, todo: "archive" } as const;
			await store.step({ id: job.id, from: ["opening"], to }, ctx);
			return job;
		});
		return () => asServer((ctx) => followJob(id, t.host, ctx));
	};
	/** Whether the schedule begins a run for the bot at `now`. */
	const isDueAt = async (app: WorkspaceId, now: number): Promise<boolean> => isDueOf(await thingOf(app), now);
	const isDueOf = async (thing: ThingId, now: number, untold?: SessionId): Promise<boolean> => {
		const fail = () => Promise.reject(new Error("the models can't be told"));
		await asServer((ctx) =>
			startDue(
				now,
				spiedOn(ctx, (contract, params) => (isUntold(contract, params, untold) ? fail() : undefined)),
			),
		);
		return ((await kept(thing))?.open ?? null) !== null;
	};
	const notesOfThing = (thing: ThingId) =>
		asServer(async (ctx) => {
			const { items } = await (await ctx.get(DreamNotesStore, {})).notes.of.page({ thing }, 1, ctx);
			return items[0]?.notes ?? [];
		});
	/** A new coordinator at Pi that took `sessions` on. */
	const coordinatorOf = async (sessions: SessionId[]): Promise<ThingId> => {
		const thing = await asServer(async (ctx) => {
			const args = { workspace: pi, name: "Goat", input: {}, by };
			return (await makeThing(await ctx.get(Things, {}), CoordinatorKind, args, ctx)).thing as unknown as ThingId;
		});
		for (const session of sessions) await takeOn(thing, session);
		return thing;
	};
	const takeOn = (coordinator: ThingId, session: SessionId) =>
		asOwner(async (ctx) => {
			const args = { workspace: pi, thing: coordinator as unknown as CoordinatorId };
			await withTicks(await ctx.get(CoordinatorKind.contract, args), "edit")!.takeOn({ session }, ctx);
		});
	/** Whether the sessions of `app` may use the models of `from`. */
	const offer = (app: WorkspaceId, shown: boolean, from: ModelChoice["provider"] = provider) =>
		asOwner(async (ctx) => {
			const place = withTicks(await ctx.get(Workspace, { workspace: app }), "hide")!;
			await place.hideThing({ thing: from as unknown as ThingId, shown }, ctx);
		});
	/** Sets the main conversation of `session` to the model of `from`, as a person does in it. */
	const setModel = async (session: SessionId, from: ModelChoice["provider"]) => {
		const { main: conversation } = (await row(session))!.summary!;
		await asServer(async (ctx) => {
			const agent = withTicks((await agentOf(session, ctx))!, "configure")!;
			const model = { provider: from, model: ids.model("faux-1"), thinking: "off" } as const;
			await agent.setModel({ conversation, model }, ctx);
		});
	};

	return {
		acceptJob,
		asServer,
		asOwner,
		at,
		coordinatorOf,
		dreams,
		dreamsOf,
		isDueAt,
		isDueOf,
		model: { provider, model: ids.model("faux-1"), thinking: "off" } as const,
		notesOfThing,
		offer,
		setModel,
		takeOn,
		kept,
		newProject,
		newSession,
		owner,
		pi,
		row,
		say,
		thingOf,
		server: () => t,
		restart: async () => {
			t = await t.restart(context);
		},
		close: () => t.close(context),
		/** As a person writes it. */
		write: async (session: SessionId, text: string): Promise<void> => {
			const before = (await row(session))!.summary!;
			await asOwner(async (ctx) => {
				const held = await ctx.get(AgentConversation, { session, conversation: before.main });
				await withTicks(held, "send")!.submit({ parts: [text], whenBusy: "steer", requestId: uuidv7() }, ctx);
			});
			await rests(session, before.answeredAt);
		},
		notesOf: async (app: WorkspaceId) => notesOfThing(await thingOf(app)),
		/** The last run once the server's own loop ended the `count`th. */
		runEnded: async (app: WorkspaceId, count: number) => {
			const thing = await thingOf(app);
			for (let tries = 0; tries < 400; tries++) {
				const now = await kept(thing);
				if (now?.open === null && now.runs.length === count) return now.runs[0]!;
				await sleep(50);
			}
			return assert.fail(`run ${count} never ended`);
		},
		lastRun: async (app: WorkspaceId) => (await kept(await thingOf(app)))?.runs[0],
		sweep: (now: number) => asServer((ctx) => archiveIdle(now, new Map(), ctx)),
		isArchived: async (session: SessionId) => (await row(session)) === undefined,
		setSettings: (settings: Partial<Settings>) =>
			asServer(async (ctx) => {
				const { thing } = await ctx.get(OneThing, { kind: SettingsKind.name });
				const id = (await until(thing, (one) => one !== "", within("the settings", ctx))) as never;
				await withTicks(await ctx.get(SettingsKind.contract, { workspace: pi, thing: id }), "edit")!.set(
					settings,
					ctx,
				);
			}),
		/** As a person does it. */
		archive: (app: WorkspaceId, session: SessionId, archived = true) =>
			asOwner(async (ctx) => {
				const place = withTicks(await ctx.get(Workspace, { workspace: app }), "move")!;
				await place.archiveWorkspace({ workspace: at(session), archived }, ctx);
			}),
		move: (app: WorkspaceId, session: SessionId, to: WorkspaceId) =>
			asOwner(async (ctx) => {
				const place = withTicks(await ctx.get(Workspace, { workspace: app }), "move")!;
				await place.moveWorkspace({ workspace: at(session), to }, ctx);
			}),
		setPrivate: (session: SessionId) =>
			asOwner(async (ctx) => {
				const held = withTicks(await ctx.get(Workspace, { workspace: at(session) }), "share")!;
				await held.setPrivate({ private: true }, ctx);
			}),
	};
}
