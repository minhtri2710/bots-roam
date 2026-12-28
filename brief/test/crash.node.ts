// A server of its own process that is killed while it sends a brief: `node crash.node.ts <file> <when>`. `when`: `before` it
// asks the session's worker, `after` the worker wrote it, or so many milliseconds after it asked. What it made is in `file`.
import { writeFileSync } from "node:fs";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	type EpochMs,
	type PiRoamPrincipal,
	Question,
	sessionOf,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { makeThing, makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { agentAsks, owner as machineOwner, testServer } from "@earendil-works/pi-roam/v1/testing";
import { CoordinatorKind } from "../../contract.ts";
import { giveBriefs, type Server } from "../brief.ts";
import { BriefWork } from "../contract.ts";
import { BriefStore, storedOf } from "../store.ts";
import { dayAt } from "../time.ts";

const [file, when] = process.argv.slice(2) as [string, string];
const ZONE = "Asia/Ho_Chi_Minh";
const t = await testServer({ plugins: [fileURLToPath(new URL("../../", import.meta.url))], idleMs: 60_000 }, context);
const { person } = await machineOwner(t, context);
const by = { kind: "person", person } as const;
const asServer = <A>(act: (ctx: Ctx<PiRoamPrincipal>) => Promise<A>) => t.host.root(act, context);
const { coordinator, session } = await asServer(async (ctx) => {
	const things = await ctx.get(Things, {});
	const pi = await things.pi({}, ctx);
	const coordinator = (await makeThing(things, CoordinatorKind, { workspace: pi, name: "Goat", input: {}, by }, ctx))
		.thing;
	const at = { workspace: pi, name: "Goat's", input: {}, by };
	const session = sessionOf((await makeWorkspace(things, SessionWorkspace, at, ctx)).workspace);
	const held = await ctx.get(CoordinatorKind.contract, { workspace: pi, thing: coordinator });
	await withTicks(held, "edit")!.takeOn({ session }, ctx);
	return { coordinator, session };
});
await agentAsks(t.host, session, Question, { input: { question: "Which cart?" }, why: "It has to know." }, context);
// Its worker runs, so that what follows is the sending alone.
await asServer(async (ctx) => (await ctx.get(BriefWork, { session })).has({ id: "none" }, ctx));

const now = Date.now() as EpochMs;
const made = { dataDir: t.dataDir, coordinator, session, now };
const die = () => process.kill(process.pid, "SIGKILL");
/** The server, but killed around its one call that sends: the one made once the brief is stored as pending. */
const host: Server = {
	root: async (act, of, options) => {
		if (options !== undefined) return t.host.root(act, of, options);
		const { pending } = (await asServer((ctx) => storedOf(coordinator, ctx)))!;
		if (pending === null) return t.host.root(act, of);
		writeFileSync(file, JSON.stringify({ ...made, pending }));
		if (when === "before") die();
		const sent = t.host.root(act, of);
		await (when === "after" ? sent : sleep(Number(when)));
		die();
		return sent;
	},
};
await asServer(async (ctx) => {
	const day = dayAt(now - 86_400_000, ZONE);
	const row = { coordinator, person, on: true, minute: 0, zone: ZONE, language: "vi", day } as const;
	const rest = { since: (now - 86_400_000) as EpochMs, last: null, broken: "", pending: null };
	await (await ctx.get(BriefStore, {})).put({ ...row, ...rest }, ctx);
	await giveBriefs(now, host, ctx);
});
throw new Error("it was not killed");
