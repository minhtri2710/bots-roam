// Bots' voice at a coordinator's own message box while another plugin takes speech over and gives it back: what is recorded
// or read aloud at that moment ends, and nothing is read meanwhile. The microphone and `Voice`'s answers are stand-ins.
import assert from "node:assert/strict";
import { it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	contribute,
	defineFacet,
	type EpochMs,
	plugin,
	type SessionId,
	until,
	Workspace,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { type ComponentPage, componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { usePageSlot } from "@earendil-works/pi-roam/v1/web";
import { SessionFrame } from "@earendil-works/pi-roam/v1/web/coding";
import { waitFor } from "@testing-library/dom";
import { useEffect } from "react";
import { newCoordinator, newSession } from "../../test/world.node.ts";
import { type Elsewhere, VoiceElsewhere } from "../aside.ts";
import { Voice, type VoiceState } from "../contract.ts";
import { LiveVoice } from "../live-contract.ts";
import { Told } from "../voice.tsx";
import { RATE, wavOf } from "../wav.ts";

const READY: VoiceState = {
	...{ language: "vi", listen: "ready", speak: "ready", detail: "", canDownload: false, hex: false },
};
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
/** A wait on a page has no deadline of its own: with one, what isn't so is named by its case. */
const SOON = { timeout: 5_000 };
const voices = () => document.querySelectorAll("[data-voice]").length;

/** The reader was told before who hears them. */
function Tell() {
	const [, setTold] = usePageSlot(Told);
	useEffect(() => setTold("macos"), [setTold]);
	return null;
}

type Opened = ComponentPage & {
	session: SessionId;
	/** What the other plugin tells. */
	tell: (now: Elsewhere) => void;
	/** The methods of `Voice` the page called. */
	calls: string[];
	/** What the page did with sound. */
	played: string[];
	tracks: MediaStreamTrack[];
};

async function opened(): Promise<Opened> {
	const [calls, played, tracks]: [string[], string[], MediaStreamTrack[]] = [[], [], []];
	let tell: Opened["tell"] | undefined;
	const facet = defineFacet((host) =>
		contribute(host, plugin("beowulf.voice").id("tells"), (self) => {
			const now = self.writable<Elsewhere>("no");
			self.contribute(VoiceElsewhere, now);
			tell = (next) => now.set(next);
		}),
	);
	const page = await componentPage({ facets: [{ name: "beowulf.voice", facet }] });
	const session = await newSession(page.team, "Goat");
	await newCoordinator(page.team, "Goat", [session]);
	const answer = (method: string, value: unknown) => async () => {
		calls.push(method);
		return value;
	};
	const methods: Readonly<Record<PropertyKey, unknown>> = {
		check: answer("check", READY),
		transcribe: answer("transcribe", { text: "Chào Goat", hexFailed: false }),
		speak: answer("speak", wavOf(new Float32Array(RATE * 60))),
	};
	const hold = page.host.hold.bind(page.host) as (...args: unknown[]) => object;
	Object.assign(page.host, {
		hold: (Type: { name: string }, ...more: unknown[]) => {
			const own =
				Type.name === Voice.name ? methods : Type.name === LiveVoice.name ? { can: async () => false } : {};
			return new Proxy(hold(Type, ...more), {
				get: (target, name) => (own as typeof methods)[name] ?? Reflect.get(target, name, target),
			});
		},
	});
	const put = (target: object, name: string, value: unknown) =>
		Object.defineProperty(target, name, { value, configurable: true, writable: true });
	put(navigator.mediaDevices, "getUserMedia", async () => {
		const { stream } = new AudioContext().createMediaStreamDestination();
		tracks.push(...stream.getTracks());
		return stream;
	});
	put(HTMLMediaElement.prototype, "play", async () => void played.push("play"));
	put(HTMLMediaElement.prototype, "pause", () => void played.push("pause"));
	const on = { ...page, session, tell: tell!, calls, played, tracks };
	// Before the page shows the session: one that comes later is read aloud.
	await answers(on, 100);
	page.render(<Tell />);
	await page.loaded();
	page.render(<SessionFrame session={session} />);
	await on.screen.findByRole("button", { name: "Talk" });
	await page.loaded();
	return on;
}
/** The session's last answer is of `answeredAt`, and the page knows. */
async function answers(on: Pick<Opened, "things" | "host" | "session" | "loaded">, answeredAt: number) {
	const row = on.session as unknown as WorkspaceId;
	const summary = { run: "idle", busy: 0, answeredAt: answeredAt as EpochMs, main: "1" };
	await on.things.setFacts({ row, kind: SessionWorkspace.name, attention: "none", summary });
	const { activity } = await on.host.get(Workspace, { workspace: row }, context);
	const isIt = (now: { summary?: unknown } | undefined) =>
		(now?.summary as typeof summary | null | undefined)?.answeredAt === answeredAt;
	await until(activity as never, isIt as never, context);
	await on.loaded();
}
const spoken = ({ calls }: Opened) => calls.filter((method) => method === "speak").length;

it("turns the microphone off and writes nothing down when the other plugin takes over during a recording", async () => {
	const on = await opened();
	await on.user.mouse.move(await on.screen.findByRole("button", { name: "Talk" }));
	await Promise.all([on.user.mouse.down(), on.user.mouse.up()]);
	await waitFor(
		() => assert.equal(document.querySelector<HTMLElement>("[data-talk]")?.dataset.talk, "recording"),
		SOON,
	);
	on.tell("yes");
	await waitFor(() => assert.equal(voices(), 0), SOON);
	await waitFor(() => assert.deepEqual([on.tracks.length, on.tracks[0]?.readyState], [1, "ended"]), SOON);
	await sleep(500);
	assert.ok(!on.calls.includes("transcribe"));
	on.tell("no");
	await on.screen.findByRole("button", { name: "Talk" });
	assert.equal(on.tracks.length, 1, "nothing records by itself");
});

for (const told of ["yes", "asking"] as const)
	it(`stops the answer it reads, and reads none, while the other plugin says "${told}"`, async () => {
		const on = await opened();
		await on.user.click(document.body);
		await answers(on, 200);
		await waitFor(() => assert.deepEqual([spoken(on), on.played.at(-1)], [1, "play"]), SOON);
		on.tell(told);
		await waitFor(() => assert.deepEqual([voices(), on.played.at(-1)], [0, "pause"]), SOON);
		await answers(on, 300);
		await sleep(500);
		assert.equal(spoken(on), 1, "not while the other has it");
		on.tell("no");
		await on.screen.findByRole("button", { name: "Talk" });
		await sleep(500);
		assert.equal(spoken(on), 1, "nor afterwards what came meanwhile");
		await answers(on, 400);
		await waitFor(() => assert.equal(spoken(on), 2), SOON);
	});
