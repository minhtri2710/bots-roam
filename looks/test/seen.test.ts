// What a look makes of what git and gh said, and which hours are quiet.
import assert from "node:assert/strict";
import { it } from "node:test";
import type { EpochMs, WorkspaceId } from "@earendil-works/pi-roam/v1";
import { FIRST_SETTINGS } from "../../contract.ts";
import { isQuiet } from "../look.ts";
import { githubRepo } from "../run.ts";
import { githubSeen, partAfter, REFS_MAX, refsSeen } from "../seen.ts";
import { newsText } from "../text.ts";

it("finds the repository on github.com, and takes no other host for it", () => {
	const of = (...urls: string[]) => githubRepo(urls.map((url, at) => `r${at}\t${url} (fetch)`).join("\n"));
	for (const url of [
		"git@github.com:acme/shop.git",
		"https://github.com/acme/shop",
		"https://kim:secret@github.com/acme/shop.git/",
		"ssh://git@ssh.github.com:443/acme/shop.git",
		"git@github-work:acme/shop.git",
	])
		assert.equal(of(url), "acme/shop", url);
	for (const url of [
		"https://github.evil.com/acme/shop",
		"https://evilgithub.com/acme/shop",
		"https://github/acme/shop",
		"https://github.com@evil.com/acme/shop",
		"git@github.com:--repo=x/shop",
		"git@github.com:acme/..",
		"git@github.com:acme/shop/more",
		"/srv/github/acme/shop",
		"../github/shop",
	])
		assert.equal(of(url), null, url);
	assert.equal(
		githubRepo("origin\tgit@github.com:me/shop (fetch)\nupstream\tgit@github.com:acme/shop (fetch)"),
		"acme/shop",
	);
	assert.equal(githubRepo(""), null);
});

it("takes an old run or pull request that comes back into the list for no news", () => {
	const runs = (...ids: number[]) =>
		ids.map((id) => ({ databaseId: id, attempt: 1, conclusion: "failure", event: "push", headBranch: "main" }));
	const seen = (...ids: number[]) => ({
		part: "github",
		seen: githubSeen("acme/shop", { branch: "main", pulls: [], own: [], reviews: [], runs: runs(...ids) }),
	});
	const first = partAfter(undefined, seen(9, 8), 1 as EpochMs, false);
	assert.deepEqual(first.held, []);
	const next = partAfter(first, seen(10, 9, 7), 2 as EpochMs, false);
	assert.deepEqual(
		next.held.map(({ item }) => item),
		["run:10"],
	);
	assert.throws(() =>
		githubSeen("a/b", { branch: "", pulls: [{ number: "1/../x" }], own: [], reviews: [], runs: [] }),
	);
});

it("keeps a failed run it still has to tell when newer ones push it out of the list, and drops one run again since", () => {
	const seen = (...runs: [number, string][]) => {
		const rows = runs.map(([databaseId, conclusion]) => ({
			...{ databaseId, conclusion, attempt: 1, event: "push", headBranch: "main" },
		}));
		return {
			part: "github",
			seen: githubSeen("a/b", { branch: "main", pulls: [], own: [], reviews: [], runs: rows }),
		};
	};
	const after = (before: ReturnType<typeof partAfter> | undefined, ...runs: [number, string][]) =>
		partAfter(before, seen(...runs), 1 as EpochMs, false);
	const heldIn = ({ held }: ReturnType<typeof partAfter>) => held.map(({ item }) => item);
	const failed = after(after(undefined, [8, "success"]), [9, "failure"], [8, "success"]);
	const out = after(failed, [11, "success"], [10, "success"]);
	assert.deepEqual(heldIn(out), ["run:9"]);
	assert.deepEqual(
		heldIn(after(out, [11, "success"], [10, "success"], [9, "failure"])),
		["run:9"],
		"back in the list",
	);
	assert.deepEqual(heldIn(after(out, [11, "success"], [10, "success"], [9, "success"])), [], "it works now");
	assert.deepEqual(heldIn(after(failed, [10, "success"], [8, "success"])), [], "deleted");
});

it("keeps what is held in one order from look to look, the newest first, and drops the oldest above the limit", () => {
	const seen = (count: number) =>
		refsSeen(Array.from({ length: count }, (_one, at) => `a refs/heads/b${at}`).join("\n"));
	const branches = (from: number, to: number) => Array.from({ length: to - from }, (_one, at) => `b${from + at}`);
	let part = partAfter(undefined, { part: "git", seen: [] }, 0 as EpochMs, false);
	const look = (count: number) => {
		part = partAfter(part, { part: "git", seen: seen(count) }, 1 as EpochMs, false);
		return part.held.map(({ text }) => text);
	};
	assert.deepEqual(look(20), branches(0, 20));
	assert.deepEqual(look(20), branches(0, 20), "nothing new");
	for (const _again of [1, 2]) assert.deepEqual(look(23), [...branches(20, 23), ...branches(0, 20)]);
	const summary = newsText([{ project: "p" as WorkspaceId, name: "Shop", changes: part.held }]);
	assert.match(summary, /new or moved: "b20", "b21", "b22", "b0", .*"b11", and 8 more/);
	for (const _again of [1, 2, 3])
		assert.deepEqual(look(104), [...branches(23, 104), ...branches(20, 23), ...branches(0, 16)]);
});

it("reads branches and tags, and says so when there are too many", () => {
	const seen = refsSeen(
		"a1 refs/heads/main\nb2 refs/remotes/origin/HEAD\nb2 refs/remotes/origin/main\nc3 refs/tags/v1\n",
	);
	assert.deepEqual(
		seen.map(({ says }) => says?.text),
		["main", "origin/main", "v1"],
	);
	assert.throws(
		() => refsSeen(Array.from({ length: REFS_MAX + 1 }, (_one, at) => `a refs/heads/${at}`).join("\n")),
		/more than/,
	);
});

it("knows the quiet hours, also over midnight", () => {
	const at = (hour: number, quietFrom: number, quietTo: number) =>
		isQuiet(new Date(2026, 0, 5, hour, 30).getTime(), { ...FIRST_SETTINGS.looks, quietFrom, quietTo });
	assert.deepEqual(
		[21, 22, 3, 7].map((hour) => at(hour, 22, 7)),
		[false, true, true, false],
	);
	assert.deepEqual(
		[8, 9, 16, 17].map((hour) => at(hour, 9, 17)),
		[false, true, true, false],
	);
	assert.equal(at(5, 5, 5), false);
});
