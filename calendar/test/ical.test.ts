// The iCal reader. The dates of the repeating events are those RFC 5545 prints in section 3.8.5.3; the others are in the form
// Google exports.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { type Between, between, CalendarFile, LINE_MAX } from "../ical.ts";
import { paced } from "../pace.ts";

function done<T>(steps: Generator<undefined, T>): T {
	for (;;) {
		const { done, value } = steps.next();
		if (done) return value;
	}
}
const file = (lines: string[], zone = "America/New_York") =>
	["BEGIN:VCALENDAR", "VERSION:2.0", `X-WR-TIMEZONE:${zone}`, ...lines, "END:VCALENDAR", ""].join("\r\n");
const event = (...lines: string[]) => ["BEGIN:VEVENT", "UID:a@google.com", "SUMMARY:A", ...lines, "END:VEVENT"];
function read(text: string, from: string, to: string): Between {
	const calendar = new CalendarFile();
	done(calendar.feed(Buffer.from(text)));
	assert.equal(done(calendar.end()), true);
	return done(between(calendar, { from, to, zone: calendar.zone ?? "UTC" }));
}
const times = (lines: string[], from: string, to: string, zone?: string) => {
	const { found, missing } = read(file(lines, zone), from, to);
	assert.deepEqual(missing, []);
	return found.map(({ from: at }) => at);
};

/** "1997 EDT: 9/2-11; 10/1,3" as the starts at nine in New York. */
function printed(text: string): string[] {
	const all: string[] = [];
	for (const part of text.split("|")) {
		const [, year, zone, rest] = part.trim().match(/^(\d{4}) (E[DS]T): (.*)$/)!;
		for (const month of rest!.split(";")) {
			const [m, days] = month.trim().split("/");
			for (const one of days!.split(",")) {
				const [first, last = first] = one.split("-").map(Number);
				for (let day = first!; day <= last!; day++)
					all.push(
						`${year}-${m!.padStart(2, "0")}-${String(day).padStart(2, "0")}T09:00${zone === "EDT" ? "-04:00" : "-05:00"}`,
					);
			}
		}
	}
	return all;
}

