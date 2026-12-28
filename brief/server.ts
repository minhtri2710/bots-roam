// The brief on the server: the loop, and what an owner sees and sets of it in the settings.
import {
	type Context,
	type Ctx,
	contribute,
	type EpochMs,
	type FacetHost,
	invalid,
	type PiRoamPrincipal,
	reportError,
	type Static,
	sleep,
} from "@earendil-works/pi-roam/v1";
import { admitOwner, callerOfPrincipal, PersonsRemoved, ServerRuntime } from "@earendil-works/pi-roam/v1/server";
import { type CoordinatorId, CoordinatorKind } from "../contract.ts";
import { AllBots, type Bot, rowsOf } from "../dream/places.ts";
import { LookStore } from "../looks/store.ts";
import { botsPlugin } from "../plugin.ts";
import { attachHeld } from "../src/roles.ts";
import { EVERY } from "../src/store.ts";
import { briefOf, coordinatorAt, DAY_MS, giveBriefs, type Server, targetOf } from "./brief.ts";
import { type BriefEdit, type BriefRow, Briefs } from "./contract.ts";
import { BriefStore, type Stored, serveBriefStore, storedOf } from "./store.ts";
import { dayAt, dueAt, isZone, nextAt } from "./time.ts";

type Call = Ctx<PiRoamPrincipal>;
const TICK_MS = 30_000;
/** How soon an open page shows what changed around a brief, such as who can open a session. */
const PAGE_MS = 5_000;
const FIRST_MINUTE = 8 * 60;

const refused = (text: string) => invalid("args", `bots: ${text}`);

async function rowOf(bot: Bot, row: Stored | undefined, ctx: Call): Promise<BriefRow> {
	const coordinator = bot.thing as unknown as CoordinatorId;
	const { on = false, minute = FIRST_MINUTE, zone = "", language = null, last = null, broken = "" } = row ?? {};
	const why = on ? (await targetOf(bot, row!.person, ctx)).why : "";
	const next = on ? (nextAt(row!, Date.now()) as EpochMs) : null;
	return { coordinator, name: bot.name, on, minute, zone, language, next, last, why, broken };
}

/** Turned on, the first one is today's only if its time is still to come and the looks gave no summary today. */
async function change({ coordinator, ...edit }: Static<typeof BriefEdit>, person: Stored["person"], ctx: Call) {
	const store = await ctx.get(BriefStore, {});
	const was = await storedOf(coordinator, ctx);
	const now = Date.now() as EpochMs;
	const { minute = FIRST_MINUTE, zone = "", language = "en", on = false, day = "" } = { ...was, ...edit };
	if (!isZone(zone)) throw refused("there is no such time zone");
	const next = { person: was?.on === true ? was.person : person, on, minute, zone, language };
	if (was?.on === true) {
		// A time that is over today counts from tomorrow on.
		const today = dayAt(now, zone);
		const isOver = edit.minute !== undefined && was.day < today && now >= dueAt(today, minute, zone);
		await store.step({ coordinator, to: { ...next, ...(isOver && { day: today }) } }, ctx);
		return;
	}
	const today = dayAt(now, zone);
	const round = (await (await ctx.get(LookStore, {})).rounds.of.page({ coordinator }, 1, ctx)).items[0];
	const isOver = now >= dueAt(today, minute, zone) || (round !== undefined && dayAt(round.summary, zone) === today);
	const from = {
		day: isOver && day < today ? today : day,
		since: Math.max(was?.since ?? 0, now - DAY_MS) as EpochMs,
	};
	const { last = null, broken = "", pending = null } = was ?? {};
	await store.put(
		{
			coordinator,
			last,
			broken,
			pending,
			...next,
			...(on ? from : { day, since: was?.since ?? ((now - DAY_MS) as EpochMs) }),
		},
		ctx,
	);
}

export function serveBriefs(host: FacetHost<PiRoamPrincipal>): void {
	serveBriefStore(host);
	let bell = Promise.withResolvers<void>();
	host.serve(
		Briefs,
		({ workspace }, principal, _admitted, self) => {
			const caller = callerOfPrincipal(principal);
			if (caller.kind !== "person") throw refused("people only");
			const { person } = caller;
			const runtime = self.registry(ServerRuntime);
			const server = (): Server => runtime.value.host;
			const stored = self.liveQuery(self.get(BriefStore, {}).rows.all, {}, { first: EVERY });
			const botHere = async (coordinator: CoordinatorId, ctx: Call) => {
				const bot = await coordinatorAt(coordinator, ctx);
				if (bot === undefined) throw refused("there is no such coordinator");
				return bot;
			};
			return {
				rows: self.follow(
					attachHeld<typeof stored.value, BriefRow[]>(
						() => runtime.value.host,
						stored,
						({ rows }, _holds, _host, live) =>
							server().root(async (ctx) => {
								const all: BriefRow[] = [];
								for (const { row, kind, name, parent } of await rowsOf(AllBots.name, workspace, ctx)) {
									if (kind !== CoordinatorKind.name) continue;
									const bot = { thing: row, coordinator: true, workspace: parent, name } as unknown as Bot;
									all.push(
										await rowOf(
											bot,
											rows.find(({ coordinator }) => coordinator === row),
											ctx,
										),
									);
								}
								return all;
							}, live),
						PAGE_MS,
					),
				),
				set: async (edit, ctx) => {
					await server().root(async (root) => {
						await botHere(edit.coordinator, root);
						await change(edit, person, root);
					}, ctx);
					bell.resolve();
					return null;
				},
				show: ({ coordinator, zone, language }, ctx) =>
					server().root(async (root) => {
						if (!isZone(zone)) throw refused("there is no such time zone");
						const bot = await botHere(coordinator, root);
						const until = Date.now();
						const row = await storedOf(coordinator, root);
						const since = row?.on === true ? row.since : until - DAY_MS;
						const { session } = await targetOf(bot, person, root);
						const about = {
							person,
							zone,
							language,
							since,
							until,
							session,
							inside: null,
							last: row?.last ?? null,
						};
						return (await briefOf(bot, about, server(), root)).brief;
					}, ctx),
			};
		},
		{ admit: admitOwner },
	);
	contribute(host, botsPlugin.id("brief-persons"), (part) => {
		const store = part.get(BriefStore, {});
		part.contribute(PersonsRemoved, async (persons, context) => {
			await store.personsGone({ persons: [...persons] }, context);
		});
	});
	contribute(host, botsPlugin.id("brief-loop"), (part) => {
		const runtime = part.registry(ServerRuntime);
		part.onLive(async (live) => {
			try {
				await giving(live);
			} catch (error) {
				if (live.abortSignal?.aborted !== true) throw error;
			}
		});
		async function giving(live: Context): Promise<void> {
			for (;;) {
				bell = Promise.withResolvers();
				try {
					const server = runtime.value.host;
					await server.root((ctx) => giveBriefs(Date.now(), server, ctx), live);
				} catch (error) {
					live.abortSignal?.throwIfAborted();
					reportError("bots: the briefs", error, live);
				}
				await Promise.race([bell.promise, sleep(TICK_MS, live)]);
			}
		}
	});
}

/** Forgets the brief of a deleted coordinator. Safe to repeat. */
export async function briefGone(coordinator: CoordinatorId, ctx: Call): Promise<void> {
	await (await ctx.get(BriefStore, {})).gone({ coordinator }, ctx);
}
