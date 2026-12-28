/// <reference lib="esnext.temporal" />
// Reads an iCalendar file (RFC 5545) and answers what is on between two days. Every loop is a generator that yields, so that
// a large or hostile file doesn't hold the server. What can't be placed is named, never left out in silence.

/** The longest line kept, once unfolded: what goes beyond it is dropped. */
export const LINE_MAX = 100_000;
/** The most lines kept of one event: one with more can't be read. */
const LINES_MAX = 10_000;
/** The most days looked at for one question, over all events together; a day compared with a list counts for each in it. */
export const WORK_MAX = 2_000_000;
const FOUND_MAX = 5_000;
const MISSING_MAX = 20;
const DAY_MS = 86_400_000;
/** No zone is further from another than this. */
const ZONES_APART = 2;

/** `unknown-repeat`: a rule this reader doesn't know. `too-much`: the limit on the work was reached before it was placed. */
export type Why = "unknown-repeat" | "unknown-time-zone" | "unreadable" | "too-much";
export type Missing = { title: string; at: string; why: Why };
export type Found = { event: Event; allDay: boolean; start: number; from: string; to: string };
export type Between = { found: Found[]; missing: Missing[]; missed: number };

/** A day (counted from 1970) and, unless it is a whole one, a time in a zone; `zone` null: the calendar's own. */
type When = { day: number; time: string | null; zone: string | null };
type Rule = {
	freq: "DAILY" | "WEEKLY" | "MONTHLY" | "YEARLY";
	interval: number;
	count: number;
	weekStart: number;
	months: number[] | null;
	monthDays: number[] | null;
	days: { nth: number; day: number }[] | null;
	positions: number[] | null;
};
export type Event = {
	uid: string;
	title: string;
	place: string;
	description: string;
	cancelled: boolean;
	start: When | null;
	/** Exact, in milliseconds; for whole days a number of them; or as written, to be added to the local time. */
	length: { ms: number } | { days: number } | { duration: string };
	/** `unknown`: it repeats by a rule this reader doesn't know. */
	rule: Rule | "unknown" | null;
	until: When | null;
	added: When[];
	/** The occurrences taken out; an occurrence with an event of its own is one. */
	out: When[];
	replaces: When | null;
	bad: Why | null;
	/** The first and the last day one can begin on, its rule aside; without an end where what was written can't tell. */
	first: number;
	last: number;
};

const isoOf = (day: number) => new Date(day * DAY_MS).toISOString().slice(0, 10);
const dayOf = (iso: string) => Date.parse(iso) / DAY_MS;
const writtenOf = ({ day, time }: When) => (time === null ? isoOf(day) : `${isoOf(day)}T${time.slice(0, 5)}`);
/** RFC 5545, 3.3.5: a time the clocks skip counts from before the gap, of one that comes twice the first is meant. */
const zoned = ({ day, time }: When, zone: string) =>
	Temporal.PlainDateTime.from(`${isoOf(day)}T${time}`).toZonedDateTime(zone, { disambiguation: "compatible" });

function whenOf(value: string, zone: string | null): When {
	const [, y, m, d, time, z] = /^(\d{4})(\d\d)(\d\d)(?:T(\d{6})(Z)?)?$/.exec(value) ?? [];
	const day = dayOf(`${y}-${m}-${d}`);
	if (Number.isNaN(day) || Number(y) < 1000 || isoOf(day) !== `${y}-${m}-${d}`) throw new Error("no such day");
	if (time === undefined) return { day, time: null, zone: null };
	const [h, min, s] = [time.slice(0, 2), time.slice(2, 4), time.slice(4)];
	if (Number(h) > 23 || Number(min) > 59 || Number(s) > 60) throw new Error("no such time");
	return { day, time: `${h}:${min}:${s === "60" ? "59" : s}`, zone: z === undefined ? zone : "UTC" };
}

const WEEKDAYS = ["SU", "MO", "TU", "WE", "TH", "FR", "SA"];
const weekdayOf = (day: number) => (((day + 4) % 7) + 7) % 7;

function numbers(value: string, most: number, signed = false): number[] {
	const all = value.split(",").map((text) => {
		const n = Number(text);
		if (!/^[+-]?\d{1,6}$/.test(text) || n === 0 || Math.abs(n) > most || (n < 0 && !signed))
			throw new Error("no such number");
		return n;
	});
	return [...new Set(all)];
}