/** Name, DTSTART, RRULE, the dates printed, and the last day looked at where the printed list ends in dots. */
const RFC: [string, string, string, string, string?][] = [
	["daily, 10 times", "19970902", "FREQ=DAILY;COUNT=10", "1997 EDT: 9/2-11"],
	[
		"daily until December 24",
		"19970902",
		"FREQ=DAILY;UNTIL=19971224T000000Z",
		"1997 EDT: 9/2-30; 10/1-25 | 1997 EST: 10/26-31; 11/1-30; 12/1-23",
	],
	[
		"every other day",
		"19970902",
		"FREQ=DAILY;INTERVAL=2",
		"1997 EDT: 9/2,4,6,8,10,12,14,16,18,20,22,24,26,28,30; 10/2,4,6,8,10,12,14,16,18,20,22,24 | 1997 EST: 10/26,28,30; 11/1,3,5,7,9,11,13,15,17,19,21,23,25,27,29; 12/1,3",
		"1997-12-03",
	],
	["every 10 days", "19970902", "FREQ=DAILY;INTERVAL=10;COUNT=5", "1997 EDT: 9/2,12,22; 10/2,12"],
	[
		"January, yearly",
		"19980101",
		"FREQ=YEARLY;UNTIL=20000131T140000Z;BYMONTH=1;BYDAY=SU,MO,TU,WE,TH,FR,SA",
		"1998 EST: 1/1-31 | 1999 EST: 1/1-31 | 2000 EST: 1/1-31",
	],
	[
		"January, daily",
		"19980101",
		"FREQ=DAILY;UNTIL=20000131T140000Z;BYMONTH=1",
		"1998 EST: 1/1-31 | 1999 EST: 1/1-31 | 2000 EST: 1/1-31",
	],
	[
		"weekly, 10 times",
		"19970902",
		"FREQ=WEEKLY;COUNT=10",
		"1997 EDT: 9/2,9,16,23,30; 10/7,14,21 | 1997 EST: 10/28; 11/4",
	],
	[
		"weekly until December 24",
		"19970902",
		"FREQ=WEEKLY;UNTIL=19971224T000000Z",
		"1997 EDT: 9/2,9,16,23,30; 10/7,14,21 | 1997 EST: 10/28; 11/4,11,18,25; 12/2,9,16,23",
	],
	[
		"every other week",
		"19970902",
		"FREQ=WEEKLY;INTERVAL=2;WKST=SU",
		"1997 EDT: 9/2,16,30; 10/14 | 1997 EST: 10/28; 11/11,25; 12/9,23 | 1998 EST: 1/6,20; 2/3,17",
		"1998-02-17",
	],
	[
		"Tuesday and Thursday, until",
		"19970902",
		"FREQ=WEEKLY;UNTIL=19971007T000000Z;WKST=SU;BYDAY=TU,TH",
		"1997 EDT: 9/2,4,9,11,16,18,23,25,30; 10/2",
	],
	[
		"Tuesday and Thursday, count",
		"19970902",
		"FREQ=WEEKLY;COUNT=10;WKST=SU;BYDAY=TU,TH",
		"1997 EDT: 9/2,4,9,11,16,18,23,25,30; 10/2",
	],
	[
		"every other week on three days",
		"19970901",
		"FREQ=WEEKLY;INTERVAL=2;UNTIL=19971224T000000Z;WKST=SU;BYDAY=MO,WE,FR",
		"1997 EDT: 9/1,3,5,15,17,19,29; 10/1,3,13,15,17 | 1997 EST: 10/27,29,31; 11/10,12,14,24,26,28; 12/8,10,12,22",
	],
	[
		"every other week on two days, 8 times",
		"19970902",
		"FREQ=WEEKLY;INTERVAL=2;COUNT=8;WKST=SU;BYDAY=TU,TH",
		"1997 EDT: 9/2,4,16,18,30; 10/2,14,16",
	],
	[
		"first Friday, 10 times",
		"19970905",
		"FREQ=MONTHLY;COUNT=10;BYDAY=1FR",
		"1997 EDT: 9/5; 10/3 | 1997 EST: 11/7; 12/5 | 1998 EST: 1/2; 2/6; 3/6; 4/3 | 1998 EDT: 5/1; 6/5",
	],
	[
		"first Friday until December 24",
		"19970905",
		"FREQ=MONTHLY;UNTIL=19971224T000000Z;BYDAY=1FR",
		"1997 EDT: 9/5; 10/3 | 1997 EST: 11/7; 12/5",
	],
	[
		"first and last Sunday",
		"19970907",
		"FREQ=MONTHLY;INTERVAL=2;COUNT=10;BYDAY=1SU,-1SU",
		"1997 EDT: 9/7,28 | 1997 EST: 11/2,30 | 1998 EST: 1/4,25; 3/1,29 | 1998 EDT: 5/3,31",
	],
	[
		"second-to-last Monday",
		"19970922",
		"FREQ=MONTHLY;COUNT=6;BYDAY=-2MO",
		"1997 EDT: 9/22; 10/20 | 1997 EST: 11/17; 12/22 | 1998 EST: 1/19; 2/16",
	],
	[
		"third-to-last day",
		"19970928",
		"FREQ=MONTHLY;BYMONTHDAY=-3",
		"1997 EDT: 9/28 | 1997 EST: 10/29; 11/28; 12/29 | 1998 EST: 1/29; 2/26",
		"1998-02-28",
	],
	[
		"2nd and 15th",
		"19970902",
		"FREQ=MONTHLY;COUNT=10;BYMONTHDAY=2,15",
		"1997 EDT: 9/2,15; 10/2,15 | 1997 EST: 11/2,15; 12/2,15 | 1998 EST: 1/2,15",
	],
	[
		"first and last day",
		"19970930",
		"FREQ=MONTHLY;COUNT=10;BYMONTHDAY=1,-1",
		"1997 EDT: 9/30; 10/1 | 1997 EST: 10/31; 11/1,30; 12/1,31 | 1998 EST: 1/1,31; 2/1",
	],
	[
		"every 18 months",
		"19970910",
		"FREQ=MONTHLY;INTERVAL=18;COUNT=10;BYMONTHDAY=10,11,12,13,14,15",
		"1997 EDT: 9/10,11,12,13,14,15 | 1999 EST: 3/10,11,12,13",
	],
	[
		"Tuesdays, every other month",
		"19970902",
		"FREQ=MONTHLY;INTERVAL=2;BYDAY=TU",
		"1997 EDT: 9/2,9,16,23,30 | 1997 EST: 11/4,11,18,25 | 1998 EST: 1/6,13,20,27; 3/3,10,17,24,31",
		"1998-03-31",
	],
	[
		"June and July",
		"19970610",
		"FREQ=YEARLY;COUNT=10;BYMONTH=6,7",
		"1997 EDT: 6/10; 7/10 | 1998 EDT: 6/10; 7/10 | 1999 EDT: 6/10; 7/10 | 2000 EDT: 6/10; 7/10 | 2001 EDT: 6/10; 7/10",
	],
	[
		"every other year in three months",
		"19970310",
		"FREQ=YEARLY;INTERVAL=2;COUNT=10;BYMONTH=1,2,3",
		"1997 EST: 3/10 | 1999 EST: 1/10; 2/10; 3/10 | 2001 EST: 1/10; 2/10; 3/10 | 2003 EST: 1/10; 2/10; 3/10",
	],
	[
		"20th Monday of the year",
		"19970519",
		"FREQ=YEARLY;BYDAY=20MO",
		"1997 EDT: 5/19 | 1998 EDT: 5/18 | 1999 EDT: 5/17",
		"1999-12-31",
	],
	[
		"Thursdays in March",
		"19970313",
		"FREQ=YEARLY;BYMONTH=3;BYDAY=TH",
		"1997 EST: 3/13,20,27 | 1998 EST: 3/5,12,19,26 | 1999 EST: 3/4,11,18,25",
		"1999-12-31",
	],
	[
		"Thursdays in summer",
		"19970605",
		"FREQ=YEARLY;BYDAY=TH;BYMONTH=6,7,8",
		"1997 EDT: 6/5,12,19,26; 7/3,10,17,24,31; 8/7,14,21,28 | 1998 EDT: 6/4,11,18,25; 7/2,9,16,23,30; 8/6,13,20,27 | 1999 EDT: 6/3,10,17,24; 7/1,8,15,22,29; 8/5,12,19,26",
		"1999-12-31",
	],
	[
		"Saturday after the first Sunday",
		"19970913",
		"FREQ=MONTHLY;BYDAY=SA;BYMONTHDAY=7,8,9,10,11,12,13",
		"1997 EDT: 9/13; 10/11 | 1997 EST: 11/8; 12/13 | 1998 EST: 1/10; 2/7; 3/7 | 1998 EDT: 4/11; 5/9; 6/13",
		"1998-06-30",
	],
	[
		"election day",
		"19961105",
		"FREQ=YEARLY;INTERVAL=4;BYMONTH=11;BYDAY=TU;BYMONTHDAY=2,3,4,5,6,7,8",
		"1996 EST: 11/5 | 2000 EST: 11/7 | 2004 EST: 11/2",
		"2004-12-31",
	],
	[
		"third of Tuesday to Thursday",
		"19970904",
		"FREQ=MONTHLY;COUNT=3;BYDAY=TU,WE,TH;BYSETPOS=3",
		"1997 EDT: 9/4; 10/7 | 1997 EST: 11/6",
	],
	[
		"second-to-last weekday",
		"19970929",
		"FREQ=MONTHLY;BYDAY=MO,TU,WE,TH,FR;BYSETPOS=-2",
		"1997 EDT: 9/29 | 1997 EST: 10/30; 11/27; 12/30 | 1998 EST: 1/29; 2/26; 3/30",
		"1998-03-31",
	],
	["weeks from Monday", "19970805", "FREQ=WEEKLY;INTERVAL=2;COUNT=4;BYDAY=TU,SU;WKST=MO", "1997 EDT: 8/5,10,19,24"],
	["weeks from Sunday", "19970805", "FREQ=WEEKLY;INTERVAL=2;COUNT=4;BYDAY=TU,SU;WKST=SU", "1997 EDT: 8/5,17,19,31"],
];
/** The examples whose rules this reader doesn't know. */
const LEFT_OUT = [
	"FREQ=YEARLY;INTERVAL=3;COUNT=10;BYYEARDAY=1,100,200",
	"FREQ=YEARLY;BYWEEKNO=20;BYDAY=MO",
	"FREQ=HOURLY;INTERVAL=3;UNTIL=19970902T170000Z",
	"FREQ=MINUTELY;INTERVAL=15;COUNT=6",
	"FREQ=MINUTELY;INTERVAL=90;COUNT=4",
	"FREQ=DAILY;BYHOUR=9,10,11,12,13,14,15,16;BYMINUTE=0,20,40",
	"FREQ=MINUTELY;INTERVAL=20;BYHOUR=9,10,11,12,13,14,15,16",
];

