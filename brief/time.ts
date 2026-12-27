/// <reference lib="esnext.temporal" />
// When a brief is due, pure. A day is a date in the person's own time zone, so that a day of 23 or 25 hours has one too.

/** Whether this machine knows the time zone `zone`. */
export function isZone(zone: string): boolean {
	try {
		Temporal.Instant.fromEpochMilliseconds(0).toZonedDateTimeISO(zone);
		return true;
	} catch {
		return false;
	}
}

/** The date in `zone` at `now`, as 2026-03-29: such texts sort as their days do. */
export const dayAt = (now: number, zone: string): string =>
	Temporal.Instant.fromEpochMilliseconds(now).toZonedDateTimeISO(zone).toPlainDate().toString();

/** When `minute` of `day` is. A time the clocks skip that day comes as much later; of one that comes twice, the first. */
export const dueAt = (day: string, minute: number, zone: string): number =>
	Temporal.PlainDate.from(day).toZonedDateTime({
		timeZone: zone,
		plainTime: new Temporal.PlainTime(Math.floor(minute / 60), minute % 60),
	}).epochMilliseconds;

type When = { readonly minute: number; readonly zone: string; readonly day: string };

/** The day whose brief is due at `now`: only ever today's, and none when `day`, the last one done, is today or later. */
export function dueDay({ minute, zone, day }: When, now: number): string | null {
	const today = dayAt(now, zone);
	return day < today && now >= dueAt(today, minute, zone) ? today : null;
}

/** When the next one comes; in the past while today's is still to come. */
export function nextAt({ minute, zone, day }: When, now: number): number {
	const today = dayAt(now, zone);
	const from = day < today ? today : Temporal.PlainDate.from(day).add({ days: 1 }).toString();
	return dueAt(from, minute, zone);
}