/** The rule as written; `unknown` when a part of it is none this reader knows. */
function ruleOf(value: string): Rule | "unknown" {
	try {
		const written = value.split(";").map((part) => part.toUpperCase().split("=", 2) as [string, string]);
		const parts = new Map(written);
		if (parts.size !== written.length) return "unknown";
		const take = (name: string) => {
			const part = parts.get(name);
			parts.delete(name);
			return part;
		};
		const list = (name: string, most: number, signed = false) => {
			const part = take(name);
			return part === undefined ? null : numbers(part, most, signed);
		};
		take("UNTIL");
		const freq = take("FREQ") as Rule["freq"];
		const weekStart = WEEKDAYS.indexOf(take("WKST") ?? "MO");
		const byDay = take("BYDAY");
		const rule: Rule = {
			freq,
			interval: list("INTERVAL", 999_999)?.[0] ?? 1,
			count: list("COUNT", 999_999)?.[0] ?? Number.POSITIVE_INFINITY,
			weekStart,
			months: list("BYMONTH", 12),
			monthDays: list("BYMONTHDAY", 31, true),
			days:
				byDay === undefined
					? null
					: [...new Set(byDay.split(","))].map((text) => {
							const [, nth, name] = /^([+-]?\d{1,2})?([A-Z]{2})$/.exec(text)!;
							const day = WEEKDAYS.indexOf(name!);
							if (day < 0) throw new Error("no such day");
							return { nth: Number(nth ?? 0), day };
						}),
			positions: list("BYSETPOS", 366, true),
		};
		const inMonths = freq === "MONTHLY" || freq === "YEARLY";
		const known =
			parts.size === 0 &&
			(inMonths || freq === "DAILY" || freq === "WEEKLY") &&
			weekStart >= 0 &&
			(inMonths || !rule.days?.some(({ nth }) => nth !== 0)) &&
			!(freq === "WEEKLY" && rule.monthDays !== null);
		return known ? rule : "unknown";
	} catch {
		return "unknown";
	}
}

type Property = { name: string; params: Map<string, string>; value: string; cut: boolean };

/** A line without a value counts as cut, and so does one with another sign than `:` or `;` after its name. */
function propertyOf(line: string, cut: boolean): Property {
	// A file may begin with the mark of its encoding.
	const [start] = /^(?:\xef\xbb\xbf)?[A-Z\d-]*/i.exec(line)!;
	if (!/^[:;]/.test(line.slice(start.length)))
		return { name: start.toUpperCase(), params: new Map(), value: line.slice(start.length), cut: true };
	const marks: number[] = [];
	let quoted = false;
	let at = 0;
	for (; at < line.length; at++) {
		const mark = line[at];
		if (mark === '"') quoted = !quoted;
		else if (!quoted && mark === ";") marks.push(at);
		else if (!quoted && mark === ":") break;
	}
	const params = new Map<string, string>();
	for (const [i, from] of marks.entries()) {
		const [name, value = ""] = line.slice(from + 1, marks[i + 1] ?? at).split("=", 2);
		params.set(name!.toUpperCase(), value.replaceAll('"', ""));
	}
	return {
		name: line.slice(0, marks[0] ?? at).toUpperCase(),
		params,
		value: line.slice(at + 1),
		cut: cut || at === line.length,
	};
}

/** The lines were taken as bytes, for one may be folded inside a letter. */
const textOf = (bytes: string) =>
	Buffer.from(bytes, "latin1")
		.toString("utf8")
		.replace(/\\([nN\\;,])/g, (_all, mark: string) => (mark === "n" || mark === "N" ? "\n" : mark));

const KEPT = new Set(
	["UID", "SUMMARY", "LOCATION", "DESCRIPTION", "STATUS", "DTSTART", "DTEND", "DURATION", "RECURRENCE-ID"].concat([
		...["RRULE", "RDATE", "EXDATE", "EXRULE"],
	]),
);
const TEXTS = new Set(["UID", "SUMMARY", "LOCATION", "DESCRIPTION"]);