describe("the examples of RFC 5545, 3.8.5.3", () => {
	const at = (day: string) => `DTSTART;TZID=America/New_York:${day}T090000`;
	for (const [name, start, rule, dates, to] of RFC)
		it(name, () =>
			assert.deepEqual(times(event(at(start), `RRULE:${rule}`), "1996-01-01", to ?? "2010-12-31"), printed(dates)),
		);
	it("Friday the 13th, its first day taken out", () =>
		assert.deepEqual(
			times(
				event(
					at("19970902"),
					"EXDATE;TZID=America/New_York:19970902T090000",
					"RRULE:FREQ=MONTHLY;BYDAY=FR;BYMONTHDAY=13",
				),
				"1997-01-01",
				"2000-12-31",
			),
			printed("1998 EST: 2/13; 3/13; 11/13 | 1999 EDT: 8/13 | 2000 EDT: 10/13"),
		));
	it("a day that doesn't exist, left out", () =>
		assert.deepEqual(
			times(event(at("20070115"), "RRULE:FREQ=MONTHLY;BYMONTHDAY=15,30;COUNT=5"), "2007-01-01", "2010-12-31"),
			printed("2007 EST: 1/15,30; 2/15 | 2007 EDT: 3/15,30"),
		));
	for (const rule of LEFT_OUT)
		it(`names ${rule} as unknown`, () => {
			const { found, missing } = read(file(event(at("19970902"), `RRULE:${rule}`)), "1997-09-01", "1997-09-30");
			assert.deepEqual(found, []);
			assert.deepEqual(missing, [{ title: "A", at: "1997-09-02T09:00", why: "unknown-repeat" }]);
		});
	it("finds the same from the middle of a rule as from its start", () => {
		for (const [name, start, rule] of RFC) {
			const all = times(event(at(start), `RRULE:${rule}`), "1996-01-01", "2003-12-31");
			const some = times(event(at(start), `RRULE:${rule}`), "1998-02-01", "1998-06-30");
			assert.deepEqual(
				some,
				all.filter((one) => one >= "1998-02-01" && one < "1998-07-01"),
				name,
			);
		}
	});
});

