// Speech on the server: who may use it, for which session, and by which settings.
import { platform, release } from "node:os";
import { join } from "node:path";
import {
	type Caller,
	type Ctx,
	callerKeyOf,
	contribute,
	type FacetHost,
	invalid,
	type PiRoamPrincipal,
	type SessionId,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import {
	callerOfPrincipal,
	Http,
	OneThing,
	ServerRuntime,
	SessionAccess,
	Things,
} from "@earendil-works/pi-roam/v1/server";
import { SessionControl } from "@earendil-works/pi-roam/v1/sessions";
import { type Settings, SettingsKind } from "../contract.ts";
import { settingsAt } from "../dream/places.ts";
import { botsPlugin } from "../plugin.ts";
import { peopleOnly } from "../src/people.ts";
import { serveVoiceSettings } from "./aside-server.ts";
import { Voice } from "./contract.ts";
import { serveLiveVoice } from "./live-server.ts";
import { messages } from "./messages.ts";
import { runHere, Speech, VoiceError } from "./speech.ts";
import { HearingStore, serveHearingStore } from "./store.ts";
import { spoken } from "./text.ts";

type Call = Ctx<PiRoamPrincipal>;
/** How far back the newest answer is looked for. */
const ENTRIES = 20;

/** What a person is told of a failure is in words of their own. */
async function told<A>(act: Promise<A>): Promise<A> {
	try {
		return await act;
	} catch (error) {
		if (error instanceof VoiceError) throw invalid("args", `bots: ${error.message}`, { message: error.words });
		throw error;
	}
}
const refused = (text: string, key: "voiceOff" | "askAdmin" | "adminOnly") =>
	invalid("args", `bots: ${text}`, { message: messages.message(key) });

export function serveVoice(host: FacetHost<PiRoamPrincipal>): void {
	serveHearingStore(host);
	serveVoiceSettings(host);
	let made: Speech | undefined;
	const speechIn = (cache: string) => {
		made ??= new Speech(
			{ platform: platform(), release: release(), run: runHere },
			join(cache, `${botsPlugin.name}-voice`),
		);
		return made;
	};
	const talksLive = serveLiveVoice(host, speechIn);
	contribute(host, botsPlugin.id("voice-files"), (self) => {
		const runtime = self.registry(ServerRuntime);
		self.onLive((live) => speechIn(runtime.value.cacheDir).open(live.abortSignal));
	});
	// Answers are played from memory.
	contribute(host, botsPlugin.id("voice-page"), (self) => self.contribute(Http, { csp: { "media-src": ["blob:"] } }));
	host.serve(
		Voice,
		(_params, principal, _admitted, self) => {
			const caller = callerOfPrincipal(principal);
			const runtime = self.registry(ServerRuntime);
			const speech = () => speechIn(runtime.value.cacheDir);
			const hearing = self.get(HearingStore, {});
			const chosen = self.liveQuery(hearing.chosen.now, {}, { first: 1 });
			const asServer = <A>(ctx: Call, act: (root: Call) => Promise<A>) => runtime.value.host.root(act, ctx);
			/** Runs as the server, once the caller may read the session's conversation. */
			const at = <A>(session: SessionId, ctx: Call, act: (voice: Settings["voice"], root: Call) => Promise<A>) =>
				runtime.value.host.root(async (root) => {
					const { answer } = await root.get(SessionAccess, { session, callerKey: callerKeyOf(caller) });
					if (!answer.value?.ticks.includes("read")) throw invalid("args", "bots: there is no such session here");
					return act((await settingsAt(session as unknown as WorkspaceId, root)).voice, root);
				}, ctx);
			return {
				hex: self.derive([chosen], ([{ rows }]) => rows[0] ?? false),
				check: ({ session }, ctx) =>
					at(session, ctx, async ({ listen, speak, language }, root) => {
						const off = { state: "off", detail: "" } as const;
						const [macos, said, hex] = await Promise.all([
							listen ? speech().found("canListen", language) : off,
							speak ? speech().found("canSpeak", language) : off,
							listen && hearing.hex({}, root),
						]);
						const byHex = hex && macos.state !== "ready" && (await speech().hexHere()) === "ready";
						const heard = byHex ? ({ state: "ready", detail: "" } as const) : macos;
						return {
							language,
							listen: heard.state,
							speak: said.state,
							detail: heard.detail || said.detail,
							canDownload: heard.state === "no-model" && (await isAdmin(caller, root)),
							hex,
						};
					}),
				transcribe: ({ session, audio }, ctx) =>
					at(session, ctx, async ({ listen, language }, root) => {
						if (!listen) throw refused("voice is off", "voiceOff");
						const hex = await hearing.hex({}, root);
						const byHex = hex
							? await told(speech().transcribeByHex(language, audio, ctx.abortSignal))
							: undefined;
						const hexFailed = hex && byHex === undefined;
						const byMacos = () =>
							speech()
								.transcribe(language, audio, ctx.abortSignal)
								.catch((error) => {
									if (!hexFailed || !(error instanceof VoiceError) || error.macos === undefined) throw error;
									throw new VoiceError(
										`neither Hex nor macOS: ${error.message}`,
										messages.message("neither", error.macos),
									);
								});
						return { text: byHex ?? (await told(byMacos())), hexFailed };
					}),
				speak: ({ session, after }, ctx) =>
					at(session, ctx, async ({ speak, language }, root) => {
						if (!speak) throw refused("voice is off", "voiceOff");
						// Another page of theirs would hear it and take it for their words.
						const key = callerKeyOf(caller);
						if (talksLive(key)) return null;
						const { answers } = await (await root.get(SessionControl, { session })).answer(
							{ entries: ENTRIES },
							root,
						);
						const last = answers.at(-1);
						const text = last !== undefined && last.at > after ? spoken(last.text, language) : "";
						const sound = text === "" ? null : await told(speech().say(language, text, ctx.abortSignal));
						return talksLive(key) ? null : sound;
					}),
				download: ({ session }, ctx) =>
					at(session, ctx, async ({ listen, language }, root) => {
						if (!listen) throw refused("voice is off", "voiceOff");
						if (!(await isAdmin(caller, root))) throw refused("only an Admin of this Pi may do this", "askAdmin");
						await speech().download(language);
						return null;
					}),
				hearing: (_args, ctx) =>
					asServer(ctx, async (root) => ({
						hex: await hearing.hex({}, root),
						here: await speech().hexHere(),
						mayChange: await isAdmin(caller, root),
					})),
				setHearing: ({ hex }, ctx) =>
					asServer(ctx, async (root) => {
						if (!(await isAdmin(caller, root)))
							throw refused("only an Admin of this Pi may do this", "adminOnly");
						return hearing.setHex({ hex }, root);
					}),
			};
		},
		peopleOnly,
	);
}

/** Whether the caller may change the settings of the whole Pi: a model is there for the whole Mac. */
async function isAdmin(caller: Caller, root: Call): Promise<boolean> {
	const things = await root.get(Things, {});
	const thing = (await root.get(OneThing, { kind: SettingsKind.name })).thing.value;
	if (thing === "") return false;
	const answer = await things.answerOf(
		{ workspace: await things.pi({}, root), thing, callerKey: callerKeyOf(caller) },
		root,
	);
	return answer?.ticks.includes("edit") === true;
}