function* eventOf(properties: readonly Property[]): Generator<undefined, Event> {
	const last = (name: string) => properties.findLast((one) => one.name === name);
	const text = (name: string) => textOf(last(name)?.value ?? "");
	const event: Event = {
		...{ uid: text("UID"), title: text("SUMMARY"), place: text("LOCATION"), description: text("DESCRIPTION") },
		...{ cancelled: last("STATUS")?.value.toUpperCase() === "CANCELLED", start: null, length: { ms: 0 }, rule: null },
		...{ until: null, added: [], out: [], replaces: null, bad: null, first: 0, last: 0 },
	};
	const when = ({ params, value }: Property) => whenOf(value.trim(), params.get("TZID") ?? null);
	/** It may be on at any time after its first day, or `ever`: before that too. */
	const open = (ever: boolean) => {
		event.last = Number.POSITIVE_INFINITY;
		if (ever) event.first = Number.NEGATIVE_INFINITY;
	};
	const unreadable = () => {
		event.bad = "unreadable";
	};
	let start: When;
	try {
		start = when(last("DTSTART")!);
	} catch {
		unreadable();
		return event;
	}
	event.start = start;
	event.first = start.day;
	event.last = start.day;
	const [rule, second] = properties.filter(({ name }) => name === "RRULE");
	if (rule !== undefined) {
		event.rule = second === undefined ? ruleOf(rule.value) : "unknown";
		const [until, other] = rule.value.split(";").filter((part) => /^UNTIL=/i.test(part));
		if (until === undefined || other !== undefined || second !== undefined) open(false);
		else
			try {
				event.until = whenOf(until.slice("UNTIL=".length).trim(), start.zone);
				event.last = Math.max(start.day, event.until.day + ZONES_APART);
			} catch {
				unreadable();
				open(false);
			}
	}
	const id = last("RECURRENCE-ID");
	if (id !== undefined) {
		try {
			event.replaces = when(id);
		} catch {
			unreadable();
		}
		if (id.params.has("RANGE")) {
			event.bad ??= "unknown-repeat";
			open(false);
		}
	}
	for (const one of properties) {
		if (one.name === "EXRULE") event.rule = "unknown";
		if (one.name !== "RDATE" && one.name !== "EXDATE") continue;
		for (const value of one.value.split(",")) {
			yield;
			try {
				if (one.name === "EXDATE") event.out.push(when({ ...one, value }));
				else if (value.includes("/")) {
					event.rule = "unknown";
					open(true);
				} else {
					const added = when({ ...one, value });
					event.added.push(added);
					event.first = Math.min(event.first, added.day);
					event.last = Math.max(event.last, added.day);
				}
			} catch {
				unreadable();
				if (one.name === "RDATE") open(true);
			}
		}
	}
	try {
		const { length, bad } = lengthOf(start, last("DTEND"), last("DURATION"), when);
		event.length = length;
		event.bad ??= bad;
	} catch {
		unreadable();
		open(false);
	}
	if (properties.some(({ name, cut }) => cut && !TEXTS.has(name))) {
		unreadable();
		open(true);
	}
	return event;
}

function lengthOf(
	start: When,
	end: Property | undefined,
	duration: Property | undefined,
	when: (of: Property) => When,
): Pick<Event, "length" | "bad"> {
	const of = (length: Event["length"]) => ({ length, bad: null });
	if (end !== undefined) {
		const to = when(end);
		if (start.time === null || to.time === null) {
			if (start.time !== to.time || to.day < start.day) throw new Error("no such length");
			return of({ days: Math.max(1, to.day - start.day) });
		}
		// At most so long, whatever the zones are.
		if (!isZone(start.zone) || !isZone(to.zone))
			return { length: { days: Math.max(0, to.day - start.day) + ZONES_APART }, bad: "unknown-time-zone" };
		// Both in the calendar's own zone: the difference is as in any, but for a change of the clocks between them.
		const at = (one: When) => zoned(one, one.zone ?? "UTC").epochMilliseconds;
		if (at(to) < at(start)) throw new Error("no such length");
		return of({ ms: at(to) - at(start) });
	}
	if (duration === undefined) return of(start.time === null ? { days: 1 } : { ms: 0 });
	const written = Temporal.Duration.from(duration.value.trim());
	if (written.sign < 0 || written.years !== 0 || written.months !== 0) throw new Error("no such length");
	const long = written.with({ weeks: 0, days: written.weeks * 7 + written.days });
	if (long.total("days") > 3_660_000) throw new Error("no such length");
	return of(start.time === null ? { days: Math.max(1, long.days) } : { duration: long.toString() });
}

