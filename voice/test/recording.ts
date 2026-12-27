// Copies of the plugin for tests that need one line of the voice part to be otherwise.
import assert from "node:assert/strict";
import { cp, readFile, symlink, writeFile } from "node:fs/promises";
import { basename, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));

/** Puts a copy of the plugin into the new folder `plugin`, with `to` in place of `from` in `voice/<name>`. */
export async function copyPlugin(plugin: string, name: string, from: string, to: string): Promise<void> {
	await cp(ROOT, plugin, {
		recursive: true,
		filter: (path) => !/^(node_modules|\.git|test)$/.test(basename(path)) && !relative(ROOT, path).startsWith(".pi"),
	});
	await symlink(join(ROOT, "node_modules"), join(plugin, "node_modules"));
	const file = join(plugin, "voice", name);
	const code = await readFile(file, "utf8");
	assert.equal(code.split(from).length, 2, `${from} is once in ${name}`);
	await writeFile(file, code.replace(from, to));
}

/** The plugin as it is on a Mac that can't talk live: its button records. The live mode has ./live-browser.test.ts. */
export const recordingPlugin = (plugin: string) =>
	copyPlugin(plugin, "live-server.ts", "listen && (await speechIn", "false && (await speechIn");
