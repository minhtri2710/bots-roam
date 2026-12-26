// A calendar server in Google's place: this process's requests to calendar.google.com reach it, and nothing leaves the machine.
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";

export const KEY = "private-0123456789abcdef0123456789abcdef";
export const LINK = `https://calendar.google.com/calendar/ical/goat%40example.com/${KEY}/basic.ics`;
/** `day` from now as a file writes it, in UTC. */
export const dayIn = (day: number) =>
	new Date(Date.now() + day * 86_400_000).toISOString().slice(0, 10).replaceAll("-", "");
export const event = (uid: string, title: string, day: number, ...more: string[]) => [
	...["BEGIN:VEVENT", `UID:${uid}`, `SUMMARY:${title}`, `DTSTART:${dayIn(day)}T100000Z`],
	...[`DTEND:${dayIn(day)}T110000Z`, ...more, "END:VEVENT"],
];
export const file = (...lines: string[]) =>
	["BEGIN:VCALENDAR", "VERSION:2.0", "X-WR-TIMEZONE:UTC", ...lines, "END:VCALENDAR", ""].join("\r\n");

export async function google() {
	const asked: string[] = [];
	let answer = (_request: IncomingMessage, response: ServerResponse): void => void response.end(file());
	const server = createServer((request, response) => {
		asked.push(request.url!);
		answer(request, response);
	});
	await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
	const { port } = server.address() as AddressInfo;
	const real = globalThis.fetch;
	globalThis.fetch = (input, init) => {
		const url = new URL(input instanceof Request ? input.url : input);
		return url.hostname === "calendar.google.com"
			? real(`http://127.0.0.1:${port}${url.pathname}`, init)
			: real(input, init);
	};
	return {
		asked,
		answers: (next: typeof answer) => {
			answer = next;
		},
		has: (...lines: string[]) => {
			answer = (_request, response) => void response.end(file(...lines));
		},
		close: async () => {
			globalThis.fetch = real;
			server.closeAllConnections();
			await new Promise((done) => server.close(done));
		},
	};
}
