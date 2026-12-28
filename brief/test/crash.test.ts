// A real server killed (SIGKILL) while it sends a brief, and another one started on what it left: the brief is there once.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, readFile, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	type PiRoamPrincipal,
	type SessionId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { AgentConversation } from "@earendil-works/pi-roam/v1/sessions";
import { testServer } from "@earendil-works/pi-roam/v1/testing";
import type { CoordinatorId } from "../../contract.ts";
import { rowNow } from "../../dream/places.ts";
import { giveBriefs } from "../brief.ts";
import { BriefEntry } from "../contract.ts";
import { storedOf } from "../store.ts";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const CRASH = fileURLToPath(new URL("crash.node.ts", import.meta.url));

for (const when of ["before", "0", "1", "3", "8", "after"])
	it(`gives it once when the server is killed ${/\d/.test(when) ? `${when} ms into` : when} the sending`, async (test) => {
		const folder = await realpath(await mkdtemp(join(tmpdir(), "bots-crash-")));
		test.after(() => rm(folder, { recursive: true, force: true }));
		const file = join(folder, "made.json");
		const env = { ...process.env, TMPDIR: folder };
		const child = spawn(process.execPath, [CRASH, file, when], { env, stdio: ["ignore", "ignore", "inherit"] });
		assert.deepEqual(await once(child, "exit"), [null, "SIGKILL"]);
		const made = JSON.parse(await readFile(file, "utf8")) as {
			dataDir: string;
			coordinator: CoordinatorId;
			session: SessionId;
			now: number;
			pending: { until: number } | null;
		};
		assert.equal(made.pending?.until, made.now, "the kill didn't fall on the sending");

		const t = await testServer({ plugins: [ROOT], dataDir: made.dataDir }, context);
		test.after(() => t.close(context));
		const asServer = <A>(act: (ctx: Ctx<PiRoamPrincipal>) => Promise<A>) => t.host.root(act, context);
		const stored = () => asServer((ctx) => storedOf(made.coordinator, ctx));
		// By its own loop.
		for (let tries = 0; tries < 400 && (await stored())!.last === null; tries++) await sleep(50);
		await asServer((ctx) => giveBriefs(Date.now(), t.host, ctx));
		const { last, pending, broken } = (await stored())!;
		assert.deepEqual([pending, broken], [null, ""]);
		// The one written before the kill counts as given then; one that wasn't is made anew.
		if (when === "before") assert.ok(last! > made.now);
		if (when === "after") assert.equal(last, made.now);
		const entries = await asServer(async (ctx) => {
			const conversation = (await rowNow(made.session, ctx))!.summary!.main;
			const held = withTicks(await ctx.get(AgentConversation, { session: made.session, conversation }), "read")!;
			return (await held.entries({ order: "ascending", limit: 100 } as never, ctx)).items;
		});
		assert.equal((entries as { kind: string }[]).filter(({ kind }) => kind === BriefEntry.kind).length, 1);
		test.diagnostic(`${when}: ${last === made.now ? "it was written before the kill" : "made anew"}`);
	});
