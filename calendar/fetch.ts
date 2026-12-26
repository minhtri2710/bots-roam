// Gets a calendar from Google by its secret address. The address is the key to it: nothing here says it, no error either.
import type { Problem } from "./contract.ts";
import { CalendarFile } from "./ical.ts";
import { paced } from "./pace.ts";

const SECRET_ADDRESS = /^https:\/\/calendar\.google\.com\/calendar\/ical\/[^/?#]+\/private-[^/?#]+\/basic\.ics$/;
export const SIZE_MAX = 10_000_000;
export const TIME_MAX_MS = 20_000;

/** The secret iCal address in `text`, as it is asked for; null when it is none of Google Calendar's. */
export function addressIn(text: string): string | null {
	const address = URL.parse(text.trim())?.href ?? "";
	return SECRET_ADDRESS.test(address) ? address : null;
}

/** The calendar, or why there is none. */
export async function fetchCalendar(address: string, left: AbortSignal): Promise<CalendarFile | Problem> {
	if (addressIn(address) !== address) return "lost";
	const late = AbortSignal.timeout(TIME_MAX_MS);
	const signal = AbortSignal.any([late, left]);
	try {
		const answer = await fetch(address, { redirect: "manual", signal, credentials: "omit" });
		if (answer.status !== 200 || answer.body === null) {
			await answer.body?.cancel();
			if (answer.status >= 300 && answer.status < 400) return "moved";
			return [401, 403, 404, 410].includes(answer.status) ? "refused" : "failed";
		}
		const file = new CalendarFile();
		let size = 0;
		// Leaving the loop closes the connection.
		for await (const piece of answer.body) {
			size += piece.byteLength;
			if (size > SIZE_MAX) return "too-large";
			await paced(file.feed(piece), signal);
		}
		return file.end() ? file : "not-calendar";
	} catch {
		// What went wrong isn't passed on: it may name the address.
		return late.aborted ? "slow" : "offline";
	}
}
