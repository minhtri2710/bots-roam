// What a yes to an update doesn't allow: in each of these a person is asked as always, or nothing is installed.
import assert from "node:assert/strict";
import { after, before, it } from "node:test";
import { BACKGROUND_CONTEXT as context, type RequestId, type SessionId, uuidv7 } from "@earendil-works/pi-roam/v1";
import { callAnswer, type PagePerson, person } from "@earendil-works/pi-roam/v1/testing";
import { followMatters } from "../../looks/matters.ts";
import { LEAVE_MS, PluginUpdates, type Updates } from "../contract.ts";
import {
	asked,
	asks,
	asServer,
	boss,
	type Call,
	calls,
	cardOr,
	close,
	commit,
	fileOf,
	go,
	installed,
	merge,
	NO,
	open,
	pause,
	type Repository,
	respond,
	restart,
	runs,
	runtime,
	seen,
	transcript,
	UPDATE,
	updates,
	world,
	YES,
} from "./world.node.ts";

before(open);
after(close);

type Asked = { plugin: Repository; tested: string; session: SessionId; question: RequestId };
/** A coordinator that asked about an update of a plugin; `then`: what it does once it is answered. */
async function question(
	then: (plugin: Repository) => string[] = (plugin) => [updates(plugin), "Done."],
): Promise<Asked> {
	const plugin = await installed();
	const tested = await commit(plugin, { "more.txt": "new" });
	const session = await boss(asks(plugin, tested), "Asked.", ...then(plugin));
	await go(session);
	return { plugin, tested, session, question: await asked(session) };
}
/** As the gate of `session` and the tool it lets pass ask the server. */
const asWorker = <A>(session: SessionId, act: (ctx: Call) => Promise<A>): Promise<A> =>
	world.t.host.root(act as never, context, { principal: { kind: "worker", session } });
const allows = (session: SessionId, { source }: Repository, call = uuidv7() as string) =>
	asWorker(session, async (ctx) => (await ctx.get(PluginUpdates, {})).allows({ source, call }, ctx));
const run = (session: SessionId, { source }: Repository, request: RequestId, call: string) =>
	asWorker(session, async (ctx) => (await ctx.get(PluginUpdates, {})).run({ request, source, call }, ctx));
/** One whose yes counts, with its plugin merged; the session itself makes no call. */
async function agreed(who?: PagePerson): Promise<Asked & { merged: string }> {
	const one = await question(() => ["Done."]);
	const merged = merge(one.plugin, one.tested);
	await respond(one.question, { choice: YES }, who);
	return { ...one, merged };
}

it("asks as always after any answer but the plain yes", async () => {
	for (const answer of [{ choice: NO }, { text: YES }, { choice: YES, text: "But not today." }]) {
		const { plugin, tested, session, question: request } = await question();
		merge(plugin, tested);
		await respond(request, answer);
		assert.equal(await cardOr(session), UPDATE, JSON.stringify(answer));
		assert.equal(await runs(plugin), plugin.first);
	}
	const { plugin, tested, session, question: request } = await question();
	merge(plugin, tested);
	assert.equal(await allows(session, plugin), null, "unanswered");
	await respond(request, null);
	assert.equal(await allows(session, plugin), null, "dismissed");
});

it("asks as always when main has other files than a person agreed to", async () => {
	const { plugin, tested, session, question: request } = await question();
	merge(plugin, tested);
	merge(plugin, await commit(plugin, { "other.txt": "nobody saw this" }));
	await respond(request, { choice: YES });
	assert.equal(await cardOr(session), UPDATE);
	assert.equal(await runs(plugin), plugin.first);
});

it("asks as always for the second update, another source, another tool and no source", async () => {
	const second = await question((plugin) => [updates(plugin), updates(plugin), "Done."]);
	const merged = merge(second.plugin, second.tested);
	await respond(second.question, { choice: YES });
	assert.equal(await cardOr(second.session), UPDATE);
	assert.equal(await runs(second.plugin), merged, "the first ran");

	const elsewhere = await installed();
	merge(elsewhere, await commit(elsewhere, { "more.txt": "new" }));
	for (const [tool, then] of [
		[UPDATE, () => [updates(elsewhere), "Done."]],
		["pi__control__plugins__remove", ({ source }) => [calls("pi__control__plugins__remove", { source }), "Done."]],
		[UPDATE, () => [calls(UPDATE, {}), "Done."]],
	] as [string, (plugin: Repository) => string[]][]) {
		const one = await question(then);
		merge(one.plugin, one.tested);
		await respond(one.question, { choice: YES });
		assert.equal(await cardOr(one.session), tool, String(then));
		assert.equal(await runs(one.plugin), one.plugin.first);
	}
	assert.equal(await runs(elsewhere), elsewhere.first);
});

