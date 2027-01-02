import {
	bool,
	type Caller,
	type Ctx,
	callerKeyOf,
	defineFacet,
	epochNow,
	type Host,
	nul,
	obj,
	oneOf,
	type PiRoamPrincipal,
	type Reference,
	type Self,
	type SessionId,
	type Static,
	type ThingId,
	ThingPlace,
	union,
	uuidv7,
	type Watchable,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import {
	ServerRuntime,
	serveRequestTypes,
	serveSelections,
	Things,
	thingServer,
	WorkspaceKindOf,
} from "@earendil-works/pi-roam/v1/server";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { aboutMembers, serveAbout } from "./about/server.ts";
import { AboutStore } from "./about/store.ts";
import { briefGone, serveBriefs } from "./brief/server.ts";
import { clearLeft } from "./calendar/left.ts";
import { markOf } from "./calendar/mark.ts";
import { calendarGone, serveCalendar } from "./calendar/server.ts";
import { CalendarStore } from "./calendar/store.ts";
import { serveGreeter } from "./chat/server.ts";
import {
	type BotId,
	BotKind,
	BotProjects,
	BotSessions,
	type By,
	type CoordinatorId,
	CoordinatorKind,
	DRAWN,
	FIRST_JOB_SETTINGS,
	FIRST_SETTINGS,
	JobRequest,
	JobSettings,
	type KeptText,
	KeptV1,
	LeaveRequest,
	type Look,
	type Memory,
	type MemoryEdit,
	NO_STANDING,
	type Profile,
	ProfileRequest,
	ProfileV1,
	QuestionRequest,
	QuietRequest,
	RailBots,
	type RoleSet,
	type Settings,
	SettingsKind,
	type SettingsV1,
	SettingsV2,
	Standing,
	WorkingSessions,
} from "./contract.ts";
import { serveDoor } from "./door/server.ts";
import { dreamGone, dreamMembers, serveDreams } from "./dream/server.ts";
import { DreamStore } from "./dream/store.ts";
import { CallRequest } from "./gate/contract.ts";
import { AllNamed, serveLookalikes } from "./gate/lookalikes.ts";
import { removeMembers } from "./gate/remove.ts";
import { gateMembers, serveApprover, serveBringer, serveGate } from "./gate/server.ts";
import { serveQuiet } from "./jobs/quiet.ts";
import { botMembers, coordinatorMembers, jobsGone, serveJobs } from "./jobs/server.ts";
import { PersonRequest } from "./looks/contract.ts";
import { serveHeldAnswers } from "./looks/held.ts";
import { looksGone, looksMembers, serveLooks } from "./looks/server.ts";
import { serveNotices } from "./notices/server.ts";
import { botsPlugin } from "./plugin.ts";
import { isPreset } from "./presets.ts";
import { serveRail } from "./rail/server.ts";
import { serveRemind } from "./remind/server.ts";
import { serveAsks } from "./src/asks.ts";
import { changeMemory, forgetText, isMark, type Kept, NO_MEMORY, undoMemory } from "./src/memory.ts";
import { OLDER_BOT, OLDER_COORDINATOR } from "./src/older.ts";
import { inspect, overview } from "./src/overview.ts";
import { OwnPause } from "./src/pause.ts";
import { standingNow } from "./src/place.ts";
import { serveProjectBots } from "./src/projects.ts";
import { attachRoles, attachTaken, opensArchived } from "./src/roles.ts";
import { BotsStore, EVERY, serveStore } from "./src/store.ts";
import { changeId, changeShown, entryShown, lastEdits, plain, refused, shortId, storedChange } from "./src/stored.ts";
import { keptOf, storedKept, told } from "./src/until.ts";
import { serveStopAll } from "./stopall/server.ts";
import { StopStore } from "./stopall/store.ts";
import { serveVoice } from "./voice/server.ts";
import { serveWaits, waitsMembers } from "./waits/server.ts";

type Call = Ctx<PiRoamPrincipal>;

type KeptLook = Static<typeof ProfileV1>["look"];
/**
 * Stored for a bot nobody picked a look for: pages show one made from its id instead. It is told by this look alone, as
 * older versions noted a bot as `edited` when only its words changed, and not when it was made with a look.
 */
const FIRST_LOOK: KeptLook = { color: "#6366f1", shape: "round", expression: "curious", motion: "calm" };
const Who = obj({ profile: ProfileV1, paused: bool() });
type Who = Static<typeof Who>;
const NOBODY: Who = { profile: { rev: 0, edited: false, role: "", soul: "", look: FIRST_LOOK }, paused: false };
const who = { version: 1, schema: Who, empty: NOBODY } as const;
/**
 * A shape of `DRAWN` is stored apart, where an older Bots doesn't look: that one shows `STAND_IN`, the stored look's shape
 * then. It counts as long as the stored shape is still its stand-in.
 */
const Drawn = union([oneOf(...DRAWN), nul()]);
type Drawn = Static<typeof Drawn>;
const drawn = { version: 1, schema: Drawn, empty: null } as const;
const STAND_IN = "round";
const drawnOf = ({ shape }: Look): Drawn => DRAWN.find((one) => one === shape) ?? null;
const isFirst = (look: Look): boolean =>
	(Object.keys(FIRST_LOOK) as (keyof Look)[]).every((field) => look[field] === FIRST_LOOK[field]);
/** A look someone picked, as it is stored: the very one of `FIRST_LOOK` with its colour in capitals, to be told from it. */
const keptLook = (look: Look): KeptLook => {
	const kept = { ...look, shape: drawnOf(look) === null ? look.shape : STAND_IN } as KeptLook;
	return isFirst(kept) ? { ...kept, color: kept.color.toUpperCase() } : kept;
};
const shownProfile = (profile: Static<typeof ProfileV1>, shape: Drawn): Profile => {
	const look = shape === null || profile.look.shape !== STAND_IN ? profile.look : { ...profile.look, shape };
	return { ...profile, look, edited: !isFirst(look) };
};
const memory = { version: 1, schema: KeptV1, empty: NO_MEMORY } as const;

const BotWho = botsPlugin.thingValue(BotKind, "bot-who", who);
const BotDrawn = botsPlugin.thingValue(BotKind, "bot-drawn", drawn);
const BotMemory = botsPlugin.thingValue(BotKind, "bot-memory", memory);
const BotJobs = botsPlugin.thingValue(BotKind, "bot-jobs", {
	version: 1,
	schema: JobSettings,
	empty: FIRST_JOB_SETTINGS,
});
/** Apart from the settings of the jobs, which an older Bots reads: that one allows nothing in advance. */
const BotStanding = botsPlugin.thingValue(BotKind, "bot-standing", {
	version: 1,
	schema: Standing,
	empty: NO_STANDING,
});
const CoordinatorWho = botsPlugin.thingValue(CoordinatorKind, "coordinator-who", who);
const CoordinatorDrawn = botsPlugin.thingValue(CoordinatorKind, "coordinator-drawn", drawn);
const CoordinatorMemory = botsPlugin.thingValue(CoordinatorKind, "coordinator-memory", memory);
const { quietJobs: FIRST_QUIET, freeHand: FIRST_FREE, ...FIRST_CHOICES } = FIRST_SETTINGS;
const SettingsValue = botsPlugin.thingValue(SettingsKind, "choices", {
	version: 2,
	schema: SettingsV2,
	empty: FIRST_CHOICES,
	migrate: (old): SettingsV2 => {
		const { looks, retries, voice } = FIRST_CHOICES;
		return { ...(old as SettingsV1), looks, retries, voice };
	},
});
/** Apart from the other settings: an older Bots refuses a newer version of those. */
const QuietJobs = botsPlugin.thingValue(SettingsKind, "quiet-jobs", {
	version: 1,
	schema: obj({ on: bool() }),
	empty: { on: FIRST_QUIET },
});
/** Apart too. An older Bots knows nothing of it and asks about every such call. */
const FreeHand = botsPlugin.thingValue(SettingsKind, "free-hand", {
	version: 1,
	schema: obj({ on: bool() }),
	empty: { on: FIRST_FREE },
});

const firstWho = ({ look, ...input }: Partial<Pick<Profile, "role" | "soul" | "look">>): Who => ({
	...NOBODY,
	profile: { ...NOBODY.profile, ...input, ...(look && { look: keptLook(look), edited: true }) },
});

/** The last edit of each thing's look since the server started. */
const lookEdits = lastEdits();

const byOf = (caller: Caller): By => (caller.kind === "server" ? { kind: "plugin" } : caller);

const memoryShown = ({ memory }: Kept): Memory => told({ ...memory, entries: memory.entries.map(entryShown) });

type Value<T> = { readonly value: Watchable<T>; update(fn: (now: T) => T, ctx: Call): Promise<null> };

/** The members a project's bot and a coordinator share. */
function shared(
	self: Self<PiRoamPrincipal>,
	thing: { id: BotId | CoordinatorId; caller: Caller },
	stored: { who: Value<Who>; drawn: Value<Drawn>; kept: Value<Static<typeof KeptV1>> },
) {
	const things = self.get(Things, {});
	const by = byOf(thing.caller);
	const stops = self.liveQuery(self.get(StopStore, {}).stops.now, {}, { first: 1 });
	/** Paused by "Stop all work", beside the pause of its own. */
	const isHeld = ({ rows }: typeof stops.value = stops.value) => rows[0]?.held.includes(thing.id as ThingId) === true;
	const change = async <A>(move: (now: Kept) => { kept: Kept; answer: A }, ctx: Call) => {
		let result: { kept: Kept; answer: A } | undefined;
		await stored.kept.update((now) => {
			try {
				result = move(keptOf(plain(now)));
			} catch (error) {
				throw refused(error);
			}
			return storedKept(result.kept);
		}, ctx);
		return { change: result!.answer, memory: memoryShown(result!.kept) };
	};
	return {
		profile: () =>
			self.derive([stored.who.value, stored.drawn.value], ([{ profile }, shape]) => shownProfile(profile, shape)),
		paused: () => self.derive([stored.who.value, stops], ([{ paused }, now]) => paused || isHeld(now)),
		memory: () => self.derive([stored.kept.value], ([kept]) => memoryShown(keptOf(kept))),
		...dreamMembers(self, {
			thing: thing.id,
			caller: thing.caller,
			by,
			paused: () => stored.who.value.value.paused || isHeld(),
		}),
		editProfile: async (
			{ rev, name, look, ...fields }: Static<typeof import("./contract.ts").ProfileEdit>,
			ctx: Call,
		) => {
			let next = NOBODY.profile;
			await stored.who.update((now) => {
				if (now.profile.rev !== rev) throw refused(new Error("the bot changed since you read it: read it again"));
				next = { ...plain(now.profile), ...fields, rev: rev + 1 };
				if (look !== undefined) next.look = keptLook(look);
				next.edited = shownProfile(next, stored.drawn.value.value).edited;
				return { ...now, profile: next };
			}, ctx);
			if (look !== undefined) {
				lookEdits.tell(thing.id, next.rev);
				await stored.drawn.update((now) => (lookEdits.isLast(thing.id, next.rev) ? drawnOf(look) : now), ctx);
			}
			if (name !== undefined) await things.rename({ thing: thing.id as never, name }, ctx);
			return shownProfile(next, stored.drawn.value.value);
		},
		pause: async ({ paused }: { paused: boolean }, ctx: Call) => {
			if (!paused && isHeld())
				throw refused(new Error("all work was stopped: an owner of this Pi presses Go on under Coordinator first"));
			return stored.who.update((now) => ({ ...now, paused }), ctx);
		},
		changeMemory: (edit: MemoryEdit, ctx: Call) =>
			change((now) => {
				const made = { change: edit.id ?? uuidv7(), by, at: epochNow(), newId: shortId };
				const { kept, change: id } = changeMemory(now, edit, made);
				return { kept, answer: id === null || thing.caller.kind === "server" ? id : changeId({ id, by }) };
			}, ctx),
		memoryChanges: async () => {
			const { changes } = keptOf(stored.kept.value.value);
			return thing.caller.kind === "server" ? changes : changes.filter((one) => !isMark(one)).map(changeShown);
		},
		undoMemory: ({ change: id }: { change: string }, ctx: Call) =>
			change((now) => ({ kept: undoMemory(now, storedChange(now.changes, id)), answer: id }), ctx),
		forgetText: async (at: KeptText, ctx: Call) => {
			await change((now) => {
				const text = { ...at, change: storedChange(now.changes, at.change) };
				const kept = forgetText(now, text, { id: uuidv7(), at: epochNow(), by });
				return { kept, answer: null };
			}, ctx);
			return null;
		},
	};
}

type Server = Pick<Host<PiRoamPrincipal>, "root">;

/** Where a thing lives: a caller may hold it from any place below. */
const homeOf = (host: Server, thing: ThingId, ctx: Call): Promise<WorkspaceId> =>
	host.root(async (root) => (await root.get(ThingPlace, { thing })).workspace.value, ctx);

/** Where `session` is now, seen from the place of `thing`. */
const standing = (host: Server, thing: ThingId, session: SessionId, ctx: Call) =>
	host.root(async (root) => standingNow((await root.get(ThingPlace, { thing })).workspace.value, session, root), ctx);

/** Refuses a person a session they can't open, as one that isn't there. */
async function checkKnown(
	things: Pick<Reference<typeof Things>, "answerOf">,
	{ host, session, caller }: { host: Server; session: SessionId; caller: Caller },
	ctx: Call,
): Promise<void> {
	if (caller.kind !== "person") return;
	const answer = await things.answerOf({ workspace: session, thing: session, callerKey: callerKeyOf(caller) }, ctx);
	if (!answer && !(await opensArchived(host, session, caller, ctx)))
		throw refused(new Error("there is no such session here"));
}

/** Refuses a session that isn't below the bot's place or that a person may not change; an agent speaks for its own only. */
async function checkSession(
	things: Pick<Reference<typeof Things>, "answerOf">,
	{ host, thing, session, caller }: { host: Server; thing: ThingId; session: SessionId; caller: Caller },
	ctx: Call,
): Promise<void> {
	if (caller.kind === "agent") {
		if (caller.session === session) return;
		throw refused(new Error("an agent changes the role of its own session only"));
	}
	const answer = await things.answerOf({ workspace: session, thing: session, callerKey: callerKeyOf(caller) }, ctx);
	const kind = await host.root(
		async (root) => (await root.get(WorkspaceKindOf, { workspace: session })).kind.value,
		ctx,
	);
	if (kind !== SessionWorkspace.name || !answer || !(await standing(host, thing, session, ctx)).below)
		throw refused(new Error("there is no such session here"));
	if (!answer.ticks.includes("rename")) throw refused(new Error("you need to be Editor of the session"));
	if ((await host.root(async (root) => (await root.get(DreamStore, {})).dreamSession({}, root), ctx)) === session)
		throw refused(new Error("the Dream session is for Dream Mode alone"));
}

export default defineFacet((host, self) => {
	serveStore(host);
	serveSelections(host, [BotProjects, BotSessions, RailBots, WorkingSessions, AllNamed]);
	serveRail(host);
	serveProjectBots(host);
	serveDreams(host);
	serveJobs(host);
	serveQuiet(host);
	serveGate(host);
	serveApprover(host);
	serveBringer(host);
	serveLookalikes(host);
	// A plugin adds its request types in one call.
	serveRequestTypes(self, [
		...[JobRequest, LeaveRequest, QuestionRequest, QuietRequest, ProfileRequest, CallRequest, PersonRequest],
	]);
	serveLooks(host);
	serveWaits(host);
	serveRemind(host);
	serveAsks(host);
	serveHeldAnswers(host);
	serveAbout(host);
	serveCalendar(host);
	serveBriefs(host);
	serveGreeter(host);
	serveDoor(host);
	serveStopAll(host);
	host.serve(OwnPause, ({ coordinator }, self) => {
		const { value } = CoordinatorWho.at(self, coordinator);
		return { paused: async () => value.value.paused };
	});
	serveVoice(host);
	serveNotices(host);
	thingServer(host, BotKind, {
		accepts: OLDER_BOT,
		values: [BotWho, BotDrawn, BotMemory, BotJobs, BotStanding],
		implement: ({ thing, caller, self }) => {
			const store = self.get(BotsStore, {});
			const things = self.get(Things, {});
			const stored = {
				who: BotWho.at(self, thing),
				drawn: BotDrawn.at(self, thing),
				kept: BotMemory.at(self, thing),
			};
			const runtime = self.registry(ServerRuntime);
			const roles = self.liveQuery(store.roles.ofBot, { bot: thing }, { first: EVERY });
			const counts = async (session: SessionId, ctx: Call) => {
				const { below, nested } = await standing(runtime.value.host, thing, session, ctx);
				return below && !nested;
			};
			return {
				...shared(self, { id: thing, caller }, stored),
				...botMembers(self, { thing, caller }, BotJobs.at(self, thing), BotStanding.at(self, thing)),
				roles: () => self.follow(attachRoles(() => runtime.value.host, { bot: thing, caller, stored: roles })),
				setRole: async ({ rev = 0, ...role }: Static<typeof RoleSet>, ctx) => {
					// Its instruction reaches every session of the project: an agent misled by what it read must not write one.
					if (caller.kind === "agent" && !isPreset(role))
						throw refused(new Error("an agent takes a preset role as it is; a person writes any other"));
					await checkSession(things, { host: runtime.value.host, thing, session: role.session, caller }, ctx);
					if (!(await counts(role.session, ctx)))
						throw refused(new Error("the session isn't in this bot's project"));
					const away: SessionId[] = [];
					for (const { session, name } of roles.value.rows)
						if (name.toLowerCase() === role.name.toLowerCase() && !(await counts(session, ctx)))
							away.push(session);
					return store.setRole(
						{ bot: thing, away, role: { ...role, rev, by: byOf(caller), at: epochNow() } },
						ctx,
					);
				},
				removeRole: async ({ session }, ctx) => {
					if (caller.kind === "agent" && caller.session !== session)
						throw refused(new Error("an agent changes the role of its own session only"));
					await checkKnown(things, { host: runtime.value.host, session, caller }, ctx);
					return store.removeRole({ bot: thing, session, by: byOf(caller) }, ctx);
				},
			};
		},
		making: async ({ thing, input }, ctx) => {
			await BotWho.start(thing, firstWho(input), ctx);
			if (input.look) await BotDrawn.start(thing, drawnOf(input.look), ctx);
		},
		deleted: async (bot, ctx) => {
			await (await ctx.get(BotsStore, {})).gone({ what: { bot } }, ctx);
			await dreamGone(bot, ctx);
			await jobsGone({ bot }, ctx);
		},
		workspaceGone: async (workspace, ctx) => {
			await (await ctx.get(BotsStore, {})).gone({ what: { workspace } }, ctx);
			const session = workspace as unknown as SessionId;
			await (await ctx.get(AboutStore, {})).forget({ session }, ctx);
			await jobsGone({ workspace }, ctx);
			await (await ctx.get(CalendarStore, {})).leave({ session }, ctx);
			await clearLeft(ctx);
		},
	});
	thingServer(host, CoordinatorKind, {
		accepts: OLDER_COORDINATOR,
		values: [CoordinatorWho, CoordinatorDrawn, CoordinatorMemory],
		implement: ({ thing, caller, self }) => {
			const store = self.get(BotsStore, {});
			const things = self.get(Things, {});
			const stored = {
				who: CoordinatorWho.at(self, thing),
				drawn: CoordinatorDrawn.at(self, thing),
				kept: CoordinatorMemory.at(self, thing),
			};
			const members = shared(self, { id: thing, caller }, stored);
			const runtime = self.registry(ServerRuntime);
			const reader = () => {
				if (caller.kind !== "agent" || !taken.value.rows.some(({ session }) => session === caller.session))
					throw refused(new Error("only a session that took this coordinator on may do this"));
				return caller.session;
			};
			const taken = self.liveQuery(store.sessions.ofCoordinator, { coordinator: thing }, { first: EVERY });
			const jobs = coordinatorMembers(self, { thing, caller, reader: () => reader() });
			return {
				...members,
				...jobs,
				openJob: async ({ byPerson, ...job }, ctx) => {
					// Text that anyone may have put into the calendar can have led to it: a person answers first, whatever the mode.
					const mark = await runtime.value.host.root((root) => markOf(reader(), root), ctx);
					return jobs.openJob(mark !== null || byPerson === undefined ? job : { ...job, byPerson }, ctx);
				},
				...gateMembers(self, { thing, reader: () => reader() }),
				...removeMembers(self, { thing, reader: () => reader() }),
				...looksMembers(self, { thing, caller, reader: () => reader() }),
				...waitsMembers(self, { thing, caller, reader: () => reader() }),
				...aboutMembers(self, { reader: () => reader() }),
				sessions: () => self.follow(attachTaken(() => runtime.value.host, { thing, caller, stored: taken })),
				changeMemory: (edit, ctx) => {
					if (caller.kind === "agent") reader();
					return members.changeMemory(edit, ctx);
				},
				takeOn: async ({ session }, ctx) => {
					await checkSession(things, { host: runtime.value.host, thing, session, caller }, ctx);
					return store.takeOn({ coordinator: thing, session }, ctx);
				},
				letGo: async ({ session }, ctx) => {
					await checkKnown(things, { host: runtime.value.host, session, caller }, ctx);
					return store.letGo({ coordinator: thing, session }, ctx);
				},
				overview: async (_args, ctx) =>
					overview(runtime.value.host, await homeOf(runtime.value.host, thing, ctx), reader(), ctx),
				inspect: async ({ project }, ctx) =>
					inspect(
						runtime.value.host,
						await homeOf(runtime.value.host, thing, ctx),
						{ project, reader: reader() },
						ctx,
					),
			};
		},
		making: async ({ thing, input }, ctx) => {
			await CoordinatorWho.start(thing, firstWho(input), ctx);
			if (input.look) await CoordinatorDrawn.start(thing, drawnOf(input.look), ctx);
		},
		deleted: async (coordinator, ctx) => {
			await (await ctx.get(BotsStore, {})).gone({ what: { coordinator } }, ctx);
			await dreamGone(coordinator, ctx);
			await jobsGone({ coordinator }, ctx);
			await looksGone(coordinator, ctx);
			await calendarGone(coordinator, ctx);
			await briefGone(coordinator, ctx);
		},
	});
	thingServer(host, SettingsKind, {
		values: [SettingsValue, QuietJobs, FreeHand],
		implement: ({ thing, self }) => {
			const stored = SettingsValue.at(self, thing);
			const quiet = QuietJobs.at(self, thing);
			const free = FreeHand.at(self, thing);
			return {
				settings: () =>
					self.derive(
						[stored.value, quiet.value, free.value],
						([now, { on }, { on: freeHand }]): Settings => ({
							...now,
							quietJobs: on,
							freeHand,
						}),
					),
				set: async ({ quietJobs: on, freeHand, ...next }, ctx) => {
					if (freeHand !== undefined) await free.update(() => ({ on: freeHand }), ctx);
					if (on !== undefined) await quiet.update(() => ({ on }), ctx);
					return stored.update(
						(now) => ({
							paused: next.paused ?? now.paused,
							dream: { ...now.dream, ...next.dream },
							archive: { ...now.archive, ...next.archive },
							looks: { ...now.looks, ...next.looks },
							retries: next.retries ?? now.retries,
							voice: { ...now.voice, ...next.voice },
						}),
						ctx,
					);
				},
			};
		},
		making: async ({ thing, input }, ctx) => {
			const { quietJobs: on, freeHand, ...rest } = input.settings ?? FIRST_SETTINGS;
			await SettingsValue.start(thing, rest, ctx);
			await QuietJobs.start(thing, { on }, ctx);
			await FreeHand.start(thing, { on: freeHand }, ctx);
		},
	});
});
