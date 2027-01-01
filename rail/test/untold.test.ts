import assert from "node:assert/strict";
import { it } from "node:test";
import type { WorkspaceId } from "@earendil-works/pi-roam/v1";
import { untoldOf } from "../untold.ts";

const [shop, atlas] = ["shop", "atlas"] as unknown as [WorkspaceId, WorkspaceId];

it("holds back who needs the reader only where a row tells of it, also while the rail is read", () => {
	const one = { needs: [shop], working: [shop, atlas] };
	const told = (isRead: boolean, ...telling: WorkspaceId[]) => [
		...untoldOf({ ...one, isRead, tells: (project) => telling.includes(project) }),
	];
	assert.deepEqual(told(false), [shop]);
	assert.deepEqual(told(true), [shop, atlas]);
	assert.deepEqual(told(true, shop), [atlas]);
	assert.deepEqual(told(true, shop, atlas), []);
});
