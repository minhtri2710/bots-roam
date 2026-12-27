// A coordinator's calendar on the server: the link in Pi's Secrets, the calendar in memory for a short while, and who may read
// it: the agent of a session that took the coordinator on and that only the person who connected it can open.
import {
	allow,
	type Ctx,
	constant,
	contribute,
	deny,
	type EpochMs,
	epochNow,
	type FacetHost,
	invalid,
	type PiRoamPrincipal,
	type SessionId,
} from "@earendil-works/pi-roam/v1";
import { admitOwner, callerOfPrincipal, PersonsRemoved, ServerRuntime } from "@earendil-works/pi-roam/v1/server";
import { Secrets, withSecret } from "@earendil-works/pi-roam/v1/server/secrets";
import { onlyPerson } from "../about/server.ts";
import { AboutStore } from "../about/store.ts";
import type { CoordinatorId } from "../contract.ts";
import { botsPlugin } from "../plugin.ts";
import { BotsStore } from "../src/store.ts";
import { block, line } from "../src/words.ts";
import {
	AHEAD_DAYS,
	CalendarLink,
	CalendarReader,
	type CalendarSeen,
	DAYS_MAX,
	EVENTS_MAX,
	type Problem,
	type Status,
} from "./contract.ts";
import { addressIn, fetchCalendar, TIME_MAX_MS } from "./fetch.ts";
import { between, type CalendarFile } from "./ical.ts";
import { messages } from "./messages.ts";
import { paced } from "./pace.ts";
import { CalendarStore, serveCalendarStore } from "./store.ts";

type Call = Ctx<PiRoamPrincipal>;
const refused = (text: string) => invalid("args", `bots: ${text}`);

const FRESH_MS = 10 * 60_000;
/** How soon a calendar that couldn't be read is asked for again. */
const AGAIN_MS = 60_000;
const DAY_MS = 86_400_000;
const TITLE_MAX = 200;
const DESCRIPTION_MAX = 1_000;
const NEW: Status = { at: null, problem: null, missed: 0, whys: [] };

/** What is held of one link, in memory alone. */
type Kept = {
	readonly token: string;
	readonly left: AbortController;
	/** `missed` and `whys`: of the days ahead when it was read. */
	read: ({ file: CalendarFile; at: EpochMs } & Pick<Status, "missed" | "whys">) | null;
	triedAt: number;
	problem: Problem | null;
	loading: Promise<void> | null;
};
const kept = new Map<CoordinatorId, Kept>();
const drop = (coordinator: CoordinatorId) => {
	kept.get(coordinator)?.left.abort();
	kept.delete(coordinator);
};

const works = () => typeof Temporal !== "undefined";
const zoneOf = (file: CalendarFile) => file.zone ?? Temporal.Now.timeZoneId();
const todayIn = (zone: string) => Temporal.Now.plainDateISO(zone).toString();
const plus = (day: string, days: number) => new Date(Date.parse(day) + days * DAY_MS).toISOString().slice(0, 10);

const linkOf = async (coordinator: CoordinatorId, root: Call) =>
	(await (await root.get(CalendarStore, {})).links.of.page({ coordinator }, 1, root)).items[0];
const coordinatorOf = async (session: SessionId, root: Call): Promise<CoordinatorId | undefined> =>
	(await (await root.get(BotsStore, {})).sessions.of.page({ session }, 1, root)).items[0]?.coordinator;

/** The calendar as it is kept, fetched before when that is due or `now`. */
async function load(link: { coordinator: CoordinatorId; token: string }, now: boolean, root: Call): Promise<Kept> {
	const { coordinator, token } = link;
	let one = kept.get(coordinator);
	if (one?.token !== token) {
		drop(coordinator);
		one = { token, left: new AbortController(), read: null, triedAt: 0, problem: null, loading: null };
		kept.set(coordinator, one);
	}
	const mine = one;
	while (mine.loading !== null)
		try {
			await mine.loading;
			return mine;
		} catch {
			// Who had it read left: it is read for this one.
			root.abortSignal?.throwIfAborted();
		}
	const wait = mine.problem === null ? FRESH_MS : AGAIN_MS;
	if (now || Date.now() - mine.triedAt >= wait) {
		mine.loading = refresh(mine, coordinator, root).finally(() => {
			mine.loading = null;
		});
		await mine.loading;
	}
	return mine;
}