describe("a file as Google exports it", () => {
	const BERLIN = "Europe/Berlin";
	const master = (...more: string[]) =>
		event("DTSTART;TZID=Europe/Berlin:20261005T100000", "DTEND;TZID=Europe/Berlin:20261005T110000", ...more);
	const week = "RRULE:FREQ=WEEKLY;BYDAY=MO";

	it("keeps the local time over the change of the clocks", () => {
		assert.deepEqual(times(master(week), "2026-10-19", "2026-10-26", BERLIN), [
			"2026-10-19T10:00+02:00",
			"2026-10-26T10:00+01:00",
		]);
	});
	it("puts a time the clocks skip after the gap, and takes the first of one that comes twice", () => {
		const daily = event("DTSTART;TZID=Europe/Berlin:20260328T023000", "RRULE:FREQ=DAILY;COUNT=3");
		assert.deepEqual(times(daily, "2026-03-01", "2026-04-30", BERLIN), [
			"2026-03-28T02:30+01:00",
			"2026-03-29T03:30+02:00",
			"2026-03-30T02:30+02:00",
		]);
		const once = event("DTSTART;TZID=Europe/Berlin:20261025T023000");
		assert.deepEqual(times(once, "2026-10-25", "2026-10-25", BERLIN), ["2026-10-25T02:30+02:00"]);
	});
	it("moves one, cancels one and takes one out", () => {
		const lines = [
			...master(week, "EXDATE;TZID=Europe/Berlin:20261019T100000"),
			...event(
				"SUMMARY:Moved",
				"RECURRENCE-ID;TZID=Europe/Berlin:20261012T100000",
				"DTSTART;TZID=Europe/Berlin:20261014T150000",
			),
			...event("RECURRENCE-ID:20261026T090000Z", "DTSTART:20261026T090000Z", "STATUS:CANCELLED"),
		];
		const { found } = read(file(lines, BERLIN), "2026-10-05", "2026-11-02");
		assert.deepEqual(
			found.map(({ from, event: { title } }) => [from, title]),
			[
				["2026-10-05T10:00+02:00", "A"],
				["2026-10-14T15:00+02:00", "Moved"],
				["2026-11-02T10:00+01:00", "A"],
			],
		);
	});
	it("shows one that was moved into the days asked for from far outside", () => {
		const moved = event(
			"RECURRENCE-ID;TZID=Europe/Berlin:20271004T100000",
			"DTSTART;TZID=Europe/Berlin:20261013T080000",
		);
		assert.deepEqual(times([...moved, ...master(week)], "2026-10-13", "2026-10-13", BERLIN), [
			"2026-10-13T08:00+02:00",
		]);
	});
	it("splits at this and following, with UNTIL in UTC", () => {
		const lines = [
			...master("RRULE:FREQ=WEEKLY;UNTIL=20261025T225959Z;BYDAY=MO"),
			"BEGIN:VEVENT",
			"UID:a_R20261026T090000@google.com",
			"SUMMARY:Later",
			"DTSTART;TZID=Europe/Berlin:20261026T140000",
			week,
			"END:VEVENT",
		];
		assert.deepEqual(times(lines, "2026-10-12", "2026-11-02", BERLIN), [
			"2026-10-12T10:00+02:00",
			"2026-10-19T10:00+02:00",
			"2026-10-26T14:00+01:00",
			"2026-11-02T14:00+01:00",
		]);
	});
	it("has all-day events on their days in every zone, the last day said as one of them", () => {
		const lines = event("DTSTART;VALUE=DATE:20261224", "DTEND;VALUE=DATE:20261227");
		for (const zone of ["Asia/Ho_Chi_Minh", "America/Los_Angeles", "Pacific/Kiritimati"]) {
			const { found } = read(file(lines, zone), "2026-12-26", "2026-12-26");
			assert.deepEqual(
				found.map(({ from, to, allDay }) => [from, to, allDay]),
				[["2026-12-24", "2026-12-26", true]],
			);
			assert.deepEqual(times(lines, "2026-12-27", "2026-12-27", zone), []);
			assert.deepEqual(times(lines, "2026-12-23", "2026-12-23", zone), []);
		}
	});
	it("repeats an all-day event until a day, without the one taken out", () => {
		const lines = event(
			"DTSTART;VALUE=DATE:20240229",
			"DTEND;VALUE=DATE:20240301",
			"RRULE:FREQ=YEARLY;UNTIL=20320229",
			"EXDATE;VALUE=DATE:20280229",
		);
		assert.deepEqual(times(lines, "2024-01-01", "2040-12-31"), ["2024-02-29", "2032-02-29"]);
	});
	it("shows an event in the calendar's zone and finds it on the day it is there", () => {
		const lines = event("DTSTART:20261231T183000Z", "DTEND:20261231T193000Z");
		const { found } = read(file(lines, "Asia/Ho_Chi_Minh"), "2027-01-01", "2027-01-01");
		assert.deepEqual(
			found.map(({ from, to }) => [from, to]),
			[["2027-01-01T01:30+07:00", "2027-01-01T02:30+07:00"]],
		);
		assert.deepEqual(times(lines, "2026-12-31", "2026-12-31", "Asia/Ho_Chi_Minh"), []);
	});
	it("shows what began before the days asked for and isn't over, not what ended as they begin", () => {
		const long = event("DTSTART:20261010T220000Z", "DTEND:20261012T000000Z", "RRULE:FREQ=MONTHLY");
		assert.deepEqual(times(long, "2026-11-11", "2026-11-11", "UTC"), ["2026-11-10T22:00+00:00"]);
		assert.deepEqual(times(long, "2026-11-12", "2026-11-12", "UTC"), []);
	});
	it("takes a length as the same local time where it is given in days, and dates added by themselves", () => {
		const lines = event(
			"DTSTART;TZID=Europe/Berlin:20261024T120000",
			"DURATION:P1D",
			"RDATE;TZID=Europe/Berlin:20261110T080000",
		);
		const { found } = read(file(lines, BERLIN), "2026-10-24", "2026-11-30");
		assert.deepEqual(
			found.map(({ from, to }) => [from, to]),
			[
				["2026-10-24T12:00+02:00", "2026-10-25T12:00+01:00"],
				["2026-11-10T08:00+01:00", "2026-11-11T08:00+01:00"],
			],
		);
	});
	it("reads folded lines, also inside one letter, and escaped text", () => {
		const text = file(
			event("DTSTART:20261010T100000Z", "LOCATION:Café Ngõ\\, tầng 2\\; bàn 3", "DESCRIPTION:Một\\nhai \\\\ ba"),
		);
		const bytes = Buffer.from(text);
		for (const mark of ["Caf", "Ng"]) {
			const cut = bytes.indexOf(mark) + mark.length + 1;
			const folded = Buffer.concat([bytes.subarray(0, cut), Buffer.from("\r\n "), bytes.subarray(cut)]);
			for (const size of [1, 7, 100_000]) {
				const calendar = new CalendarFile();
				for (let at = 0; at < folded.length; at += size) done(calendar.feed(folded.subarray(at, at + size)));
				assert.equal(done(calendar.end()), true);
				const [one] = done(between(calendar, { from: "2026-10-10", to: "2026-10-10", zone: "UTC" })).found;
				assert.equal(one!.event.place, "Café Ngõ, tầng 2; bàn 3");
				assert.equal(one!.event.description, "Một\nhai \\ ba");
			}
		}
	});
	it("takes nothing of an alarm, a to-do or a time zone for an event's", () => {
		const lines = [
			...["BEGIN:VTIMEZONE", "TZID:Europe/Berlin", "BEGIN:STANDARD", "DTSTART:19701025T030000"],
			...["RRULE:FREQ=YEARLY;BYMONTH=10;BYDAY=-1SU", "END:STANDARD", "END:VTIMEZONE"],
			...["BEGIN:VTODO", "DTSTART:20261010T100000Z", "SUMMARY:No", "END:VTODO"],
			...event("DTSTART:20261010T100000Z", "BEGIN:VALARM", "SUMMARY:No", "DESCRIPTION:No", "END:VALARM"),
		];
		const { found } = read(file(lines, BERLIN), "2026-10-10", "2026-10-10");
		assert.deepEqual(
			found.map(({ event: { title, description } }) => [title, description]),
			[["A", ""]],
		);
	});
	it("shows nothing of a cancelled event", () =>
		assert.deepEqual(times(master(week, "STATUS:CANCELLED"), "2026-10-05", "2026-10-30", BERLIN), []));
});

