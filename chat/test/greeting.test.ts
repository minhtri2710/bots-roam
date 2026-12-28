// The first line of a new chat on a real server: who may have it written, that it comes once and into an empty conversation
// alone, and that no model hears of it.
import assert from "node:assert/strict";
import { after, before, it } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	type PiRoamPrincipal,
	type SessionId,
	sessionOf,
	until,
	uuidv7,
	Workspace,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { makeThing, makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import { AgentConversation, ROOT_MAIN, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	ids,
	owner as machineOwner,
	type PagePerson,
	person,
	TEST_MODEL_PROVIDER,
	type TestServer,
	testModelProvider,
	testServer,
} from "@earendil-works/pi-roam/v1/testing";
import { type CoordinatorId, CoordinatorKind } from "../../contract.ts";
import { rowNow } from "../../dream/places.ts";
import { Greeter, GreetingEntry } from "../contract.ts";

type Call = Ctx<PiRoamPrincipal>;
const ROOT = fileURLToPath(new URL("../../", import.meta.url));

let t: TestServer;
let owner: PagePerson;
let pi: WorkspaceId;
let provider: string;
const asServer = <A>(act: (ctx: Call) => Promise<A>): Promise<A> => t.host.root(act, context);
const asPerson = async <A>(who: PagePerson, act: (ctx: Call) => Promise<A>): Promise<A> =>
	(await t.client(who, context)).root(act, context);

before(async () => {
	t = await testServer({ plugins: [ROOT, TEST_MODEL_PROVIDER] }, context);
	owner = await machineOwner(t, context);
	pi = await asServer(async (ctx) => (await ctx.get(Things, {})).pi({}, ctx));
	provider = await testModelProvider(t, { workspace: pi, by: owner, script: ["Noted."] }, context);
});
after(() => t?.close(context));

type Chat = { coordinator: CoordinatorId; session: SessionId };
/** A coordinator and a new session; `taken`: the session took it on. */
const newChat = (name: string, taken = true): Promise<Chat> =>
	asServer(async (ctx) => {
		const things = await ctx.get(Things, {});
		const by = { kind: "person", person: owner.person } as const;
		const { thing } = await makeThing(things, CoordinatorKind, { workspace: pi, name, input: {}, by }, ctx);
		const input = { model: { provider, model: ids.model("faux-1"), thinking: "off" } } as never;
		const session = sessionOf(
			(await makeWorkspace(things, SessionWorkspace, { workspace: pi, name, input, by }, ctx)).workspace,
		);
		const held = await ctx.get(CoordinatorKind.contract, { workspace: pi, thing });
		if (taken) await withTicks(held, "edit")!.takeOn({ session }, ctx);
		return { coordinator: thing, session };
	});
const greet = (chat: Chat, who = owner) => asPerson(who, async (ctx) => (await ctx.get(Greeter, {})).greet(chat, ctx));
const mainOf = async (session: SessionId, ctx: Call) => (await rowNow(session, ctx))?.summary?.main ?? ROOT_MAIN;
const entries = (session: SessionId) =>
	asServer(async (ctx) => {
		const conversation = await mainOf(session, ctx);
		const held = withTicks(await ctx.get(AgentConversation, { session, conversation }), "read")!;
		const { items } = await held.entries({ order: "ascending", limit: 100 } as never, ctx);
		return items as unknown as { kind: string; data: unknown; model?: unknown }[];
	});
const greetings = async (session: SessionId) =>
	(await entries(session)).filter(({ kind }) => kind === GreetingEntry.kind).map(({ data }) => data);
const answered = (session: SessionId) =>
	asServer(async (ctx) => {
		const held = await ctx.get(Workspace, { workspace: session as unknown as WorkspaceId });
		await until(
			held.activity as never,
			((now: { summary?: { answeredAt?: number } } | undefined) => (now?.summary?.answeredAt ?? 0) > 0) as never,
			ctx,
		);
	});
const say = ({ session }: Chat, text: string) =>
	asPerson(owner, async (ctx) => {
		const conversation = await asServer((root) => mainOf(session, root));
		const feed = withTicks(await ctx.get(AgentConversation, { session, conversation }), "send")!;
		await feed.submit({ parts: [text], whenBusy: "steer", requestId: uuidv7() } as never, ctx);
	});

it("writes one line into a new chat, once however often it is asked, without a run or a word for a model", async () => {
	const chat = await newChat("Goat");
	await Promise.all([greet(chat), greet(chat)]);
	await greet(chat);
	assert.deepEqual(await greetings(chat.session), [{ name: "Goat" }]);
	await sleep(500);
	const all = await entries(chat.session);
	assert.ok(all.every(({ kind, model }) => kind !== GreetingEntry.kind || model === undefined || model === null));
	assert.ok(!all.some((one) => /"role":"(user|assistant)"/.test(JSON.stringify(one))), JSON.stringify(all));
	const row = await asServer((ctx) => rowNow(chat.session, ctx));
	assert.notEqual(row!.summary?.run, "busy");
	assert.ok(!row!.summary?.answeredAt, "it doesn't show as unread");
});

it("lets the first message start a run as always, and stays the only one", async () => {
	const chat = await newChat("Goat");
	await greet(chat);
	await say(chat, "Hello");
	await answered(chat.session);
	await greet(chat);
	assert.equal((await greetings(chat.session)).length, 1);
});

it("writes nothing into a chat that has a message", async () => {
	const chat = await newChat("Goat");
	await say(chat, "Hello");
	await answered(chat.session);
	await greet(chat);
	assert.deepEqual(await greetings(chat.session), []);
});

it("writes only for who may give the coordinator a session, and only into one that took it on", async () => {
	const free = await newChat("Goat", false);
	await assert.rejects(greet(free), /no such chat/);
	assert.deepEqual(await greetings(free.session), []);
	const chat = await newChat("Goat");
	const viewer = await person(t, { name: "Gia", in: [pi], role: "viewer" }, context);
	await assert.rejects(greet(chat, viewer), /no such chat/);
	assert.deepEqual(await greetings(chat.session), []);
});