async function refresh(one: Kept, coordinator: CoordinatorId, root: Call): Promise<void> {
	const { token } = one;
	const late = AbortSignal.timeout(TIME_MAX_MS);
	const left = AbortSignal.any([one.left.signal, ...(root.abortSignal ? [root.abortSignal] : [])]);
	let address: string | null = null;
	try {
		address = await withSecret(
			await root.get(Secrets, {}),
			{ thing: coordinator, token },
			(bytes) => new TextDecoder().decode(bytes),
			root,
		);
	} catch {
		root.abortSignal?.throwIfAborted();
	}
	let got = address === null ? "lost" : await fetchCalendar(address, { late, left });
	if (typeof got !== "string") {
		const zone = zoneOf(got);
		const from = todayIn(zone);
		const ahead = { from, to: plus(from, AHEAD_DAYS), zone };
		try {
			const { missed, missing } = await paced(between(got, ahead), AbortSignal.any([late, left]));
			one.read = { file: got, at: epochNow(), missed, whys: [...new Set(missing.map(({ why }) => why))] };
		} catch (error) {
			if (!late.aborted && !left.aborted) throw error;
			got = "slow";
		}
	}
	root.abortSignal?.throwIfAborted();
	if (one.left.signal.aborted) return;
	one.triedAt = Date.now();
	one.problem = typeof got === "string" ? got : null;
	const { at = null, missed = 0, whys = [] } = one.read ?? {};
	const status: Status = { at, problem: one.problem, missed, whys };
	await (await root.get(CalendarStore, {})).say({ coordinator, token, status }, root);
}

async function remove(coordinator: CoordinatorId, root: Call): Promise<void> {
	await (await root.get(Secrets, {})).keepOnly({ thing: coordinator }, root);
	await calendarGone(coordinator, root);
}

/** The coordinator is deleted, and its secrets with it. */
export async function calendarGone(coordinator: CoordinatorId, root: Call): Promise<void> {
	await (await root.get(CalendarStore, {})).remove({ coordinator }, root);
	drop(coordinator);
}

/** Whether event text may be in what the session's agent says or asks for: for good, since it stays in the conversation. */
export const hasReadCalendar = async (session: SessionId, root: Call): Promise<boolean> =>
	(await (await root.get(CalendarStore, {})).readBy({ session }, root)) !== null;

const PROBLEM: Record<Problem, string> = {
	offline: "Google can't be reached from this Pi",
	slow: "reading it took too long",
	refused: "Google refused the link: it may have been reset",
	moved: "Google sent the request elsewhere, which isn't followed",
	failed: "Google answered with an error",
	"too-large": "the calendar is too large to read",
	"not-calendar": "what came isn't a whole calendar",
	lost: "the link can't be read from Pi's Secrets: it has to be pasted again",
};
const ago = (ms: number) => {
	const minutes = Math.round(ms / 60_000);
	if (minutes < 1) return "less than a minute ago";
	return minutes < 120 ? `${minutes} min ago` : `${Math.round(minutes / 60)} hours ago`;
};
const isDay = (day: string) => /^\d{4}-\d\d-\d\d$/.test(day) && !Number.isNaN(Date.parse(day)) && plus(day, 0) === day;
const short = (text: string) => {
	const one = line(text);
	return one.length > TITLE_MAX ? `${one.slice(0, TITLE_MAX)} [cut]` : one;
};

type Read = { session: SessionId; run: string; from?: string; to?: string; descriptions?: boolean };

/** What is on between two days, in the calendar of the session's coordinator. Refused where others could read it. */
async function read({ session, run, from, to, descriptions = false }: Read, root: Call): Promise<CalendarSeen> {
	const coordinator = await coordinatorOf(session, root);
	if (coordinator === undefined) throw refused("only a session that took a coordinator on reads a calendar");
	const link = await linkOf(coordinator, root);
	if (link === undefined)
		throw refused("no calendar is connected: the owner of this Pi connects one on the coordinator's page in Bots");
	const checkOpen = async () => {
		if ((await onlyPerson(session, root)) !== link.person)
			throw refused(
				"the calendar is read only in a session that nobody but the person who connected it can open, with nothing Private from it up to Pi",
			);
	};
	await checkOpen();
	if (!works()) throw refused("the Node that runs this Pi has no Temporal, which reading a calendar needs");
	const { read, problem } = await load(link, false, root);
	if (read === null)
		throw refused(
			`the calendar couldn't be read, so nothing is known of these days: ${PROBLEM[problem ?? "failed"]}`,
		);
	const { file, at } = read;
	const zone = zoneOf(file);
	const today = todayIn(zone);
	const first = from ?? today;
	const last = to ?? first;
	if (!isDay(first) || !isDay(last) || last < first)
		throw refused("from and to are days such as 2026-01-31, in order");
	if (plus(first, DAYS_MAX) <= last) throw refused(`at most ${DAYS_MAX} days at once`);
	const late = AbortSignal.timeout(TIME_MAX_MS);
	const signal = AbortSignal.any([late, ...(root.abortSignal ? [root.abortSignal] : [])]);
	const { found, missing, missed } = await paced(between(file, { from: first, to: last, zone }), signal).catch(
		(error: unknown) => {
			root.abortSignal?.throwIfAborted();
			throw late.aborted
				? refused("going through the calendar took too long, so nothing is known of these days")
				: error;
		},
	);
	// Before a word of it is told. Dream Mode leaves out a session that was told something of one person's own.
	await (await root.get(CalendarStore, {})).note({ session, run }, root);
	await (await root.get(AboutStore, {})).tell({ session }, root);
	// Reading took a while: somebody may have been let in, or the calendar removed.
	await checkOpen();
	if ((await linkOf(coordinator, root))?.token !== link.token) throw refused("the calendar was removed or replaced");
	const more = found.length - EVENTS_MAX;
	const notes = [`Read from Google ${ago(Date.now() - at)}.`];
	if (problem !== null) notes.push(`It may have changed since, and can't be read now: ${PROBLEM[problem]}.`);
	if (more > 0) notes.push(`${more} later events are left out: ask for fewer days.`);
	if (missed > 0)
		notes.push(
			`Events that may be on then and couldn't be placed: ${missed} (the first are in unplaced). Never call these days free.`,
		);
	return {
		...{ today, zone, complete: more <= 0 && missed === 0 && problem === null, notes },
		events: found.slice(0, EVENTS_MAX).map(({ event, from, to, allDay }) => ({
			...{ from, to, allDay, title: short(event.title), place: short(event.place) },
			...(descriptions && event.description !== "" && { description: block(event.description, DESCRIPTION_MAX) }),
		})),
		unplaced: missing.map(({ title, at, why }) => ({ title: short(title), at, why })),
	};
}