describe("what it can't place", () => {
	const one = (...lines: string[]) => read(file(event(...lines)), "2026-10-10", "2026-10-12");
	it("names an unknown time zone near the days asked for, and not elsewhere", () => {
		const of = (day: string) => one(`DTSTART;TZID=Mars/Base:${day}T100000`, `DTEND;TZID=Mars/Base:${day}T110000`);
		assert.deepEqual(of("20261010").missing, [{ title: "A", at: "2026-10-10T10:00", why: "unknown-time-zone" }]);
		assert.deepEqual(of("20261010").found, []);
		assert.deepEqual(of("20261020").missing, []);
	});
	it("names an unknown rule, a list with one, and none that is over or starts later", () => {
		const of = (start: string, ...rule: string[]) =>
			one(`DTSTART:${start}T100000Z`, ...rule).missing.map(({ why }) => why);
		assert.deepEqual(of("20200101", "RRULE:FREQ=DAILY;BYHOUR=9"), ["unknown-repeat"]);
		assert.deepEqual(of("20200101", "RRULE:FREQ=DAILY;X-NEW=9"), ["unknown-repeat"]);
		assert.deepEqual(of("20200101", "RRULE:FREQ=DAILY", "RRULE:FREQ=WEEKLY"), ["unknown-repeat"]);
		assert.deepEqual(of("20200101", "RDATE;VALUE=PERIOD:20261010T100000Z/PT1H"), ["unknown-repeat"]);
		assert.deepEqual(of("20200101", "RRULE:FREQ=DAILY;BYHOUR=9;UNTIL=20210101T000000Z"), []);
		assert.deepEqual(of("20270101", "RRULE:FREQ=DAILY;BYHOUR=9"), []);
	});
	it("names an event it can't read, and one whose list was too long to keep", () => {
		assert.deepEqual(
			one("DTSTART:soon").missing.map(({ why }) => why),
			["unreadable"],
		);
		assert.deepEqual(
			one("SUMMARY:B").missing.map(({ why }) => why),
			["unreadable"],
		);
		assert.deepEqual(
			one("DTSTART:20261010T100000Z", "DTEND:20261009T100000Z").missing.map(({ why }) => why),
			["unreadable"],
		);
		const long = `EXDATE:${"20261010T100000Z,".repeat(LINE_MAX / 16)}20261011T100000Z`;
		assert.deepEqual(
			one("DTSTART:20261010T100000Z", "RRULE:FREQ=DAILY", long).missing.map(({ why }) => why),
			["unreadable"],
		);
	});
	it("never leaves out in silence what may be on then: a length, a date or a change it can't read", () => {
		const whys = (...lines: string[]) => one(...lines).missing.map(({ why }) => why);
		const zone = "TZID=W. Europe Standard Time";
		assert.deepEqual(whys(`DTSTART;${zone}:20261006T090000`, `DTEND;${zone}:20261010T170000`), ["unknown-time-zone"]);
		assert.deepEqual(whys("DTSTART:20261010T090000Z", `DTEND;${zone}:20261010T170000`), ["unknown-time-zone"]);
		assert.deepEqual(whys(`DTSTART;${zone}:20260906T090000`, `DTEND;${zone}:20260910T170000`), []);
		for (const line of ["DTEND:nonsense", "DTEND;VALUE=DATE", "DURATION:long", "RDATE:nonsense"])
			assert.deepEqual(whys("DTSTART:20261001T090000Z", line), ["unreadable"], line);
		assert.deepEqual(whys("DTSTART:20270101T090000Z", "RDATE:nonsense"), ["unreadable"]);
		assert.deepEqual(whys("DTSTART:20261001T090000Z", "RRULE:FREQ=DAILY", "EXDATE:nonsense"), ["unreadable"]);
		assert.deepEqual(whys("DTSTART:20261001T090000Z", "RRULE:FREQ=DAILY;UNTIL=soon"), ["unreadable"]);
		assert.deepEqual(
			whys(
				"DTSTART:20200101T090000Z",
				"RRULE:FREQ=DAILY;UNTIL=20210101T000000Z",
				"RDATE;VALUE=PERIOD:20261010T100000Z/PT1H",
			),
			["unknown-repeat"],
		);
		assert.deepEqual(
			whys("DTSTART:20200101T090000Z", "RRULE:FREQ=DAILY;UNTIL=20210101T000000Z;UNTIL=20300101T000000Z"),
			["unknown-repeat"],
		);
		const series = event("DTSTART:20260907T090000Z", "DTEND:20260907T100000Z", "RRULE:FREQ=WEEKLY");
		const moved = [
			"DTSTART:20260915T090000Z",
			"DTEND:20260915T100000Z",
			"RECURRENCE-ID;RANGE=THISANDFUTURE:20260914T090000Z",
		];
		const { missing } = read(file([...series, ...event(...moved)]), "2026-10-13", "2026-10-13");
		assert.deepEqual(
			missing.map(({ why }) => why),
			["unknown-repeat"],
		);
	});
	it("shows a date added before the first, and a length in weeks", () => {
		const { found, missing } = one("DTSTART:20270101T090000Z", "RDATE:20261010T090000Z");
		assert.deepEqual([found.length, missing], [1, []]);
		const weeks = one("DTSTART:20261005T090000Z", "DURATION:P1W");
		assert.deepEqual([weeks.found.length, weeks.missing], [1, []]);
	});
	it("names an event with a line that has another sign where the colon belongs", () => {
		const start = "DTSTART:20261001T090000Z";
		for (const line of [
			"RRULE=FREQ=DAILY",
			"RRULE=FREQ=DAILY;UNTIL=20261231T000000Z",
			"rrule =FREQ=DAILY",
			"DTEND=20261020T100000Z",
			"DTEND=20261020T10:00",
			"DURATION=P30D",
			"RDATE=20261010T090000Z",
			"EXDATE=20261010T090000Z",
			"STATUS=CANCELLED",
		])
			assert.deepEqual(
				one(start, line).missing.map(({ why }) => why),
				["unreadable"],
				line,
			);
		assert.deepEqual(
			one("DTSTART=20261010T090000Z").missing.map(({ why }) => why),
			["unreadable"],
		);
		// A property this reader has no use for, or a text alone, moves nothing.
		for (const line of ["X-NOTE=1", "RRULES=1", "DESCRIPTION=x"])
			assert.equal(one("DTSTART:20261010T090000Z", line).found.length, 1, line);
	});
	it("takes a file whose parts can't be told apart for no calendar", () => {
		const whole = file(event("DTSTART:20261010T100000Z"));
		for (const line of ["BEGIN:VEVENT", "END:VEVENT"]) {
			const calendar = new CalendarFile();
			done(calendar.feed(Buffer.from(whole.replace(line, line.replace(":", "=")))));
			assert.equal(done(calendar.end()), false, line);
		}
		// Words alone, as of a text that was folded wrongly, begin and end nothing.
		assert.equal(one("DTSTART:20261010T090000Z", "DESCRIPTION:x", "End of the text").found.length, 1);
	});
	it("tells a file that ends early, and one that is no calendar", () => {
		const whole = file(event("DTSTART:20261010T100000Z"));
		for (const text of [whole.slice(0, -20), "<html>Sorry</html>", ""]) {
			const calendar = new CalendarFile();
			done(calendar.feed(Buffer.from(text)));
			assert.equal(done(calendar.end()), false);
		}
	});
});