function isZone(zone: string | null): boolean {
	if (zone === null) return true;
	try {
		Temporal.Instant.fromEpochMilliseconds(0).toZonedDateTimeISO(zone);
		return true;
	} catch {
		return false;
	}
}

/** One file, fed in the pieces it comes in. */
export class CalendarFile {
	readonly events: Event[] = [];
	/** The calendar's own zone, when it names one there is. */
	zone: string | null = null;
	#rest = "";
	#line: { text: string; cut: boolean } | null = null;
	/** What begins or ends somewhere can't be told. */
	#broken = false;
	/** What is open around the line, the event's own lines, and how many of its parts are open that aren't its own. */
	#open: "nothing" | "calendar" | "event" | "other" | "over" = "nothing";
	#properties: Property[] = [];
	#depth = 0;

	*feed(bytes: Uint8Array): Generator<undefined, void> {
		const text = this.#rest + Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString("latin1");
		let from = 0;
		for (let end = text.indexOf("\n"); end >= 0; end = text.indexOf("\n", from)) {
			yield;
			yield* this.#take(text.slice(from, text[end - 1] === "\r" ? Math.max(from, end - 1) : end));
			from = end + 1;
		}
		// Of a line without an end only so much is kept that it still counts as too long.
		this.#rest = text.slice(from, from + LINE_MAX + 2);
	}

	/** Whether that was a whole calendar. */
	*end(): Generator<undefined, boolean> {
		yield* this.#take(this.#rest);
		yield* this.#take("");
		return this.#open === "over" && !this.#broken;
	}