/**
 * What is on today, for a text the plugin sends to `session`, such as a morning brief; the session counts as one that read
 * the calendar from then on. Null while its coordinator has no calendar. It refuses where the tool does.
 */
export async function eventsOfToday(session: SessionId, root: Call): Promise<CalendarSeen | null> {
	const coordinator = await coordinatorOf(session, root);
	if (coordinator === undefined || (await linkOf(coordinator, root)) === undefined) return null;
	return read({ session, run: "" }, root);
}

export function serveCalendar(host: FacetHost<PiRoamPrincipal>): void {
	serveCalendarStore(host);
	host.serve(
		CalendarLink,
		({ coordinator }, principal, _admitted, self) => {
			const caller = callerOfPrincipal(principal);
			if (caller.kind !== "person") throw refused("people only");
			const { person } = caller;
			const runtime = self.registry(ServerRuntime);
			const rows = self.liveQuery(self.get(CalendarStore, {}).links.of, { coordinator }, { first: 1 });
			const asServer = (act: (root: Call) => Promise<unknown>, ctx: Call) =>
				runtime.value.host.root(async (root) => {
					await act(root);
					return null;
				}, ctx);
			return {
				link: self.derive([rows], ([now]) => {
					const row = now.rows[0];
					return row === undefined ? null : { person: row.person, status: row.status };
				}),
				works: constant(works()),
				connect: ({ link }, ctx) => {
					const address = addressIn(link);
					if (address === null)
						throw invalid("args", "bots: this isn't the secret iCal address of a Google calendar", {
							message: messages.message("notAnAddress"),
						});
					return asServer(async (root) => {
						const secrets = await root.get(Secrets, {});
						const value = new TextEncoder().encode(address);
						const token = await secrets.put({ thing: coordinator, value }, root);
						await (await root.get(CalendarStore, {})).connect({ coordinator, person, token, status: NEW }, root);
						await secrets.keepOnly({ thing: coordinator, tokens: [token] }, root);
						if (works()) await load({ coordinator, token }, true, root);
					}, ctx);
				},
				test: (_args, ctx) =>
					asServer(async (root) => {
						const link = await linkOf(coordinator, root);
						if (link !== undefined && works()) await load(link, true, root);
					}, ctx),
				remove: (_args, ctx) => asServer((root) => remove(coordinator, root), ctx),
			};
		},
		{ admit: admitOwner, untraced: true },
	);
	host.serve(
		CalendarReader,
		(_params, principal, _admitted, self) => {
			const runtime = self.registry(ServerRuntime);
			const asServer = <A>(act: (session: SessionId, root: Call) => Promise<A>, ctx: Call) => {
				if (principal.kind !== "worker") throw refused("a session's worker asks this");
				const { session } = principal;
				return runtime.value.host.root((root) => act(session, root), ctx);
			};
			return {
				read: ({ persons, ...args }, ctx) =>
					asServer(async (session, root) => {
						const only = persons.length === 0 ? null : await onlyPerson(session, root);
						if (only !== null && persons.some((one) => one !== only))
							throw refused("somebody else's message is in this run: the calendar isn't read in it");
						return read({ session, ...args }, root);
					}, ctx),
				wasRead: ({ run }, ctx) =>
					asServer(async (session, root) => {
						const last = await (await root.get(CalendarStore, {})).readBy({ session }, root);
						return last === null ? "never" : last === run ? "now" : "before";
					}, ctx),
			};
		},
		{
			admit: (_params, principal) =>
				constant(principal.kind === "worker" ? allow({}) : deny("bots: a session's worker asks this")),
		},
	);
	contribute(host, botsPlugin.id("calendar"), (self) => {
		const runtime = self.registry(ServerRuntime);
		self.contribute(PersonsRemoved, async (persons, context) => {
			await runtime.value.host.root(async (root) => {
				const { links } = await root.get(CalendarStore, {});
				for (const person of persons)
					for (;;) {
						const { items } = await links.ofPerson.page({ person }, 100, root);
						if (items.length === 0) break;
						for (const { coordinator } of items) await remove(coordinator, root);
					}
			}, context);
		});
	});
}
