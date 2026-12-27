// The live mode on the server: who may use it, and one helper for each person at a time.
import {
	type Ctx,
	callerKeyOf,
	type FacetHost,
	invalid,
	type PiRoamPrincipal,
	untilAborted,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { callerOfPrincipal, ServerRuntime, SessionAccess } from "@earendil-works/pi-roam/v1/server";
import { settingsAt } from "../dream/places.ts";
import { peopleOnly } from "../src/people.ts";
import { type LIVE_ENDS, LiveVoice, LOST_MS } from "./live-contract.ts";
import { LiveHelper } from "./live-helper.ts";
import { messages } from "./messages.ts";
import { type Speech, VoiceError } from "./speech.ts";
import { HearingStore } from "./store.ts";
import { RATE, RECORDING_SECONDS, wavOf } from "./wav.ts";

/** As many pieces as Hex gets at most. */
const TURN_PIECES = RECORDING_SECONDS * 10;
type End = (typeof LIVE_ENDS)[number];

/** 16-bit sound as a recording for Hex: the last minute of it. */
function recordingOf(pieces: readonly Uint8Array[]): Uint8Array {
	const sound = Buffer.concat(pieces).subarray(-RECORDING_SECONDS * RATE * 2);
	return wavOf(Float32Array.from({ length: sound.length >> 1 }, (_, at) => sound.readInt16LE(at * 2) / 0x8000));
}
const isOver = () => invalid("args", "bots: the live mode is over", { message: messages.message("notWritten") });

export function serveLiveVoice(host: FacetHost<PiRoamPrincipal>, speechIn: (cache: string) => Speech): void {
	/** Ends the mode a person has on now, by who they are. */
	const running = new Map<string, () => void>();
	host.serve(
		LiveVoice,
		({ session }, principal, _admitted, self) => {
			const key = callerKeyOf(callerOfPrincipal(principal));
			const runtime = self.registry(ServerRuntime);
			const words = self.writable({ turn: 0, text: "" });
			const hearing = self.get(HearingStore, {});
			/** This turn's sound and the last one's, for Hex: in memory only, and none unless Hex is chosen. */
			let turn: Uint8Array[] | undefined;
			let last: Uint8Array[] = [];
			const ended = self.writable<End | null>(null);
			let helper: LiveHelper | undefined;
			let begun: symbol | undefined;
			let gone = false;
			let lost: ReturnType<typeof setTimeout> | undefined;
			const end = (why: End | null) => {
				begun = undefined;
				[turn, last] = [undefined, []];
				clearTimeout(lost);
				helper?.end();
				helper = undefined;
				if (running.get(key) === taken) running.delete(key);
				if (gone) return;
				words.set({ turn: 0, text: "" });
				if (why !== null) ended.set(why);
			};
			const taken = () => end("taken");
			const alive = () => {
				clearTimeout(lost);
				lost = setTimeout(() => end("lost"), LOST_MS);
			};
			const now = () => {
				if (helper === undefined) throw isOver();
				alive();
				return helper;
			};
			self.onLive(async (ctx) => {
				try {
					await untilAborted(ctx);
				} finally {
					gone = true;
					end(null);
				}
			});
			const voiceOf = async (root: Ctx<PiRoamPrincipal>) => {
				const { answer } = await root.get(SessionAccess, { session, callerKey: key });
				if (!answer.value?.ticks.includes("read")) throw invalid("args", "bots: there is no such session here");
				return (await settingsAt(session as unknown as WorkspaceId, root)).voice;
			};
			return {
				words: self.derive([words], ([now]) => now),
				ended: self.derive([ended], ([now]) => now),
				can: (_args, ctx) =>
					runtime.value.host.root(async (root) => {
						const { listen, language } = await voiceOf(root);
						return (
							listen && (await speechIn(runtime.value.cacheDir).found("canListen", language)).state === "ready"
						);
					}, ctx),
				begin: ({ names }, ctx) =>
					runtime.value.host.root(async (root) => {
						const { listen, language } = await voiceOf(root);
						if (!listen) throw invalid("args", "bots: voice is off", { message: messages.message("voiceOff") });
						if (gone) throw isOver();
						end(null);
						running.get(key)?.();
						running.set(key, taken);
						ended.set(null);
						const mine = Symbol();
						begun = mine;
						try {
							const file = await speechIn(runtime.value.cacheDir).liveHelper(language);
							if (begun !== mine) throw isOver();
							helper = new LiveHelper(
								file,
								language,
								(text) => words.set(text),
								() => end("failed"),
							);
							alive();
							await helper.started();
							if (begun !== mine) throw isOver();
							if (names.length > 0) helper.names(names);
							if (await hearing.hex({}, root)) turn = [];
							return null;
						} catch (error) {
							if (begun === mine) end("failed");
							if (error instanceof VoiceError)
								throw invalid("args", `bots: ${error.message}`, { message: error.words });
							throw isOver();
						}
					}, ctx),
				hear: async ({ audio }) => {
					now().hear(audio);
					turn?.push(audio);
					if (turn !== undefined && turn.length > TURN_PIECES) turn.shift();
					return null;
				},
				close: () => {
					const closing = now().close();
					if (turn !== undefined) [last, turn] = [turn, []];
					return closing;
				},
				hex: (_args, ctx) =>
					runtime.value.host.root(async (root) => {
						now();
						const { listen, language } = await voiceOf(root);
						const pieces = last;
						last = [];
						if (!listen || pieces.length === 0 || !(await hearing.hex({}, root))) return null;
						const text = await speechIn(runtime.value.cacheDir)
							.transcribeByHex(language, recordingOf(pieces), ctx.abortSignal)
							.catch(() => undefined);
						return text ?? null;
					}, ctx),
				say: ({ text }) => now().say(text),
				quiet: async () => {
					now().quiet();
					return null;
				},
				end: async () => {
					end(null);
					return null;
				},
			};
		},
		peopleOnly,
	);
}