describe("a hostile file", () => {
	/** The CPU time this thread has used, in ms. */
	const used = () => {
		const { user, system } = process.threadCpuUsage();
		return (user + system) / 1_000;
	};
	/**
	 * The longest this process was held, while it reads and is asked for a day: `longest` by this thread's own CPU time in
	 * one turn, `clock` by the clock. By the clock a turn also counts the time in which other programs had the processor, so
	 * on a busy machine it says how busy that is, not how long our code goes on without a pause. The CPU time leaves out a
	 * wait that blocks without computing: the reader has none.
	 */
	async function hold(text: string | Buffer) {
		const bytes = Buffer.from(text as string);
		let last = { cpu: used(), clock: performance.now() };
		let longest = 0;
		let clock = 0;
		let on = true;
		const turned = () => {
			const now = { cpu: used(), clock: performance.now() };
			longest = Math.max(longest, now.cpu - last.cpu);
			clock = Math.max(clock, now.clock - last.clock);
			last = now;
		};
		const tick = () => {
			turned();
			if (on) setImmediate(tick);
		};
		setImmediate(tick);
		const calendar = new CalendarFile();
		for (let at = 0; at < bytes.length; at += 65_536) await paced(calendar.feed(bytes.subarray(at, at + 65_536)));
		await paced(calendar.end());
		const from = performance.now();
		const { found, missing, missed } = await paced(
			between(calendar, { from: "2026-10-10", to: "2026-10-10", zone: "UTC" }),
		);
		await new Promise(setImmediate);
		on = false;
		turned();
		return { longest, clock, asked: performance.now() - from, found, missing, missed };
	}
	const SIZE = 10_000_000;
	const many = (lines: (n: number) => string[]) => {
		const all: string[] = [];
		for (let n = 0, size = 0; size < SIZE; n++) {
			const text = ["BEGIN:VEVENT", `UID:${n}`, ...lines(n), "END:VEVENT"].join("\r\n");
			all.push(text);
			size += text.length + 2;
		}
		return file(all, "UTC");
	};
	const CASES: [string, () => string, boolean][] = [
		[
			"events that repeat since long ago",
			() => many(() => ["DTSTART:10000101T000000Z", "RRULE:FREQ=DAILY;COUNT=999999"]),
			true,
		],
		[
			"events that never happen",
			() => many(() => ["DTSTART:10000101T000000Z", "RRULE:FREQ=YEARLY;BYMONTH=2;BYMONTHDAY=31"]),
			true,
		],
		[
			"events of a thousand years, each day",
			() => many(() => ["DTSTART:10000101T000000Z", "DTEND:20260101T000000Z", "RRULE:FREQ=DAILY"]),
			true,
		],
		["events in zones that don't exist", () => many((n) => [`DTSTART;TZID=Z${n}:20261010T000000`]), true],
		[
			"dates taken out",
			() =>
				many(() => [
					"DTSTART:20200101T000000Z",
					"RRULE:FREQ=DAILY",
					`EXDATE:${"20261010T000000Z,".repeat(3_000)}20200101T000000Z`,
				]),
			true,
		],
		[
			"many changes of many series with one name",
			() =>
				many((n) => [
					"UID:one",
					"DTSTART:20200101T000000Z",
					n % 2 === 0 ? "RRULE:FREQ=DAILY" : `RECURRENCE-ID:${20_200_101 + (n % 28)}T000000Z`,
				]),
			true,
		],
		[
			"one event of many lines",
			() =>
				file([
					"BEGIN:VEVENT",
					"DTSTART:20200101T000000Z",
					...Array<string>(Math.floor(SIZE / 7)).fill("UID:a"),
					"END:VEVENT",
				]),
			true,
		],
		["one line", () => `BEGIN:VCALENDAR\r\nX:${"a".repeat(SIZE)}\r\nEND:VCALENDAR\r\n`, false],
		["one folded line", () => `BEGIN:VCALENDAR\r\nX:a${"\r\n a".repeat(SIZE / 4)}\r\nEND:VCALENDAR\r\n`, false],
		["things in things", () => `BEGIN:VCALENDAR\r\n${"BEGIN:VEVENT\r\n".repeat(SIZE / 14)}END:VCALENDAR\r\n`, false],
	];
	for (const [name, text, incomplete] of CASES)
		it(`doesn't hold the process: ${name}`, async (test) => {
			const { longest, clock, asked, found, missing, missed } = await hold(text());
			test.diagnostic(
				`held ${longest.toFixed(0)} ms CPU at most, ${clock.toFixed(0)} ms by the clock, asked ${asked.toFixed(0)} ms, ${found.length} found, ${missed} missed`,
			);
			assert.ok(longest < 100, `${longest} ms`);
			if (incomplete) assert.ok(missed > 0 && missing.length > 0 && missing.length <= 20);
		});
	for (const part of ["BYMONTH=3", "BYDAY=1MO", "BYMONTHDAY=5"])
		it(`ends a rule whose dates run out: ${part}`, () => {
			const calendar = new CalendarFile();
			const rule = `RRULE:FREQ=YEARLY;INTERVAL=300000;${part}`;
			done(calendar.feed(Buffer.from(file(event("DTSTART:20260301T090000Z", rule)))));
			done(calendar.end());
			const steps = between(calendar, { from: "2026-12-01", to: "2026-12-31", zone: "UTC" });
			let taken = 0;
			for (let step = steps.next(); !step.done; step = steps.next()) assert.ok(++taken < 10_000, "it goes on");
		});
	it("counts what a list says twice once, and stops at the limit in a long one", () => {
		const whys = (days: string[]) => {
			const rule = `RRULE:FREQ=YEARLY;COUNT=999999;BYDAY=${days.join(",")}`;
			const from = performance.now();
			const { missing } = read(file(event("DTSTART:19000101T090000Z", rule)), "2026-10-10", "2026-10-10");
			assert.ok(performance.now() - from < 2_000);
			return missing.map(({ why }) => why);
		};
		assert.deepEqual(whys(Array(19_900).fill("53MO")), []);
		const all = Array.from({ length: 53 }, (_, n) =>
			["SU", "MO", "TU", "WE", "TH", "FR", "SA"].map((day) => `${n + 1}${day}`),
		);
		assert.deepEqual(whys(all.flat()), ["too-much"]);
	});
	it("still shows the single events when the limit is reached", () => {
		const heavy = event("DTSTART:10000101T000000Z", `RRULE:FREQ=DAILY;COUNT=999999`);
		const lines = [
			...Array.from({ length: 30 }, () => heavy).flat(),
			...event("SUMMARY:Dentist", "DTSTART:20261010T100000Z"),
		];
		const { found, missed, missing } = read(file(lines, "UTC"), "2026-10-10", "2026-10-10");
		assert.ok(found.some(({ event: { title } }) => title === "Dentist"));
		assert.ok(missed > 0);
		assert.equal(missing[0]!.why, "too-much");
	});
});
