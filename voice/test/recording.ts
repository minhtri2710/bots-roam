// The plugin as it is on a Mac that can't talk live: its button records. The live mode has ./live-browser.test.ts.
import assert from "node:assert/strict";
import { cp, readFile, symlink, writeFile } from "node:fs/promises";
import { basename, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));

/** Puts a copy of the plugin, where the live mode can't be had, into the new folder `plugin`. */
export async function recordingPlugin(plugin: string): Promise<void> {
	await cp(ROOT, plugin, {
		recursive: true,
		filter: (path) => !/^(node_modules|\.git|test)$/.test(basename(path)) && !relative(ROOT, path).startsWith(".pi"),
	});
	await symlink(join(ROOT, "node_modules"), join(plugin, "node_modules"));
	const file = join(plugin, "voice", "live-server.ts");
	const code = await readFile(file, "utf8");
	const none = code.replace("listen && (await speechIn", "false && (await speechIn");
	assert.notEqual(none, code);
	await writeFile(file, none);
}
