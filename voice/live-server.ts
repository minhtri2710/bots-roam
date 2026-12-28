// The live mode on the server: who may use it, and one helper for each person at a time.
import {
	BACKGROUND_CONTEXT,
	type Ctx,
	callerKeyOf,
	type FacetHost,
	invalid,
	type PiRoamPrincipal,
	untilAborted,
	type WorkspaceId,
	withAbortSignal,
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
/** A look at the settings and the right to send that takes longer ends the mode. */
const LOOK_MS = 5_000;
type End = (typeof LIVE_ENDS)[number];

/** 16-bit sound as a recording for Hex: the last minute of it. */
function recordingOf(pieces: readonly Uint8Array[]): Uint8Array {
	const sound = Buffer.concat(pieces).subarray(-RECORDING_SECONDS * RATE * 2);
	return wavOf(Float32Array.from({ length: sound.length >> 1 }, (_, at) => sound.readInt16LE(at * 2) / 0x8000));
}
const isOver = () => invalid("args", "bots: the live mode is over", { message: messages.message("notWritten") });

/** Answers whether a person, by their caller key, talks live now. */
export function serveLiveVoice(
	host: FacetHost<PiRoamPrincipal>,
	speechIn: (cache: string) => Speech,
): (key: string) => boolean {
	/** Ends the mode a person has on now, by who they are. */
	const running = new Map<string, () => void>();
	const pages = new Set<{ readonly key: string; readonly tell: (talking: boolean) => void }>();
	const tell = (key: string) => {
		for (const page of pages) if (page.key === key) page.tell(running.has(key));
	};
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
			/** The last `begin`, until an `end`: that one may come before it is let in. */
			let asked: symbol | undefined;
			const talking = self.writable(running.has(key));
			const page = { key, tell: (on: boolean) => talking.set(on) };
			let spoken: string | undefined;
			let looks: Promise<unknown> = Promise.resolve();
			let gone = false;
			let lost: ReturnType<typeof setTimeout> | undefined;
			const end = (why: End | null) => {
				begun = undefined;
				[turn, last] = [undefined, []];
				clearTimeout(lost);
				helper?.end();
				helper = undefined;
				if (running.get(key) === taken) {
					running.delete(key);
					tell(key);
				}
				if (gone) return;
				// Ended from here, the words stay as told: the page puts them into the message box when it hears of the end.
				if (why !== null) ended.set(why);
				else words.set({ turn: 0, text: "" });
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
				pages.add(page);
				page.tell(running.has(key));
				try {
					await untilAborted(ctx);
				} finally {
					pages.delete(page);
					gone = true;
					end(null);
				}
			});
			const voiceOf = async (root: Ctx<PiRoamPrincipal>) => {
				const { answer } = await root.get(SessionAccess, { session, callerKey: key });
				if (!answer.value?.ticks.includes("send")) throw invalid("args", "bots: there is no such session here");
				return (await settingsAt(session as unknown as WorkspaceId, root)).voice;
			};
			/** Looks anew, in the order asked, before anything is heard or told: it ends once the person may not talk here. */
			const allowed = () => {
				const mine = begun;
				const look = looks.then(async () => {
					if (mine === undefined || begun !== mine) throw isOver();
					const voice = await runtime.value.host
						.root(voiceOf, withAbortSignal(AbortSignal.timeout(LOOK_MS), BACKGROUND_CONTEXT))
						.catch(() => undefined);
					if (begun !== mine) throw isOver();
					if (voice?.listen && voice.language === spoken) return;
					end("off");
					throw isOver();
				});
				looks = look.catch(() => {});
				return look;
			};
			return {
				words: self.derive([words], ([now]) => now),
				ended: self.derive([ended], ([now]) => now),
				talking: self.derive([talking], ([now]) => now),
				can: (_args, ctx) =>
					runtime.value.host.root(async (root) => {
						const { listen, language } = await voiceOf(root);
						return (
							listen && (await speechIn(runtime.value.cacheDir).found("canListen", language)).state === "ready"
						);
					}, ctx),
				begin: ({ names }, ctx) => {
					const mine = Symbol();
					asked = mine;
					return runtime.value.host.root(async (root) => {
						const { listen, language } = await voiceOf(root);
						if (!listen) throw invalid("args", "bots: voice is off", { message: messages.message("voiceOff") });
						if (gone || asked !== mine) throw isOver();
						end(null);
						running.get(key)?.();
						running.set(key, taken);
						tell(key);
						ended.set(null);
						begun = mine;
						spoken = language;
						try {
							const file = await speechIn(runtime.value.cacheDir).liveHelper(language);
							if (begun !== mine) throw isOver();
							helper = new LiveHelper(
								file,
								language,
								(text) =>
									void allowed().then(
										() => words.set(text),
										() => {},
									),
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
					}, ctx);
				},
				hear: async ({ audio }) => {
					await allowed();
					now().hear(audio);
					turn?.push(audio);
					if (turn !== undefined && turn.length > TURN_PIECES) turn.shift();
					return null;
				},
				close: async () => {
					await allowed();
					const closing = now().close();
					if (turn !== undefined) [last, turn] = [turn, []];
					const closed = await closing;
					await allowed();
					return closed;
				},
				hex: (_args, ctx) =>
					runtime.value.host.root(async (root) => {
						await allowed();
						const { language } = await voiceOf(root);
						const pieces = last;
						last = [];
						if (pieces.length === 0 || !(await hearing.hex({}, root))) return null;
						const text = await speechIn(runtime.value.cacheDir)
							.transcribeByHex(language, recordingOf(pieces), ctx.abortSignal)
							.catch(() => undefined);
						await allowed();
						return text ?? null;
					}, ctx),
				say: async ({ text }) => {
					await allowed();
					return now().say(text);
				},
				quiet: async () => {
					now().quiet();
					return null;
				},
				end: async () => {
					asked = undefined;
					end(null);
					return null;
				},
			};
		},
		peopleOnly,
	);
	return (key) => running.has(key);
}
