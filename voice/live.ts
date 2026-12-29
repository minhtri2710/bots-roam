// The live mode on the page: it ties the microphone, this Mac's helper and the conversation to the turns (./live-mode.ts).
import { PI_WORKSPACE, type SessionId, uuidv7 } from "@earendil-works/pi-roam/v1";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { AgentConversation } from "@earendil-works/pi-roam/v1/sessions";
import {
	type ConversationView,
	type LiveState,
	PageConnection,
	useAction,
	useHeld,
	useRegistry,
	useSelection,
	useWatch,
} from "@earendil-works/pi-roam/v1/web";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { BotProjects, RailBots } from "../contract.ts";
import { Talks } from "../door/contract.ts";
import { type LIVE_ENDS, LiveVoice } from "./live-contract.ts";
import { type Answer, LiveMode, type LiveShown } from "./live-mode.ts";
import { type LiveSound, liveSound } from "./live-sound.ts";
import { useSummary } from "./summary.ts";
import type { Language } from "./text.ts";

const LIVE = ["words", "ended", "talking"] as const;
const TALKS = ["talks"] as const;
const NOTHING = [] as const;
/** Pieces of sound on their way; more than these, and the connection is too slow to talk over. */
const UNDER_WAY = 50;
const NAMES = 200;

/** Why it ended, where the reader didn't end it. */
export type LiveEnd = (typeof LIVE_ENDS)[number] | "silence" | "hidden" | "connection" | "microphone" | "noMicrophone";
export type LiveOf = {
	readonly session: SessionId;
	readonly language: Language;
	readonly speaks: boolean;
	readonly hex: boolean;
	/** Whether listening is on and works here. */
	readonly canTalk: boolean;
	readonly ended: LiveEnd | undefined;
	readonly onEnded: (why: LiveEnd | undefined) => void;
	/** Puts what wasn't sent into the message box, unless the reader ended it. */
	readonly onText: (text: string) => void;
	readonly onLive: (on: boolean) => void;
};
type Running = { mode?: LiveMode; readonly sound: LiveSound };
type Message = {
	readonly role: string;
	readonly content: readonly { readonly type: string; readonly text?: string }[];
};
const textOf = (message: Message | undefined) =>
	message?.role === "assistant"
		? message.content.flatMap(({ type, text }) => (type === "text" && text ? [text] : [])).join("\n\n")
		: "";

/** The newest answer of a conversation, and the one being written. */
function answerIn(view: ConversationView | undefined): Answer {
	const live = view?.docs["pi.live"] as LiveState | undefined;
	const newest = view?.entries.findLast(({ model }) => textOf(model?.[0] as Message | undefined) !== "");
	return {
		id: Number(newest?.id ?? 0),
		done: newest && textOf(newest.model?.[0] as Message | undefined),
		partial: textOf(live?.generation?.message as Message | undefined) || undefined,
		busy: live?.run !== undefined,
	};
}

/** What the reader's own projects, bots and coordinators are called, for macOS to expect. */
export function useNames(): readonly string[] {
	const projects = useSelection(BotProjects, { workspace: PI_WORKSPACE });
	const bots = useSelection(RailBots, { workspace: PI_WORKSPACE });
	const talks = useHeld(Talks, {}, TALKS);
	return useMemo(() => {
		const all = [
			...(talks.kind === "ready" ? talks.held.data.talks.map(({ name }) => name) : []),
			...(bots.kind === "ready" ? bots.rows.map(({ name }) => name) : []),
			...(projects.kind === "ready" ? projects.rows.map(({ name }) => name) : []),
		];
		return [...new Set(all.map((name) => name.trim().slice(0, 100)).filter(Boolean))].slice(0, NAMES);
	}, [talks, bots, projects]);
}

const same = (a: LiveShown | undefined, b: LiveShown) =>
	a?.live === b.live && a.words === b.words && a.over === b.over && a.note === b.note;

