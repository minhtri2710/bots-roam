// A server killed while the live mode is on leaves no helper behind.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";

const SERVER = `
import { release } from "node:os";
import { LiveHelper } from "./voice/live-helper.ts";
import { runHere, Speech } from "./voice/speech.ts";
const speech = new Speech({ platform: "darwin", release: release(), run: runHere }, process.env.FOLDER);
const helper = new LiveHelper(await speech.liveHelper("en"), "en", () => {}, () => {});
await helper.started();
console.log(helper.pid);
setInterval(() => helper.hear(new Uint8Array(3200)), 100);
`;
const runs = (pid: number) => {
	try {
		process.kill(pid, 0);
		return true;
	} catch {
		return false;
	}
};

it("ends with a server that is killed", { skip: process.platform !== "darwin" && "needs macOS" }, async () => {
	const folder = await mkdtemp(join(tmpdir(), "bots-live-crash-"));
	const server = spawn(process.execPath, ["--input-type=module", "-e", SERVER], {
		cwd: new URL("../../", import.meta.url),
		env: { ...process.env, FOLDER: folder },
		stdio: ["ignore", "pipe", "inherit"],
	});
	const exited = once(server, "exit");
	let helper = 0;
	try {
		const first = await Promise.race([once(server.stdout, "data"), exited.then(() => assert.fail("no server"))]);
		helper = Number(String(first[0]));
		assert.ok(runs(helper));
		server.kill("SIGKILL");
		await exited;
		for (let tries = 0; runs(helper) && tries < 60; tries++) await sleep(50);
		assert.equal(runs(helper), false);
	} finally {
		server.kill("SIGKILL");
		if (helper > 0 && runs(helper)) process.kill(helper, "SIGKILL");
		await rm(folder, { recursive: true, force: true });
	}
});
