// The first press on Talk on a device, in a real browser.
import assert from "node:assert/strict";
import type { openPage } from "@earendil-works/pi-roam/v1/testing";

/** It says where the recording goes, and records only after "Start talking". */
export async function firstTalk(b: Awaited<ReturnType<typeof openPage>>["browser"], talk: string): Promise<void> {
	const phase = `document.querySelector(${JSON.stringify(talk)}).dataset.talk`;
	await b.click(talk);
	await b.wait("document.querySelector('[data-voice-details] button') !== null");
	assert.equal(await b.evaluate(phase), "idle");
	await b.click("[data-voice-details] button");
	await b.wait(`${phase} === "recording"`);
	await b.click('button[aria-label="Discard"]');
	await b.wait(`${phase} === "idle"`);
}
