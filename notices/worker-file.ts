// Adapted from Alerts by Jan Bureš, MIT (https://github.com/jan-bures/pi-roam-plugins, b8b2aee): THIRD_PARTY_NOTICES.md.
// The browser's side with the page closed: a service worker of its own, beside Pi's, which stays as it is. Its scope is
// only the folder it is served from, so it controls no page. It shows a notice and opens its place; it calls nothing.
import { botsPlugin } from "../plugin.ts";

/** The worker's folder, its scope. */
export const WORKER_SCOPE = `${botsPlugin.route("push")}/`;
export const WORKER_PATH = `${WORKER_SCOPE}worker.js`;
/** What the worker asks an open page: to go to `path`. The page answers on the port once it does. */
export const OPEN_MESSAGE = botsPlugin.id("open-notice");

/** What a push carries, encrypted. `path`: where a press goes, on this Pi. Notices of one `tag` replace each other. */
export type Payload = { readonly title: string; readonly body: string; readonly path: string; readonly tag: string };

// Safari takes the permission away from a page that gets a push and shows nothing: one it can't read shows too.
export const WORKER_SOURCE = `
self.addEventListener("install", () => self.skipWaiting());

self.addEventListener("push", (event) => {
	let notice = {};
	try { notice = event.data.json(); } catch {}
	event.waitUntil(self.registration.showNotification(notice.title || "Bots", {
		body: notice.body || "",
		tag: notice.tag || "bots",
		renotify: true,
		icon: "/icons/icon-192.png",
		data: { path: notice.path },
	}));
});

const go = (client, path) => new Promise((resolve) => {
	const { port1, port2 } = new MessageChannel();
	const timer = setTimeout(() => resolve(false), 700);
	port1.onmessage = () => { clearTimeout(timer); resolve(true); };
	client.postMessage({ type: ${JSON.stringify(OPEN_MESSAGE)}, path }, [port2]);
});

const open = async (path) => {
	const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
	windows.sort((a, b) => Number(b.focused) - Number(a.focused));
	// A press allows one focus or one new window, so a page says it is there before it is focused.
	for (const client of windows) if (await go(client, path)) return client.focus();
	return self.clients.openWindow(path);
};

self.addEventListener("notificationclick", (event) => {
	event.notification.close();
	const path = (event.notification.data || {}).path;
	event.waitUntil(open(typeof path === "string" && /^\\/(?![\\/\\\\])/.test(path) ? path : "/"));
});
`;
