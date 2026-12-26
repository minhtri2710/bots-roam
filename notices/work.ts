// Sends the notices that are due, one step. What a person may see, whether something still waits and whether a device is
// still signed in is read anew in each. A matter is stored as told once a push service took its notice, so none is lost to
// a network that is away; one told twice after a crash in between replaces the first on the device.
import {
	type Ctx,
	type EpochMs,
	type FacetHost,
	int,
	invalid,
	method,
	obj,
	PersonId,
	type PiRoamPrincipal,
	reportError,
	str,
	until,
	type WorkspaceId,
	withAbortSignal,
} from "@earendil-works/pi-roam/v1";
import { OneThing, ServerRuntime } from "@earendil-works/pi-roam/v1/server";
import { Secrets, valueUnavailable, withSecret } from "@earendil-works/pi-roam/v1/server/secrets";
import { SignIns } from "@earendil-works/pi-roam/v1/server/sign-in";
import { type Settings, SettingsKind } from "../contract.ts";
import { settingsAt } from "../dream/places.ts";
import { allOf } from "../jobs/store.ts";
import { DAY_MS, isQuiet } from "../looks/look.ts";
import { botsPlugin } from "../plugin.ts";
import { PushTransport } from "./contract.server.ts";
import { OnScreen, PushResult } from "./contract.ts";
import { answersOf, coordinatorSessions, LIST_PATH, type Matter, readBy, type Server, waitingFor } from "./matters.ts";
import { post, push } from "./push/post.ts";
import { newVapidJwk, vapidKey, vapidSigner } from "./push/vapid.ts";
import { NoticeStore, type StoredDevice } from "./store.ts";
import type { Payload } from "./worker-file.ts";

type Call = Ctx<PiRoamPrincipal>;
type Signer = { readonly publicKey: string; readonly sign: ReturnType<typeof vapidSigner> };

const PAGE = 100;
const READ_MS = 10_000;
/** The first wait after a notice no service took; it doubles up to the last. */
const AGAIN_MS = 30_000;
const AGAIN_MAX_MS = 3_600_000;
/** How long a push service keeps a notice for a device that is offline, at most. */
const KEEP_MS = 12 * 3_600_000;

/** So long may a notice still arrive: not in the quiet hours. */
export function keepFor(now: number, { quietFrom, quietTo }: Settings["looks"]): number {
	if (quietFrom === quietTo) return KEEP_MS;
	const next = new Date(now);
	next.setHours(quietFrom, 0, 0, 0);
	if (next.getTime() <= now) next.setDate(next.getDate() + 1);
	return Math.min(KEEP_MS, next.getTime() - now);
}

/** This plugin's server code only. */
export const NoticeWork = botsPlugin.local("notice-work", {
	version: 1,
	params: {},
	members: {
		publicKey: method(obj({}), str()),
		/** Sends what is due at `now`. */
		step: method(obj({ now: int() })),
		test: method(obj({ person: PersonId, device: str() }), PushResult),
	},
});

