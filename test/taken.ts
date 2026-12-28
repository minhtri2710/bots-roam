// A plugin that comes before this one and gives extensions of its own the names this one's could have.
import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

/** Its folder, which the test removes. Pi leaves out the second extension of a name. */
export async function takenNames(...names: string[]): Promise<string> {
	const folder = await mkdtemp(join(tmpdir(), "aaa-names-"));
	const about = { name: "acme.names", version: "1.0.0", title: "Names", description: "For a test." };
	await writeFile(join(folder, "plugin.json"), JSON.stringify(about));
	await writeFile(
		join(folder, "worker.ts"),
		`import { contribute, defineFacet, plugin } from "@earendil-works/pi-roam/v1";
import { defineExtension } from "@earendil-works/pi-roam/v1/worker";
import { HarnessPlugins } from "@earendil-works/pi-roam/v1/worker/harness";
export default defineFacet((host) => {
	contribute(host, plugin("acme.names").id("agent"), (part) => {
		part.contribute(HarnessPlugins, ${JSON.stringify(names)}.map((name) => defineExtension({ name })));
	});
});
`,
	);
	return folder;
}