	*#take(line: string): Generator<undefined, void> {
		if ((line[0] === " " || line[0] === "\t") && this.#line !== null) {
			const { text, cut } = this.#line;
			const room = LINE_MAX - text.length;
			this.#line = { text: room > 0 ? text + line.slice(1, room + 1) : text, cut: cut || line.length - 1 > room };
			return;
		}
		const whole = this.#line;
		this.#line = { text: line.slice(0, LINE_MAX), cut: line.length > LINE_MAX };
		if (whole === null || whole.text === "") return;
		yield* this.#read(propertyOf(whole.text, whole.cut));
	}

	*#read(property: Property): Generator<undefined, void> {
		const { name, value, cut } = property;
		const what = value.trim().toUpperCase();
		if (cut && (name === "BEGIN" || name === "END") && what.startsWith("=")) this.#broken = true;
		if (this.#open === "nothing" || this.#open === "over") {
			if (name.endsWith("BEGIN") && what === "VCALENDAR") this.#open = "calendar";
		} else if (this.#open === "calendar") {
			if (name === "BEGIN") {
				this.#open = what === "VEVENT" ? "event" : "other";
				this.#depth = 0;
				this.#properties = [];
			} else if (name === "END" && what === "VCALENDAR") this.#open = "over";
			else if (name === "X-WR-TIMEZONE" && isZone(value.trim())) this.zone = value.trim();
		} else if (name === "BEGIN") this.#depth++;
		else if (name === "END" && this.#depth > 0) this.#depth--;
		else if (name === "END") {
			if (this.#open === "event") this.events.push(yield* eventOf(this.#properties));
			this.#open = "calendar";
			this.#properties = [];
		} else if (this.#open === "event" && this.#depth === 0 && KEPT.has(name)) {
			if (this.#properties.length < LINES_MAX) this.#properties.push(property);
			else this.#properties[LINES_MAX] = { name: "", params: new Map(), value: "", cut: true };
		}
	}
}

/** The days on which `rule` has it happen, from `lo` to `hi`; null once there is no work left. `start` is always one. */
function* daysOf(
	rule: Rule,
	start: number,
	[lo, hi]: readonly [number, number],
	work: { left: number },
): Generator<undefined, number[] | null> {
	const { freq, interval, months, monthDays, days, positions } = rule;
	const first = new Date(start * DAY_MS);
	const [year, month, monthDay] = [first.getUTCFullYear(), first.getUTCMonth(), first.getUTCDate()];
	const at = (y: number, m: number) => Date.UTC(y, m, 1) / DAY_MS;
	const week = start - ((weekdayOf(start) - rule.weekStart + 7) % 7);
	const low = new Date(Math.max(lo, start) * DAY_MS);
	const away = { DAILY: low.getTime() / DAY_MS - start, WEEKLY: (low.getTime() / DAY_MS - week) / 7 }[freq as "DAILY"];
	const monthsAway = (low.getUTCFullYear() - year) * 12 + low.getUTCMonth() - month;
	const skipped = Math.floor((away ?? (freq === "MONTHLY" ? monthsAway : low.getUTCFullYear() - year)) / interval);
	const inMonth = freq === "MONTHLY" || months !== null;
	const isDay = (day: number): boolean => {
		const date = new Date(day * DAY_MS);
		const [y, m, d] = [date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()];
		if (months !== null && !months.includes(m + 1)) return false;
		const length = at(y, m + 1) - at(y, m);
		if (monthDays !== null && !monthDays.some((n) => (n > 0 ? n : length + 1 + n) === d)) return false;
		if (days !== null) {
			const [from, size] = inMonth ? [at(y, m), length] : [at(y, 0), at(y + 1, 0) - at(y, 0)];
			const before = Math.floor((day - from) / 7) + 1;
			const after = -Math.floor((from + size - 1 - day) / 7) - 1;
			return days.some(
				(one) => one.day === weekdayOf(day) && (one.nth === 0 || one.nth === before || one.nth === after),
			);
		}
		if (monthDays !== null || freq === "DAILY") return true;
		if (freq === "WEEKLY") return weekdayOf(day) === weekdayOf(start);
		return d === monthDay && (freq === "MONTHLY" || months !== null || m === month);
	};
	/** What a day costs: it is compared with each in the lists. */
	const each = 1 + (monthDays?.length ?? 0) + (days?.length ?? 0);
	const placed = positions && new Set(positions);
	const found = start >= lo && start <= hi ? [start] : [];
	let count = 1;
	// How often it happened before is counted only where that matters.
	for (let n = rule.count === Number.POSITIVE_INFINITY ? Math.max(0, skipped) : 0; count < rule.count; n++) {
		yield;
		const step = n * interval;
		const parts: [number, number][] = [];
		if (freq === "DAILY") parts.push([start + step, 1]);
		else if (freq === "WEEKLY") parts.push([week + step * 7, 7]);
		else if (freq === "MONTHLY")
			parts.push([at(year, month + step), at(year, month + step + 1) - at(year, month + step)]);
		else if (months === null && days === null && monthDays === null) parts.push([at(year + step, month), 31]);
		else if (months !== null)
			for (const m of new Set(months))
				parts.push([at(year + step, m - 1), at(year + step, m) - at(year + step, m - 1)]);
		else parts.push([at(year + step, 0), at(year + step + 1, 0) - at(year + step, 0)]);
		// Also past the last date there is, where a day is no number.
		if (!((freq === "YEARLY" ? at(year + step, 0) : parts[0]![0]) <= hi)) break;
		let set: number[] = [];
		for (const [from, size] of parts) {
			work.left -= size * each;
			for (let day = from; day < from + size; day++) if (isDay(day)) set.push(day);
		}
		if (work.left < 0) return null;
		set.sort((a, b) => a - b);
		if (placed !== null) set = set.filter((_, i) => placed.has(i + 1) || placed.has(i - set.length));
		for (const day of set) {
			if (day <= start) continue;
			if (++count > rule.count) break;
			if (day >= lo && day <= hi) found.push(day);
		}
	}
	return found;
}

/**
 * What is on from the day `from` to the day `to`, both included, as days are in `zone`, the earliest first. `missing`: the
 * first of those that may be on then and couldn't be placed; `missed`: how many there are.
 */
export function* between(
	{ events }: Pick<CalendarFile, "events">,
	{ from, to, zone }: { from: string; to: string; zone: string },
): Generator<undefined, Between> {
	const [first, last] = [dayOf(from), dayOf(to)];
	const midnight = (day: number) => zoned({ day, time: "00:00:00", zone }, zone).epochMilliseconds;
	const [begins, ends] = [midnight(first), midnight(last + 1)];
	const answer: Between = { found: [], missing: [], missed: 0 };
	const work = { left: WORK_MAX };
	const zones = new Map<string, boolean>();
	const known = (name: string | null): boolean => {
		if (name === null) return true;
		const has = zones.get(name) ?? isZone(name);
		zones.set(name, has);
		return has;
	};
	const miss = ({ title, start }: Event, why: Why) => {
		answer.missed++;
		if (answer.missing.length < MISSING_MAX)
			answer.missing.push({ title, at: start === null ? "" : writtenOf(start), why });
	};
	const shown = (ms: number) =>
		Temporal.Instant.fromEpochMilliseconds(ms)
			.toZonedDateTimeISO(zone)
			.toString({ smallestUnit: "minute", timeZoneName: "never" });
	const replaced = new Map<string, When[]>();
	for (const { uid, replaces } of events) {
		yield;
		if (replaces === null) continue;
		const all = replaced.get(uid);
		if (all === undefined) replaced.set(uid, [replaces]);
		else all.push(replaces);
	}
	/** By its own day and by its moment: an occurrence may be named either way. */
	const keyOf = (when: When) =>
		when.time === null ? `${when.day}` : `@${zoned(when, when.zone ?? zone).epochMilliseconds}`;
	for (const event of events) {
		yield;
		const { start, length, rule, until } = event;
		if (event.cancelled) continue;
		if (start === null) {
			miss(event, "unreadable");
			continue;
		}
		const long =
			"days" in length
				? length.days
				: "ms" in length
					? length.ms / DAY_MS
					: Temporal.Duration.from(length.duration).total("days");
		const window = [first - Math.ceil(long) - ZONES_APART, last + ZONES_APART] as const;
		const repeats = rule !== null || event.added.length > 0;
		// None of it can be on then.
		if (event.first > window[1] || event.last < window[0]) continue;
		if (event.bad !== null || rule === "unknown") {
			miss(event, event.bad ?? "unknown-repeat");
			continue;
		}
		if (repeats && work.left < 0) {
			miss(event, "too-much");
			continue;
		}
		if (![start, ...(until === null ? [] : [until])].every((one) => known(one.zone))) {
			miss(event, "unknown-time-zone");
			continue;
		}
		const days = rule === null ? [start.day] : yield* daysOf(rule, start.day, window, work);
		if (days === null) {
			miss(event, "too-much");
			continue;
		}
		const occurrences: When[] = [];
		for (const day of days) {
			const one = { ...start, day };
			if (until !== null && day >= until.day - 1) {
				// A day alone, or beside whole days, is meant as a day; else to the moment.
				const late =
					until.time === null || start.time === null
						? day > until.day
						: zoned(one, start.zone ?? zone).epochMilliseconds >
							zoned(until, until.zone ?? zone).epochMilliseconds;
				if (late && day !== start.day) continue;
			}
			occurrences.push(one);
		}
		const out = new Set<string>();
		let bad: Why | null = null;
		if (repeats) {
			for (const one of event.added) {
				yield;
				work.left -= 5;
				if (!known(one.zone)) bad = "unknown-time-zone";
				else if (one.day >= window[0] && one.day <= window[1]) occurrences.push(one);
			}
			for (const all of [event.out, (event.replaces === null && replaced.get(event.uid)) || []])
				for (const one of all) {
					yield;
					work.left -= 5;
					if (work.left < 0) break;
					if (!known(one.zone)) bad = "unknown-time-zone";
					else out.add(keyOf(one));
				}
		}
		if (bad !== null || (repeats && work.left < 0)) {
			miss(event, bad ?? "too-much");
			continue;
		}
		const seen = new Set<string>();
		for (const one of occurrences) {
			yield;
			const key = keyOf(one);
			if (seen.has(key) || out.has(key) || out.has(`${one.day}`)) continue;
			seen.add(key);
			if (answer.found.length === FOUND_MAX) {
				miss(event, "too-much");
				break;
			}
			if (one.time === null) {
				const days = "days" in length ? length.days : 1;
				if (one.day > last || one.day + days <= first) continue;
				const [from, to] = [isoOf(one.day), isoOf(one.day + days - 1)];
				answer.found.push({ event, allDay: true, start: midnight(one.day), from, to });
				continue;
			}
			const at = zoned(one, one.zone ?? zone);
			const from = at.epochMilliseconds;
			const to =
				"duration" in length ? at.add(length.duration).epochMilliseconds : from + ("ms" in length ? length.ms : 0);
			if (from >= ends || (to <= begins && !(to === from && from === begins))) continue;
			answer.found.push({ event, allDay: false, start: from, from: shown(from), to: shown(to) });
		}
	}
	answer.found.sort((a, b) => a.start - b.start || Number(b.allDay) - Number(a.allDay));
	return answer;
}