it("asks as always when a subagent of the session makes the update", async () => {
	const plugin = await installed();
	const tested = await commit(plugin, { "more.txt": "new" });
	// The two go through the script each by itself, and a subagent has no ask_person.
	const both = (ask: string, update: string) => callAnswer("codemode", { code: `try { ${ask} } catch { ${update} }` });
	const codeOf = (call: string) => (JSON.parse(call.slice(call.indexOf("{"))) as { code: string }).code;
	const session = await boss(
		both(codeOf(asks(plugin, tested)), codeOf(updates(plugin))),
		"Asked.",
		calls("pi__subagents__tools__spawn", { name: "helper", task: "Go.", wait: true }),
		"Done.",
	);
	await go(session);
	const request = await asked(session);
	merge(plugin, tested);
	await respond(request, { choice: YES });
	assert.equal(await cardOr(session), UPDATE);
	assert.equal(await runs(plugin), plugin.first);
	assert.equal(await allows(session, plugin), request, "the yes counted all the time");
});

it("counts for the session that asked alone, and not past its time", async (test) => {
	const { plugin, session, question: request, merged } = await agreed();
	const other = await boss("Done.");
	assert.equal(await allows(other, plugin), null, "another coordinator's session");
	const now = Date.now;
	test.after(() => {
		Date.now = now;
	});
	Date.now = () => now() + LEAVE_MS + 1_000;
	assert.equal(await allows(session, plugin), null, "too late");
	Date.now = now;
	const call = uuidv7();
	assert.equal(await allows(session, plugin, call), request);
	await assert.rejects(run(other, plugin, request, call), /another call's/);
	assert.equal((await run(session, plugin, request, call)).kind, "changed");
	assert.equal(await runs(plugin), merged);
});

it("counts only from who may update plugins", async () => {
	const editor = await person(world.t, { name: "Eve", in: [world.pi] }, context);
	const { plugin, session } = await agreed(editor);
	assert.equal(await allows(session, plugin), null);
});

it("lets one of two calls at once have it, and keeps that over a restart", async () => {
	const { plugin, session, question: request, merged } = await agreed();
	const [one, two] = [uuidv7() as string, uuidv7() as string];
	const both = await Promise.all([allows(session, plugin, one), allows(session, plugin, two)]);
	assert.deepEqual(
		both.filter((it) => it !== null),
		[request],
		"one of them",
	);
	const [has, hasNot] = both[0] === null ? [two, one] : [one, two];
	await restart();
	assert.equal(await allows(session, plugin, hasNot), null);
	await assert.rejects(run(session, plugin, request, hasNot), /another call's/);
	assert.equal(await allows(session, plugin, has), request, "the call it was kept for asks again");
	const ran = await Promise.allSettled([run(session, plugin, request, has), run(session, plugin, request, has)]);
	assert.deepEqual(ran.map(({ status }) => status).sort(), ["fulfilled", "rejected"]);
	assert.equal(await runs(plugin), merged);
	await restart();
	assert.equal(await allows(session, plugin, has), null);
	await assert.rejects(run(session, plugin, request, has), /used already/);
});

it("installs nothing else when main moves between the yes, the check and the update", async (test) => {
	const late = await agreed();
	const call = uuidv7();
	assert.equal(await allows(late.session, late.plugin, call), late.question);
	merge(late.plugin, await commit(late.plugin, { "other.txt": "nobody saw this" }));
	assert.equal((await run(late.session, late.plugin, late.question, call)).kind, "failed");
	assert.equal(await runs(late.plugin), late.plugin.first);

	// Later still: after the files were compared, right before they are installed.
	const { sources } = await runtime();
	const { submit } = sources;
	const last = await agreed();
	test.after(() => {
		sources.submit = submit;
	});
	let moved = "";
	sources.submit = async (...args) => {
		moved = merge(last.plugin, await commit(last.plugin, { "other.txt": "nobody saw this" }));
		return submit.apply(sources, args);
	};
	const then = uuidv7();
	assert.equal(await allows(last.session, last.plugin, then), last.question);
	assert.equal((await run(last.session, last.plugin, last.question, then)).kind, "changed");
	assert.notEqual(moved, "");
	assert.equal(await runs(last.plugin), last.merged);
});

it("doesn't count while the coordinator is paused", async () => {
	const { plugin, session, question: request } = await agreed();
	const call = uuidv7();
	assert.equal(await allows(session, plugin, call), request);
	await pause(session);
	assert.equal(await allows(session, plugin, call), null);
	assert.equal((await run(session, plugin, request, call)).kind, "failed");
	assert.equal(await runs(plugin), plugin.first);
});

const askOf = (session: SessionId, plugins: { source: string; commit: string }[], choices = [YES, NO], yes = YES) =>
	asWorker(session, async (ctx) =>
		(await ctx.get(PluginUpdates, {})).ask(
			{ matter: uuidv7(), what: "May I?", why: "It waits.", choices, updates: { yes, plugins } },
			ctx,
		),
	);

it("uses no other yes than the one it was let pass with", async () => {
	const { plugin, tested, session, question: first } = await agreed();
	const call = uuidv7();
	assert.equal(await allows(session, plugin, call), first);
	await askOf(session, [{ source: plugin.source, commit: tested }]);
	const second = await asked(session);
	await respond(second, { choice: YES });
	assert.equal((await run(session, plugin, first, call)).kind, "failed");
	assert.equal(await runs(plugin), plugin.first);
	assert.equal(await allows(session, plugin), second);
});

it("says which plugins an update adds and drops", async () => {
	const plugin = await installed();
	const text = await fileOf(plugin, "plugin.json");
	const renamed = text.replace(`acme.${plugin.name}`, `acme.${plugin.name}new`);
	const to = await commit(plugin, { "plugin.json": renamed });
	const session = await boss(asks(plugin, to), "Asked.");
	await go(session);
	const { input } = await seen(await asked(session));
	const [one] = (input as Updates).updates;
	assert.deepEqual([one!.adds, one!.drops], [[`acme.${plugin.name}new`], [`acme.${plugin.name}`]]);
});

it("takes a newer question's place, and refuses one that names what it can't check", async () => {
	const { plugin, tested, session } = await agreed();
	const ask = (...args: Parameters<typeof askOf> extends [unknown, ...infer R] ? R : never) => askOf(session, ...args);
	const { source } = plugin;
	const named = [{ source, commit: tested }];
	await assert.rejects(ask([{ source, commit: "0".repeat(40) }]), /can't be fetched/);
	await assert.rejects(ask([{ source, commit: plugin.first }]), /already/);
	await assert.rejects(ask([{ source: "git:github.com/acme/none", commit: tested }]), /can't be allowed in advance/);
	await assert.rejects(ask([...named, ...named]), /once/);
	await assert.rejects(ask(named, [NO]), /one of the choices/);
	await assert.rejects(ask(named, [YES, `${YES} `]), /differ plainly/);
	await assert.rejects(ask(named, [YES, `${NO}\u200b`]), /differ plainly/);
	await assert.rejects(ask(named, [YES, "Stop” or “Go"]), /without quotes/);
	await assert.rejects(ask(named, [YES, `${NO}.`, NO]), /differ plainly/);
	await assert.rejects(ask(named, [YES, NO, NO.replace("e", "\u0435")]), /one script/);
	// Past the choices: what is refused is the commit alone.
	for (const pair of [
		["✅", "❌"],
		["Update to 1.10", "Update to 11.0"],
		["Обновить Bots", "Нет"],
		["Gộp và cập nhật", "Để sau"],
	])
		await assert.rejects(ask([{ source, commit: plugin.first }], pair, pair[0]), /already/);
	assert.notEqual(await allows(session, plugin), null, "refused ones change nothing");
	assert.deepEqual(await ask(named), { state: "asked" });
	assert.equal(await allows(session, plugin), null, "the newer one isn't answered");
});

it("tells the coordinator the answer", async () => {
	const { session } = await agreed();
	await asServer((ctx) => followMatters(ctx));
	for (let tries = 0; !(await transcript(session)).includes("Your person answered in the Inbox"); tries++) {
		assert.ok(tries < 100);
		await new Promise((done) => setTimeout(done, 50));
	}
});