export function useLive(of: LiveOf) {
	const { session, language, speaks, hex, canTalk, ended, onEnded: setEnded, onText, onLive } = of;
	const tab = useMemo(() => uuidv7(), []);
	const hold = useHeld(
		LiveVoice,
		useMemo(() => ({ session, tab }), [session, tab]),
		LIVE,
	);
	const held = hold.kind === "ready" ? hold.held : undefined;
	const { overlap } = useAction(held);
	const [can, setCan] = useState<boolean>();
	const summary = useSummary(session);
	const main = summary?.main as ConversationKey | null | undefined;
	const feed = useHeld(
		AgentConversation,
		useMemo(() => (can && main ? { session, conversation: main } : undefined), [can, session, main]),
		NOTHING,
	);
	const sender = feed.kind === "ready" ? feed.held.can.send : undefined;
	const reader = feed.kind === "ready" ? feed.held.can.read : undefined;
	const connection = useRegistry(PageConnection);
	const [shown, setShown] = useState<LiveShown>();
	const now = useRef<Running>(undefined);
	/** He ended it during an answer: that one isn't read aloud once it is there. */
	const [isHushed, setIsHushed] = useState(false);
	/** The conversation as it is, for a mode that begins. */
	const told = useRef<Answer>(undefined);
	const view = useWatch(shown === undefined ? undefined : reader?.view) as ConversationView | undefined;
	const answer = answerIn(view);

	const plain = held?.plain;
	// biome-ignore lint/correctness/useExhaustiveDependencies: another language asks macOS again
	useEffect(() => {
		if (plain === undefined) return;
		let isOld = false;
		void overlap((ctx) => plain.can({}, ctx)).then((result) => {
			if (!isOld) setCan(result.kind === "done" && result.value);
		});
		return () => {
			isOld = true;
		};
	}, [plain, overlap, language]);

	const end = useCallback(
		(why?: LiveEnd) => {
			const had = now.current;
			if (had === undefined) return;
			now.current = undefined;
			had.sound.close();
			if (why === undefined) had.mode?.drop();
			else had.mode?.end();
			setShown(undefined);
			setEnded(why);
			// The old button takes over: this Mac can't do it now.
			if (why === "failed") setCan(false);
			onLive(false);
			if (plain !== undefined) void overlap((ctx) => plain.end(ctx));
		},
		[plain, overlap, onLive, setEnded],
	);

	/** In a press: the browser lets the page sound only from there. */
	const start = async (names: readonly string[]) => {
		if (now.current !== undefined) return;
		const fail = () => {
			setEnded("failed");
			setCan(false);
		};
		if (plain === undefined || sender === undefined) return fail();
		let sound: LiveSound;
		try {
			sound = liveSound();
		} catch {
			return fail();
		}
		const mine: Running = { sound };
		now.current = mine;
		const isOver = () => now.current !== mine;
		setEnded(undefined);
		setIsHushed(false);
		setShown({ live: "starting", words: "", over: false, note: undefined });
		onLive(true);
		const call = async <A>(act: Parameters<typeof overlap<A>>[0]): Promise<A> => {
			const result = await overlap(act);
			if (result.kind === "failed") throw new Error(result.error);
			return result.value;
		};
		const begun = await overlap((ctx) => plain.begin({ names: [...names] }, ctx));
		if (isOver()) return;
		if (begun.kind === "failed") return end("failed");
		let underWay = 0;
		/** Nothing says that the microphone is on before it is. */
		let isOpen = false;
		const mode = new LiveMode(
			{
				hear: (piece) => {
					if (++underWay > UNDER_WAY) return end("connection");
					const audio = new Uint8Array(piece.buffer as ArrayBuffer);
					void overlap((ctx) => plain.hear({ audio }, ctx)).then(() => {
						underWay--;
					});
				},
				close: () => call((ctx) => plain.close({}, ctx)),
				hex: () => call((ctx) => plain.hex({}, ctx)),
				say: (text) => call((ctx) => plain.say({ text }, ctx)),
				play: sound.play,
				playing: sound.playing,
				quiet: () => {
					sound.quiet();
					void overlap((ctx) => plain.quiet(ctx));
				},
				// As his typed text goes, and nowhere else: a request is answered on its card alone.
				send: async (text) => {
					await call((ctx) =>
						sender.submit({ parts: [text], whenBusy: "steer", to: "agent", requestId: uuidv7() }, ctx),
					);
				},
				box: (text) => onText(text),
				changed: () => {
					if (isOpen && !isOver()) setShown((had) => (same(had, mode.shown) ? had : mode.shown));
				},
				ended: (why) => end(why),
			},
			{ language, speaks, hex },
		);
		mine.mode = mode;
		if (told.current !== undefined) mode.answer(told.current);
		try {
			await sound.open(
				(piece) => mode.piece(piece),
				() => end("microphone"),
			);
		} catch (error) {
			if (!isOver()) end((error as Error).name === "NotAllowedError" ? "noMicrophone" : "failed");
			return;
		}
		isOpen = true;
		if (!isOver()) setShown(mode.shown);
	};

	const isOn = shown !== undefined;
	const { id, done, partial, busy } = answer;
	useEffect(() => {
		told.current = isOn && view !== undefined ? { id, done, partial, busy } : undefined;
		if (told.current !== undefined) now.current?.mode?.answer(told.current);
	}, [isOn, view, id, done, partial, busy]);
	// Before the end: words that come with it go into the box too.
	const words = held?.data.words;
	useEffect(() => {
		if (words !== undefined) now.current?.mode?.heard(words);
	}, [words]);
	const why = held?.data.ended;
	useEffect(() => {
		if (why !== null && why !== undefined && now.current?.mode !== undefined) end(why);
	}, [why, end]);
	useEffect(() => {
		if (connection !== "connected") end("connection");
	}, [connection, end]);
	useEffect(() => {
		const onHide = () => {
			if (document.visibilityState === "hidden") end("hidden");
		};
		document.addEventListener("visibilitychange", onHide);
		return () => document.removeEventListener("visibilitychange", onHide);
	}, [end]);
	const { run, answeredAt } = summary ?? {};
	// biome-ignore lint/correctness/useExhaustiveDependencies: also an answer that came without a run seen
	useEffect(() => {
		// Stopped or failed, that answer never comes.
		if (run !== undefined && run !== "busy") setIsHushed(false);
	}, [run, answeredAt]);
	const latest = useRef(end);
	latest.current = end;
	// It began with these; also when the page lets go of it.
	// biome-ignore lint/correctness/useExhaustiveDependencies: others end it
	useEffect(() => () => latest.current("off"), [language, speaks]);

	const forget = useCallback(() => setEnded(undefined), [setEnded]);
	const isLoading = can === undefined || (can && main && feed.kind === "loading");
	/** Else the button records, as without the live mode; undefined: not known yet. */
	const isAvailable =
		hold.kind === "loading" || (held && isLoading) ? undefined : can === true && sender !== undefined;
	// The microphone is open only while the page shows it.
	const isUnseen = isOn && !(canTalk && isAvailable);
	useEffect(() => {
		if (isUnseen) end("off");
	}, [isUnseen, end]);
	return {
		isAvailable,
		/** On any page of the reader's; without a connection this one can't know. */
		talking: held?.data.talking === true || connection !== "connected" || isHushed,
		shown,
		ended,
		start,
		end: () => {
			if (now.current !== undefined && (busy || shown?.live === "thinking")) setIsHushed(true);
			end();
		},
		unseen: () => end("off"),
		forget,
		/** How loud it is now, from 0 to 1: what is read, else the microphone. */
		loudness: () => {
			const { sound, mode } = now.current ?? {};
			return (mode?.shown.live === "speaking" ? sound?.playing() : sound?.hearing()) ?? 0;
		},
	};
}
export type Live = ReturnType<typeof useLive>;
