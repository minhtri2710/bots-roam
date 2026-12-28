// The memory about a person on a real server with real session workers: who reads it, and which requests to the model carry
// it. The model is the test model, copied so that it writes down every request it gets.
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { cp, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, it } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import {
	AllPeople,
	type Ctx,
	BACKGROUND_CONTEXT as context,
	idOf,
	type PiRoamPrincipal,
	Request,
	type SessionId,
	SessionRequests,
	sessionOf,
	ThingsList,
	until,
	uuidv7,
	Workspace,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { makeThing, makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import {
	AgentConversation,
	AgentKind,
	SessionControl,
	type SessionDefaultsKind,
	SessionWorkspace,
} from "@earendil-works/pi-roam/v1/sessions";
import {
	callAnswer,
	ids,
	owner as machineOwner,
	type PagePerson,
	person,
	TEST_MODEL_PROVIDER,
	type TestServer,
	testServer,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import { type CoordinatorId, CoordinatorKind } from "../../contract.ts";
import { AboutMe } from "../contract.ts";
import { AboutStore } from "../store.ts";

type Call = Ctx<PiRoamPrincipal>;
const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const code = (text: string) => callAnswer("codemode", { code: text });
const SECRET = "Likes short answers in the morning.";
const ADD = `return await tools.beowulf__bots__coordinator__remember_person({
	add: [{ section: "preferences", text: "Works from Hue.", confidence: "high" }], note: "He said so." })`;

let t: TestServer;
let owner: PagePerson;
let pi: WorkspaceId;
let folder: string;
let log: string;
let made = 0;
let Model: typeof SessionDefaultsKind;

const asServer = <A>(act: (ctx: Call) => Promise<A>): Promise<A> => t.host.root(act, context);
const asPerson = async <A>(who: PagePerson, act: (ctx: Call) => Promise<A>): Promise<A> =>
	(await t.client(who, context)).root(act, context);
const asOwner = <A>(act: (ctx: Call) => Promise<A>): Promise<A> => asPerson(owner, act);
const place = (session: SessionId) => session as unknown as WorkspaceId;
const by = () => ({ kind: "person", person: owner.person }) as const;
const textsOf = (who: PagePerson) =>
	asPerson(who, async (ctx) => (await ctx.get(AboutMe, {})).memory.value.entries.map(({ text }) => text));

before(async () => {
	folder = await mkdtemp(join(tmpdir(), "bots-about-"));
	log = join(folder, "requests");
	const model = join(folder, "written-model");
	await cp(TEST_MODEL_PROVIDER, model, { recursive: true });
	await symlink(join(ROOT, "node_modules"), join(folder, "node_modules"));
	for (const file of ["contract.ts", "plugin.json"]) {
		const text = await readFile(join(model, file), "utf8");
		await writeFile(
			join(model, file),
			text
				.replaceAll("pi.test-model-provider", "acme.written-model")
				.replace('"title":', '"version": "1.0.0", "title":'),
		);
	}
	Model = (await import(join(model, "contract.ts"))).FauxModelProvider;
	const worker = await readFile(join(model, "worker.ts"), "utf8");
	const start = "streamSimple: (model, context, options) => {";
	assert.equal(worker.split(start).length, 2);
	const written = `${start} appendFileSync(${JSON.stringify(log)}, JSON.stringify([options?.env?.[SCRIPT_ENV], context.messages]) + "\\n");`;
	await writeFile(
		join(model, "worker.ts"),
		`import { appendFileSync } from "node:fs";\n${worker.replace(start, () => written)}`,
	);
	t = await testServer({ plugins: [ROOT, model] }, context);
	owner = await machineOwner(t, context);
	pi = await asServer(async (ctx) => (await ctx.get(Things, {})).pi({}, ctx));
	await asOwner(async (ctx) =>
		(await ctx.get(AboutMe, {})).changeMemory(
			{ add: [{ section: "preferences", text: SECRET, confidence: "high" }] },
			ctx,
		),
	);
});
after(async () => {
	await t?.close(context);
	await rm(folder, { recursive: true, force: true });
});

type Boss = { coordinator: CoordinatorId; session: SessionId; mark: string };
/** A session that took a coordinator on, on a model that answers `script` in turn and then its mark. */
async function boss(script: string[], input: object = {}): Promise<Boss> {
	const mark = `Answer of ${++made}.`;
	return asServer(async (ctx) => {
		const things = await ctx.get(Things, {});
		const answers = { script: [...script, mark] } as never;
		const { thing: provider } = await makeThing(
			things,
			Model,
			{ workspace: pi, name: `Model ${made}`, input: answers, by: by() },
			ctx,
		);
		const name = `Boss ${made}`;
		const model = { provider, model: ids.model("faux-1"), thinking: "off" };
		const args = { workspace: pi, name, input: { model, ...input } as never, by: by() };
		const session = sessionOf((await makeWorkspace(things, SessionWorkspace, args, ctx)).workspace);
		const { thing } = await makeThing(things, CoordinatorKind, { workspace: pi, name, input: {}, by: by() }, ctx);
		const edit = withTicks(await ctx.get(CoordinatorKind.contract, { workspace: pi, thing }), "edit")!;
		await edit.takeOn({ session }, ctx);
		return { coordinator: thing, session, mark };
	});
}
async function mainOf(session: SessionId, ctx: Call) {
	const { list } = await ctx.get(ThingsList, { workspace: place(session), kind: AgentKind.name, from: "" });
	const [row] = (await until(list, ({ rows }) => rows.length > 0, within("the agent", ctx))).rows;
	const agent = await ctx.get(AgentKind.contract, { workspace: place(session), thing: idOf(AgentKind, row!)! });
	const main = (await until(agent.main, (key) => key !== null, within("the conversation", ctx)))!;
	return ctx.get(AgentConversation, { session, conversation: main });
}
const transcript = ({ session }: Boss): Promise<string> =>
	asServer(async (ctx) => {
		const held = withTicks(await mainOf(session, ctx), "read")!;
		return JSON.stringify((await held.entries({ order: "ascending", limit: 100 } as never, ctx)).items);
	});
/** What the model was sent for `one`, each request as text. */
async function requests({ mark }: Boss): Promise<string[]> {
	if (!existsSync(log)) return [];
	const lines = (await readFile(log, "utf8")).split("\n").filter((line) => line !== "");
	return lines.flatMap((line) => {
		const [script, messages] = JSON.parse(line) as [string, unknown];
		return script.includes(mark) ? [JSON.stringify(messages)] : [];
	});
}
/** Sends `text` and answers the requests it led to, once the run is over. */
async function go(one: Boss, text = "Go."): Promise<string[]> {
	const before = (await requests(one)).length;
	const answers = (await transcript(one).catch(() => "")).split(one.mark).length;
	await asOwner(async (ctx) => {
		const feed = withTicks(await mainOf(one.session, ctx), "send")!;
		await feed.submit({ parts: [text], whenBusy: "steer", requestId: uuidv7() } as never, ctx);
	});
	return answered(one, before, answers);
}
async function answered(one: Boss, before: number, answers: number): Promise<string[]> {
	for (let tries = 0; tries < 400; tries++) {
		if ((await transcript(one).catch(() => "")).split(one.mark).length > answers)
			return (await requests(one)).slice(before);
		await sleep(50);
	}
	assert.fail(`no answer: ${(await transcript(one)).slice(-3_000)}`);
}
/** Has `one` get a message by `author`, who is no person. */
async function hears(one: Boss, author: object): Promise<string[]> {
	await asServer(async (ctx) => {
		const control = await ctx.get(SessionControl, { session: one.session });
		const message = { text: "Something changed.", author, requestId: uuidv7(), whenBusy: "followUp" };
		await control.send(message as never, ctx);
	});
	return answered(one, 0, 1);
}
const asAgent = <A>(session: SessionId, act: (ctx: Call) => Promise<A>): Promise<A> =>
	t.host.root(act, context, { principal: { kind: "worker", session } });
const working = async ({ coordinator, session }: Boss, ctx: Call) =>
	withTicks(await ctx.get(CoordinatorKind.contract, { workspace: place(session), thing: coordinator }), "work")!;
const known = (one: Boss) =>
	asAgent(one.session, async (ctx) => (await working(one, ctx)).aboutPerson({ persons: [owner.person] }, ctx)).then(
		(memory) => memory?.entries.map(({ text }) => text) ?? null,
	);
const remember = (one: Boss, text: string) =>
	asAgent(one.session, async (ctx) =>
		(await working(one, ctx)).rememberPerson(
			{ person: owner.person, edit: { add: [{ section: "facts", text, confidence: "low" }] } },
			ctx,
		),
	);

it("tells the model what is known in a session only that person opens, and stores none of it there", async () => {
	const one = await boss([]);
	const [request, ...more] = await go(one);
	assert.equal(more.length, 0);
	assert.ok(request!.includes(SECRET));
	assert.match(request!, /<about_person>/);
	assert.ok(!(await transcript(one)).includes(SECRET));
	assert.deepEqual(await known(one), [SECRET]);
});

it("keeps what the agent was told, shows it as a change of the agent's, and lets the person take it back", async () => {
	const one = await boss([code(ADD)]);
	const sent = await go(one);
	assert.ok(sent.at(-1)!.includes("[") && sent.at(-1)!.includes("Works from Hue."));
	assert.deepEqual(await textsOf(owner), [SECRET, "Works from Hue."]);
	await asOwner(async (ctx) => {
		const mine = await ctx.get(AboutMe, {});
		const [change] = await mine.memoryChanges({}, ctx);
		assert.deepEqual([change!.by, change!.note], [{ kind: "agent", session: one.session }, "He said so."]);
		await mine.undoMemory({ change: change!.id }, ctx);
	});
	assert.deepEqual(await textsOf(owner), [SECRET]);
});

it("forgets for good in a coordinator's memory and in the reader's own, and for nobody who may only read", async () => {
	const { coordinator } = await boss([]);
	const word = "Ann lives in Hue.";
	const entry = { section: "facts", text: word, confidence: "high" } as const;
	const vera = await person(t, { name: "Vera", in: [pi], role: "viewer" }, context);
	const goatOf = (ctx: Call) => ctx.get(CoordinatorKind.contract, { workspace: pi, thing: coordinator });
	type Forgets = { forgetText: (at: object, ctx: Call) => Promise<null> };
	try {
		const kept = await asOwner(async (ctx) => {
			const made = [];
			for (const one of [withTicks(await goatOf(ctx), "edit")!, await ctx.get(AboutMe, {})]) {
				const { memory } = await one.changeMemory({ add: [entry] }, ctx);
				const { id, rev } = memory.entries.find(({ text }) => text === word)!;
				const { change } = await one.changeMemory({ remove: [{ id, rev }] }, ctx);
				made.push({ change: change!, entry: id, side: "removed" as const });
			}
			return made;
		});
		const said = () =>
			asOwner(async (ctx) => [
				JSON.stringify(await withTicks(await goatOf(ctx), "read")!.memoryChanges({}, ctx)).includes(word),
				JSON.stringify(await (await ctx.get(AboutMe, {})).memoryChanges({}, ctx)).includes(word),
			]);
		await asPerson(vera, async (ctx) => {
			const goat = await goatOf(ctx);
			assert.ok(withTicks(goat, "read") !== undefined, "she reads it");
			assert.equal(withTicks(goat, "edit"), undefined);
			await assert.rejects(async () => (goat as never as Forgets).forgetText(kept[0]!, ctx));
			await assert.rejects(
				(await ctx.get(AboutMe, {})).forgetText(kept[1]!, ctx),
				/no longer kept/,
				"hers has none",
			);
		});
		assert.deepEqual(await said(), [true, true], "nothing went");
		await asOwner(async (ctx) => {
			await withTicks(await goatOf(ctx), "edit")!.forgetText(kept[0]!, ctx);
			await (await ctx.get(AboutMe, {})).forgetText(kept[1]!, ctx);
		});
		assert.deepEqual(await said(), [false, false]);
	} finally {
		await asServer(async (ctx) => {
			const share = withTicks(await ctx.get(Workspace, { workspace: pi }), "share")!;
			await share.unsetRole({ party: { kind: "person", person: vera.person } } as never, ctx);
		});
	}
});

it("keeps with a settled script's call which change it made, by the id people know it by", async () => {
	const own = ADD.replace("remember_person", "remember");
	const nothing = "return await tools.beowulf__bots__coordinator__remember({})";
	const one = await boss([code(own), code(ADD), code(nothing)]);
	await go(one);
	const said = await transcript(one);
	const subjects = [...said.matchAll(/"subject":(\{[^}]*\})/g)].map(([, subject]) => JSON.parse(subject!));
	const [mine, theirs] = await asOwner(async (ctx) => {
		const held = await ctx.get(CoordinatorKind.contract, { workspace: pi, thing: one.coordinator });
		const [change] = await withTicks(held, "read")!.memoryChanges({}, ctx);
		const about = await ctx.get(AboutMe, {});
		const [known] = await about.memoryChanges({}, ctx);
		await about.undoMemory({ change: known!.id }, ctx);
		return [change!, known!];
	});
	assert.deepEqual(subjects, [{ thing: one.coordinator, change: mine.id }, { change: theirs.id }, {}]);
	assert.deepEqual(await textsOf(owner), [SECRET]);
});

it("keeps no secret about a person, neither from an agent nor from them", async () => {
	const one = await boss([]);
	await go(one);
	const word = ["Tr0ub", "4dor"].join("");
	const isRefused = (error: Error) => /looks like a password/.test(error.message) && !error.message.includes(word);
	await assert.rejects(remember(one, `Mật khẩu wifi là ${word}`), isRefused);
	const add = [{ section: "facts" as const, text: `My password: ${word}`, confidence: "high" as const }];
	await assert.rejects(
		asOwner(async (ctx) => (await ctx.get(AboutMe, {})).changeMemory({ add }, ctx)),
		isRefused,
	);
	assert.deepEqual(await textsOf(owner), [SECRET]);
});

it("keeps nothing in a run the person didn't start", async () => {
	const one = await boss([code(ADD)]);
	const sent = await hears(one, { kind: "plugin", plugin: "beowulf.bots", name: "Bots" });
	assert.ok(sent[0]!.includes(SECRET), "a message of the plugin's own is for the same person");
	assert.match(await transcript(one), /wasn't started by a person/);
	assert.deepEqual(await textsOf(owner), [SECRET]);
});

it("leaves it out of a run another session's agent started", async () => {
	const other = await boss([]);
	const [request] = await hears(await boss([]), { kind: "agent", session: other.session, name: "Other" });
	assert.ok(request!.includes("Something changed.") && !request!.includes(SECRET));
});

it("stops as soon as somebody else can open the session, wherever their role is, and refuses to keep more", async () => {
	const one = await boss([]);
	assert.ok((await go(one))[0]!.includes(SECRET));
	const kim = await person(t, { name: "Kim", in: [place(one.session)], role: "viewer" }, context);
	const [request] = await go(one, "Again.");
	assert.ok(!request!.includes(SECRET));
	assert.doesNotMatch(request!, /<about_person>/);
	assert.equal(await known(one), null);
	await assert.rejects(remember(one, "Secretly."), /others can open/);
	const seen = await asPerson(kim, async (ctx) => {
		const held = withTicks(await mainOf(one.session, ctx), "read")!;
		return JSON.stringify((await held.entries({ order: "ascending", limit: 100 } as never, ctx)).items);
	});
	assert.ok(seen.includes(one.mark) && !seen.includes(SECRET));

	// Kim has a role in one session alone: the others are still the owner's.
	const other = await boss([]);
	assert.deepEqual(await known(other), [SECRET]);
	const lee = await person(t, { name: "Lee", in: [pi], role: "viewer" }, context);
	assert.equal(await known(other), null, "a role above counts below");
	await asServer(async (ctx) => {
		const share = withTicks(await ctx.get(Workspace, { workspace: pi }), "share")!;
		await share.unsetRole({ party: { kind: "person", person: lee.person } } as never, ctx);
	});
	assert.deepEqual(await known(other), [SECRET]);
});

it("neither tells nor changes it in a run that somebody else started, who lost their role meanwhile", async () => {
	const one = await boss([callAnswer("bash", { command: "true" }), code(ADD)]);
	const kim = await person(t, { name: "Kim", in: [place(one.session)], role: "editor" }, context);
	await asPerson(kim, async (ctx) => {
		const feed = withTicks(await mainOf(one.session, ctx), "send")!;
		await feed.submit({ parts: ["They work from Hue."], whenBusy: "steer", requestId: uuidv7() } as never, ctx);
	});
	const request = await asAgent(one.session, async (ctx) => {
		const requests = await ctx.get(SessionRequests, { session: one.session });
		for (let tries = 0; tries < 400; tries++) {
			const [row] = (await requests.page({ closed: false, limit: 1 }, ctx)).rows;
			if (row !== undefined) return row.request;
			await sleep(50);
		}
		return assert.fail("bash wasn't held");
	});
	await asServer(async (ctx) => {
		const share = withTicks(await ctx.get(Workspace, { workspace: place(one.session) }), "share")!;
		await share.unsetRole({ party: { kind: "person", person: kim.person } } as never, ctx);
	});
	assert.deepEqual(await known(one), [SECRET], "the owner alone can open it now");
	await asOwner(async (ctx) => withTicks(await ctx.get(Request, { request }), "respond")!.decline({}, ctx));
	const sent = await answered(one, 0, 1);
	assert.deepEqual(await textsOf(owner), [SECRET]);
	assert.ok(sent.length > 2 && sent.every((text) => !text.includes(SECRET)));
	// The owner's own next run is theirs again.
	assert.ok((await go(one)).at(-1)!.includes(SECRET));
});

it("tells nothing in a Private session, nor to a session that took no coordinator on", async () => {
	const hidden = await boss([], { shared: false });
	assert.equal(await known(hidden), null);
	const one = await boss([]);
	await asOwner(async (ctx) => {
		const held = await ctx.get(CoordinatorKind.contract, { workspace: pi, thing: one.coordinator });
		await withTicks(held, "edit")!.letGo({ session: one.session }, ctx);
	});
	await assert.rejects(known(one), /only a session that took this coordinator on/);
	assert.ok(!(await go(one))[0]!.includes(SECRET));
});

it("shows each person their own memory alone, owners included, and forgets a person who is removed", async () => {
	const ann = await person(t, { name: "Ann" }, context);
	assert.deepEqual(await textsOf(ann), []);
	await asPerson(ann, async (ctx) =>
		(await ctx.get(AboutMe, {})).changeMemory(
			{ add: [{ section: "facts", text: "Ann's own.", confidence: "high" }] },
			ctx,
		),
	);
	assert.deepEqual(await textsOf(ann), ["Ann's own."]);
	assert.deepEqual(await textsOf(owner), [SECRET]);
	await asOwner(async (ctx) => (await ctx.get(AllPeople, {})).removePerson({ person: ann.person }, ctx));
	await asServer(async (ctx) => {
		const kept = ctx.get(AboutStore, {}).then((store) => store.kept.of);
		for (let tries = 0; tries < 200; tries++) {
			if ((await (await kept).page({ person: ann.person }, 1, ctx)).items.length === 0) return;
			await sleep(50);
		}
		assert.fail("the memory about a removed person is still there");
	});
	assert.deepEqual(await textsOf(owner), [SECRET]);
});

it("tells nothing while there is a second owner, who can open every session", async () => {
	const one = await boss([]);
	assert.deepEqual(await known(one), [SECRET]);
	const eve = await person(t, { name: "Eve" }, context);
	await asOwner(async (ctx) => (await ctx.get(AllPeople, {})).setOwner({ person: eve.person, owner: true }, ctx));
	assert.equal(await known(one), null);
	assert.ok(!(await go(one))[0]!.includes(SECRET));
	assert.deepEqual(await textsOf(eve), []);
	assert.deepEqual(t.errors, []);
});
