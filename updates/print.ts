// What a fetched copy of a plugin's repository holds, as one fingerprint: equal for two commits just where every file is.
import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { lstat, readdir } from "node:fs/promises";
import { basename, join, resolve } from "node:path";
import type { Context } from "@earendil-works/pi-roam/v1";
import type { Staged } from "@earendil-works/pi-roam/v1/server";

/** The folder in a copy that has the repository, as Pi names it. */
const REPOSITORY = "package";

/** Where the repository of `staged` lies: Pi tells only where each plugin in it does. */
export function repositoryOf({ copy, plugins }: Pick<Staged, "copy" | "plugins">): string {
	const tops = new Set(plugins.map(({ path, dir }) => resolve(dir, ...path.split("/").map((part) => part && ".."))));
	const [top, ...others] = tops;
	// Somewhere else it would be a part of the files alone.
	if (copy === undefined || top === undefined || others.length > 0 || basename(top) !== REPOSITORY)
		throw new Error("the fetched copy isn't where Pi keeps one");
	if (basename(resolve(top, "..")) !== copy) throw new Error("the fetched copy isn't where Pi keeps one");
	return top;
}

async function hashOf(path: string, context: Context): Promise<string> {
	const hash = createHash("sha256");
	for await (const chunk of createReadStream(path, { signal: context.abortSignal ?? undefined })) hash.update(chunk);
	return hash.digest("hex");
}

/** Of every file below `top`: its path, whether it can be run, and what is in it. A folder counts too: a submodule is an empty one. */
export async function printOf(top: string, context: Context): Promise<string> {
	const files: [path: string, runs: boolean, hash: string][] = [];
	const walk = async (folder: string) => {
		for (const entry of await readdir(join(top, folder), { withFileTypes: true })) {
			context.abortSignal?.throwIfAborted();
			const path = folder === "" ? entry.name : `${folder}/${entry.name}`;
			if (entry.isDirectory()) {
				files.push([`${path}/`, false, ""]);
				await walk(path);
			} else if (entry.isFile())
				files.push([
					path,
					((await lstat(join(top, path))).mode & 0o100) !== 0,
					await hashOf(join(top, path), context),
				]);
			else throw new Error(`${path} is a link or a special file`);
		}
	};
	await walk("");
	files.sort(([a], [b]) => (a < b ? -1 : 1));
	return createHash("sha256").update(JSON.stringify(files)).digest("hex");
}
