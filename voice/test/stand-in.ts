// A small plugin in the place of Voice, for tests: it takes over from Bots, or gives back, when told to. Written into a
// folder of the test's own: a server refuses a plugin that holds other plugins.
import { mkdir, symlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
export const STAND_IN = "beowulf.voice";
/** What the stand-in's server reads in this process; it stays while the plugin is off. `waitMs`: before it answers a page. */
export type StandIn = { taken: boolean; waitMs: number; tell: Set<(taken: boolean) => void> };
export const standIn: StandIn = { taken: false, waitMs: 0, tell: new Set() };
Object.assign(globalThis, { standIn });

export function take(taken: boolean): void {
	standIn.taken = taken;
	for (const tell of standIn.tell) tell(taken);
}

const CONTRACT = `import { bool, obj, plugin, Server } from "@earendil-works/pi-roam/v1";
export const voicePlugin = plugin("${STAND_IN}");
export const Taken = voicePlugin.remote("taken", {
	version: 1, params: {}, hostAddress: () => Server(), admission: obj({}), state: { taken: bool() }, methods: {},
});
export const Drawn = voicePlugin.registry("drawn", { version: 1 });
export const VoiceElsewhere = plugin("beowulf.bots").registry("voice-elsewhere", { version: 1 });
`;
const SERVER = `import { allow, constant, defineFacet } from "@earendil-works/pi-roam/v1";
import { Taken } from "./contract.ts";
export default defineFacet((host) => {
	host.serve(Taken, (_params, _principal, _admitted, self) => {
		const { standIn } = globalThis;
		const taken = self.writable(standIn.taken);
		const tell = (now) => taken.set(now);
		self.open(
			async () => {
				await new Promise((resolve) => setTimeout(resolve, standIn.waitMs));
				taken.set(standIn.taken);
				standIn.tell.add(tell);
			},
			() => standIn.tell.delete(tell),
		);
		return { taken: self.derive([taken], ([now]) => now) };
	}, { admit: () => constant(allow({})) });
});
`;
const WEB = `import { contribute, defineFacet } from "@earendil-works/pi-roam/v1";
import { useRegistry } from "@earendil-works/pi-roam/v1/web";
import { composerPart } from "@earendil-works/pi-roam/v1/web/transcript";
import { Drawn, Taken, VoiceElsewhere, voicePlugin } from "./contract.ts";
function Microphone({ where }) {
	const drawn = useRegistry(Drawn);
	return drawn === "yes" && where.session !== undefined ? <button data-other-voice="" type="button">Voice</button> : null;
}
export default defineFacet((host, self) => {
	host.serve(Drawn, { compose: (table) => table.at(-1)?.value ?? "no" });
	self.contribute(VoiceElsewhere, "asking");
	contribute(host, voicePlugin.id("tells"), (self) => {
		const told = self.derive([self.get(Taken, {}).taken], ([taken]) => (taken ? "yes" : "no"));
		self.contribute(VoiceElsewhere, told);
		self.contribute(Drawn, told);
	});
	composerPart(self, { slot: "controls", part: voicePlugin.id("microphone"), component: Microphone });
});
`;

/** A plugin that has nothing to do with speech: what turning any plugin off and on does to the page. */
export const BYSTANDER = "beowulf.bystander";
export async function bystanderPlugin(plugin: string): Promise<void> {
	await mkdir(plugin, { recursive: true });
	await symlink(join(ROOT, "node_modules"), join(plugin, "node_modules"));
	const about = { name: BYSTANDER, version: "0.0.1", title: "Bystander", description: "A stand-in for a test." };
	await writeFile(join(plugin, "plugin.json"), JSON.stringify(about));
	await writeFile(join(plugin, "package.json"), JSON.stringify({ name: "bystander", private: true, type: "module" }));
	const web = 'import { defineFacet } from "@earendil-works/pi-roam/v1";\nexport default defineFacet(() => {});\n';
	await writeFile(join(plugin, "web.tsx"), web);
}

/** Puts it into the new folder `plugin`. */
export async function standInPlugin(plugin: string): Promise<void> {
	await mkdir(plugin, { recursive: true });
	await symlink(join(ROOT, "node_modules"), join(plugin, "node_modules"));
	const about = { name: STAND_IN, version: "0.0.1", title: "Voice", description: "A stand-in for a test." };
	const files = {
		"plugin.json": JSON.stringify(about),
		"package.json": JSON.stringify({ name: "voice-stand-in", private: true, type: "module" }),
		"contract.ts": CONTRACT,
		"server.ts": SERVER,
		"web.tsx": WEB,
	};
	for (const [name, text] of Object.entries(files)) await writeFile(join(plugin, name), text);
}