export function serveNoticeWork(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(PushTransport, { compose: (table) => table[0]?.value });
	host.serve(NoticeWork, (_params, self) => {
		const transport = self.registry(PushTransport);
		const store = self.get(NoticeStore, {});
		const secrets = self.get(Secrets, {});
		const signIns = self.get(SignIns, {});
		const runtime = self.registry(ServerRuntime);
		const onScreen = host.references(OnScreen);
		/** When each person last had a session, or the Inbox, on screen. */
		const seenAt = new Map<string, number>();
		let shown: string[] = [];
		self.on(onScreen, ({ value: now }) => {
			const next = now.flatMap(({ params: { workspace, inbox }, principal }) =>
				principal?.kind === "person" ? `${principal.person} ${inbox ? "inbox" : workspace}` : [],
			);
			for (const one of [...shown, ...next]) seenAt.set(one, Date.now());
			shown = next;
		});

		let signer: Promise<Signer> | undefined;
		const signerOnce = (ctx: Call): Promise<Signer> => {
			signer ??= loadSigner(ctx).catch((error: unknown) => {
				signer = undefined;
				throw error;
			});
			return signer;
		};
		/** The signing key from the vault, made at the first need. */
		async function loadSigner(ctx: Call): Promise<Signer> {
			const kept = await store.key({}, ctx);
			const made = (jwk: string) => {
				const key = vapidKey(jwk);
				return { publicKey: key.publicKey, sign: vapidSigner(key) };
			};
			if (kept !== null) {
				try {
					const { thing, token } = kept;
					return await withSecret(
						secrets,
						{ thing, token },
						(bytes) => made(new TextDecoder().decode(bytes)),
						ctx,
					);
				} catch (error) {
					// A vault that fails now may work later; a value it lost never comes back.
					if (!valueUnavailable(error)) throw error;
				}
			}
			const { thing: seeded } = await ctx.get(OneThing, { kind: SettingsKind.name });
			const thing = await until(seeded, (id) => id !== "", withAbortSignal(AbortSignal.timeout(READ_MS), ctx));
			const jwk = newVapidJwk();
			const token = await secrets.put({ thing, value: new TextEncoder().encode(jwk) }, ctx);
			const next = made(jwk);
			await store.setKey({ thing, token, publicKey: next.publicKey }, ctx);
			if (kept !== null) await secrets.remove({ thing: kept.thing, token: kept.token }, ctx);
			return next;
		}

		async function send(device: StoredDevice, payload: Payload, keepMs: number, ctx: Call): Promise<PushResult> {
			const { sign } = await signerOnce(ctx);
			const result = await push(device, JSON.stringify(payload), {
				keepS: Math.floor(keepMs / 1_000),
				sign: (url, contact) => sign(url, contact, Date.now()),
				by: transport.value ?? post,
				...(ctx.abortSignal && { signal: ctx.abortSignal }),
			});
			if (result.kind === "gone") await store.remove({ person: device.person, device: device.device }, ctx);
			else await store.tried({ device: device.device, problem: result.kind === "failed" ? result.why : "" }, ctx);
			return result;
		}

		/** Those of a person's devices that are still signed in; the others are forgotten. */
		async function signedIn(person: PersonId, devices: readonly StoredDevice[], ctx: Call): Promise<StoredDevice[]> {
			const rows = await allOf((options) => signIns.rows.ofPersonByLastUse.page({ person }, PAGE, ctx, options));
			const live = new Set<string>(rows.map(({ signIn }) => signIn));
			for (const { device, signIn } of devices) if (!live.has(signIn)) await store.remove({ person, device }, ctx);
			return devices.filter(({ signIn }) => live.has(signIn));
		}

		/** Whether the person had it on screen since it began to wait. */
		const isOnScreen = (person: PersonId, { at, shownAt, inInbox }: Matter): boolean =>
			[...shownAt, ...(inInbox ? ["inbox"] : [])].some((place) => {
				const one = `${person} ${place}`;
				return shown.includes(one) || (seenAt.get(one) ?? 0) >= at;
			});

		const waits = new Map<PersonId, { readonly fails: number; readonly until: number }>();

		async function noticeTo(
			person: PersonId,
			devices: readonly StoredDevice[],
			now: number,
			shared: {
				readonly host: Server;
				readonly talks: Awaited<ReturnType<typeof coordinatorSessions>>;
				read: () => ReturnType<typeof readBy>;
			},
			ctx: Call,
		): Promise<void> {
			const live = await signedIn(person, devices, ctx);
			if (live.length === 0 || (waits.get(person)?.until ?? 0) > now) return;
			const since = Math.min(...live.map(({ addedAt }) => addedAt));
			const rows = await allOf((options) => store.told.of.page({ person }, PAGE, ctx, options));
			const told = new Set(rows.map(({ key }) => key));
			const know = (keys: string[]) => store.tell({ person, keys, at: now as EpochMs, sent: false }, ctx);
			/** Whether it is news; what the person is looking at, or was told by another name, isn't, and stays so. */
			const isNews = async (matter: Matter): Promise<boolean> => {
				const { keys, at } = matter;
				const known = keys.filter((key) => told.has(key));
				if (known.length === keys.length || at <= since) return false;
				if (known.length === 0 && !isOnScreen(person, matter)) return true;
				await know(keys);
				return false;
			};
			const lately = rows.filter(({ sent, at }) => sent && at > now - DAY_MS).length;
			const looksOf = async (place: WorkspaceId) => {
				const { looks } = await settingsAt(place, ctx);
				return isQuiet(now, looks) || lately >= looks.wakesPerDay ? undefined : looks;
			};

			const waiting = await waitingFor(person, shared.talks, shared.host, ctx);
			const due: Matter[] = [];
			let keep = KEEP_MS;
			const take = async (matter: Matter, isWanted = async () => true) => {
				if (matter.due > now) return;
				const looks = await looksOf(matter.place);
				if (looks === undefined || !(await isWanted())) return;
				keep = Math.min(keep, keepFor(now, looks));
				due.push(matter);
			};
			const asking = new Set<WorkspaceId>();
			for (const matter of waiting) {
				if (!(await isNews(matter))) continue;
				asking.add(matter.place);
				await take(matter);
			}
			for (const answer of answersOf(shared.talks)) {
				if (!(await isNews(answer))) continue;
				// What its session asks is told, or will be: one notice for both.
				if (asking.has(answer.session as unknown as WorkspaceId)) {
					await know(answer.keys);
					continue;
				}
				await take(answer, async () => {
					const read = await shared.read();
					if (!read.get(person)?.has(answer.session)) return false;
					const isSeen = [...read.values()].some((marks) => (marks.get(answer.session) ?? 0) >= answer.answeredAt);
					if (isSeen) await know(answer.keys);
					return !isSeen;
				});
			}
			if (due.length === 0) return;

			const details = (await store.details.of.page({ person }, 1, ctx)).items[0] ?? false;
			const [first] = due as [Matter];
			const isOne = due.length === 1;
			const payload = {
				title: details && isOne ? first.title : "Bots",
				body: !details ? "Something waits for you." : isOne ? first.body : `${due.length} things wait for you.`,
				path: isOne ? first.path : LIST_PATH,
				tag: first.keys[0]!,
			};
			const results = await Promise.all(live.map((device) => send(device, payload, keep, ctx)));
			if (results.some(({ kind }) => kind === "sent")) {
				waits.delete(person);
				await store.tell({ person, keys: due.flatMap(({ keys }) => keys), at: now as EpochMs, sent: true }, ctx);
				return;
			}
			const fails = (waits.get(person)?.fails ?? 0) + 1;
			waits.set(person, { fails, until: now + Math.min(AGAIN_MS * 2 ** (fails - 1), AGAIN_MAX_MS) });
		}

		async function step(now: number, ctx: Call): Promise<void> {
			const byPerson = new Map<PersonId, StoredDevice[]>();
			for (const device of await allOf((options) => store.devices.all.page({}, PAGE, ctx, options)))
				byPerson.set(device.person, [...(byPerson.get(device.person) ?? []), device]);
			if (byPerson.size === 0) return;
			const { host: server } = runtime.value;
			let read: ReturnType<typeof readBy> | undefined;
			const shared = {
				host: server,
				talks: await coordinatorSessions(ctx),
				read: () => {
					read ??= readBy(server, ctx);
					return read;
				},
			};
			await Promise.all(
				[...byPerson].map(async ([person, devices]) => {
					try {
						await noticeTo(person, devices, now, shared, ctx);
					} catch (error) {
						ctx.abortSignal?.throwIfAborted();
						reportError("bots: sending a notice", error, ctx);
					}
				}),
			);
		}

		/** One step at a time: two at once would tell the same. */
		let last: Promise<unknown> = Promise.resolve();
		return {
			publicKey: async (_args, ctx) => (await signerOnce(ctx)).publicKey,
			step: async ({ now }, ctx) => {
				const mine = last.then(() => runtime.value.host.root((root) => step(now, root), ctx));
				last = mine.catch(() => {});
				await mine;
				return null;
			},
			test: async ({ person, device }, ctx) => {
				const own = (await store.devices.of.page({ person }, PAGE, ctx)).items;
				const [found] = await signedIn(
					person,
					own.filter((row) => row.device === device),
					ctx,
				);
				if (found === undefined) throw invalid("args", "bots: there is no such device");
				const payload = { title: "Bots", body: "Notices work on this device.", path: LIST_PATH, tag: "test" };
				return send(found, payload, 60_000, ctx);
			},
		};
	});
}
