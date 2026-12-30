// Sends the notices that are due, one step. What a person may see, whether something still waits and whether a device is
// still signed in is read anew in each. A matter is stored as told once a push service took its notice for one device, so
// none is lost to a network that is away; the devices whose service refused are tried again. One told twice after a crash
// or a restart in between replaces the first on the device. An error of one person, matter or device keeps no other back.
import {
	arr,
	type Ctx,
	type EpochMs,
	type FacetHost,
	int,
	invalid,
	method,
	obj,
	PersonId,
	type PiRoamPrincipal,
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
import { OnScreen, OTHERS, PushResult } from "./contract.ts";
import {
	answersOf,
	coordinatorSessions,
	eachApart,
	inTime,
	isReadByAny,
	LIST_PATH,
	type Matter,
	mayTell,
	orElse,
	readUpTo,
	type Server,
	signedInPeople,
	waitingFor,
} from "./matters.ts";
import { post, push } from "./push/post.ts";
import { newVapidJwk, vapidKey, vapidSigner } from "./push/vapid.ts";
import { NoticeStore, type StoredDevice } from "./store.ts";
import type { Payload } from "./worker-file.ts";

type Call = Ctx<PiRoamPrincipal>;
type Signer = { readonly publicKey: string; readonly sign: ReturnType<typeof vapidSigner> };

const PAGE = 100;
const READ_MS = 10_000;
/** The first wait after a device's service refused; it doubles up to the last. */
const AGAIN_MS = 30_000;
const AGAIN_MAX_MS = 3_600_000;
/** So often is one device tried with what another device has: for about an hour. */
const TRIES_MAX = 8;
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

const keysOf = ({ keys, about }: Matter): string[] => (about === undefined ? keys : [...keys, about]);

/** One notice for all that is due: only that something waits, or with `details` what. */
function payloadOf(due: readonly { readonly matter: Matter }[], details: boolean): Payload {
	const [{ matter: first }] = due as [{ matter: Matter }];
	const isOne = due.length === 1;
	return {
		title: details && isOne ? first.title : "Bots",
		body: !details ? "Something waits for you." : isOne ? first.body : `${due.length} things wait for you.`,
		path: isOne ? first.path : LIST_PATH,
		tag: first.keys[0]!,
	};
}

/** This plugin's server code only. */
export const NoticeWork = botsPlugin.local("notice-work", {
	version: 1,
	params: {},
	members: {
		publicKey: method(obj({}), str()),
		/** Sends what is due at `now`. */
		step: method(obj({ now: int() })),
		/** What a person saw goes to none of their devices any more. */
		seen: method(obj({ person: PersonId, keys: arr(str()) })),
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
			// What came of it stands, whether or not it can be noted.
			await orElse(
				() =>
					result.kind === "gone"
						? store.remove({ person: device.person, device: device.device }, ctx)
						: store.tried({ device: device.device, problem: result.kind === "failed" ? result.why : "" }, ctx),
				null,
				ctx,
			);
			return result;
		}

		/** Those of a person's devices that are still signed in; the others are forgotten. */
		async function signedIn(person: PersonId, devices: readonly StoredDevice[], ctx: Call): Promise<StoredDevice[]> {
			const rows = await allOf((options) => signIns.rows.ofPersonByLastUse.page({ person }, PAGE, ctx, options));
			const live = new Set<string>(rows.map(({ signIn }) => signIn));
			for (const { device, signIn } of devices)
				if (!live.has(signIn)) await orElse(() => store.remove({ person, device }, ctx), null, ctx);
			return devices.filter(({ signIn }) => live.has(signIn));
		}

		/** Whether the person had it on screen since it began to wait. */
		const isOnScreen = (person: PersonId, { at, shownAt, inInbox }: Matter): boolean =>
			[...shownAt, ...(inInbox ? ["inbox"] : [])].some((place) => {
				const one = `${person} ${place}`;
				return shown.includes(one) || (seenAt.get(one) ?? 0) >= at;
			});

		type Refused = { person: PersonId; fails: number; until: number; readonly lacks: Map<string, number> };
		/** The devices whose service refused: until when they rest, and what they lack that another has, by its tries. */
		const refused = new Map<string, Refused>();
		const lacks = ({ device }: StoredDevice, { keys }: Matter) =>
			keys.some((key) => refused.get(device)?.lacks.has(key) === true);

		type Shared = {
			readonly host: Server;
			readonly talks: Awaited<ReturnType<typeof coordinatorSessions>>;
			readonly people: () => Promise<PersonId[]>;
		};
		type Due = { readonly matter: Matter; readonly isNew: boolean; readonly keep: number };

		/** What is due for the person: news, or what one of their devices lacks. `answers`: those a question stands for. */
		async function dueFor(person: PersonId, live: readonly StoredDevice[], now: number, shared: Shared, ctx: Call) {
			const since = Math.min(...live.map(({ addedAt }) => addedAt));
			const rows = await allOf((options) => store.told.of.page({ person }, PAGE, ctx, options));
			const told = new Set(rows.map(({ key }) => key));
			const know = (keys: string[]) => store.tell({ person, keys, at: now as EpochMs, sent: false }, ctx);
			/** Whether it is news; what the person is looking at, or was told by another name, isn't, and stays so. */
			const isNews = async (matter: Matter): Promise<boolean> => {
				const { at, about } = matter;
				const keys = keysOf(matter);
				const known = matter.keys.filter((key) => told.has(key));
				if (known.length === matter.keys.length) {
					if (about !== undefined && !told.has(about)) await know([about]);
					return false;
				}
				if (at <= since) return false;
				if (known.length === 0 && !isOnScreen(person, matter)) return true;
				await know(keys);
				return false;
			};
			const lately = rows.filter(({ sent, at }) => sent && at > now - DAY_MS);
			const others = lately.filter(({ key }) => key.startsWith(OTHERS)).length;
			const spent = ({ isOther }: Matter) => (isOther ? others : lately.length - others);
			const due: Due[] = [];
			/** The looks' settings by place, read once a step: what is held back may be many. */
			const looksAt = new Map<WorkspaceId, Settings["looks"]>();
			const take = async (matter: Matter, isNew: boolean, isWanted = async () => true) => {
				if (!isNew && (isOnScreen(person, matter) || !live.some((device) => lacks(device, matter)))) return;
				if (matter.due > now) return;
				const looks =
					looksAt.get(matter.place) ??
					(await inTime(shared.host, (own) => settingsAt(matter.place, own), ctx)).looks;
				looksAt.set(matter.place, looks);
				if (isQuiet(now, looks) || (isNew && spent(matter) >= looks.wakesPerDay) || !(await isWanted())) return;
				due.push({ matter, isNew, keep: keepFor(now, looks) });
			};
			/** By session, the news of what it asks. */
			const asking = new Map<WorkspaceId, Matter>();
			const [everySince] = (await store.everySince.of.page({ person }, 1, ctx)).items;
			for (const matter of await waitingFor(person, shared.talks, shared.host, ctx, everySince))
				await orElse(
					async () => {
						const isNew = await isNews(matter);
						if (isNew) asking.set(matter.place, matter);
						await take(matter, isNew);
					},
					undefined,
					ctx,
				);
			const answers = new Map<Matter, string[]>();
			for (const answer of answersOf(shared.talks))
				await orElse(
					async () => {
						const isNew = await isNews(answer);
						// Its question is told, or will be: one notice for both, and the answer's own if that never goes.
						const question = asking.get(answer.session as unknown as WorkspaceId);
						if (question !== undefined) {
							answers.set(question, [...(answers.get(question) ?? []), ...answer.keys]);
							return;
						}
						await take(answer, isNew, async () => {
							if ((await readUpTo(person, answer, shared.host, ctx)) === undefined) return false;
							const isSeen = await isReadByAny(await shared.people(), answer, shared.host, ctx);
							if (isSeen) await know(answer.keys);
							return !isSeen;
						});
					},
					undefined,
					ctx,
				);
			return { due, answers };
		}

		async function noticeTo(
			person: PersonId,
			devices: readonly StoredDevice[],
			now: number,
			shared: Shared,
			ctx: Call,
		): Promise<void> {
			const live = await signedIn(person, devices, ctx);
			if (live.length === 0 || live.every(({ device }) => (refused.get(device)?.until ?? 0) > now)) return;
			const { due, answers } = await dueFor(person, live, now, shared, ctx);
			if (due.length === 0) return;
			const details = (await store.details.of.page({ person }, 1, ctx)).items[0] ?? false;
			const tried = await Promise.all(
				live.map(async (device) => {
					const its = due.filter(({ matter, isNew }) =>
						isNew ? matter.at > device.addedAt : lacks(device, matter),
					);
					if (its.length === 0 || (refused.get(device.device)?.until ?? 0) > now)
						return { device, its, kind: "resting" as const };
					const keep = Math.min(...its.map((one) => one.keep));
					const failed = { kind: "failed" as const, why: "error" };
					const isTold = details && (its.length > 1 || (await mayTell(its[0]!.matter, shared.host, ctx)));
					const { kind } = await orElse(() => send(device, payloadOf(its, isTold), keep, ctx), failed, ctx);
					return { device, its, kind };
				}),
			);
			const news = due.filter(({ isNew }) => isNew);
			const nowTold = news.filter((one) => tried.some(({ its, kind }) => kind === "sent" && its.includes(one)));
			for (const { device, its, kind } of tried) {
				if (kind === "sent") {
					const row = refused.get(device.device);
					for (const { matter } of its) for (const key of keysOf(matter)) row?.lacks.delete(key);
					if (row !== undefined) Object.assign(row, { fails: 0, until: 0 });
				}
				if (kind === "sent" || kind === "gone") continue;
				const { fails = 0, until = 0, lacks: lacking = new Map() } = refused.get(device.device) ?? {};
				const isFailed = kind === "failed";
				for (const one of its) {
					// What no device has stays news, and is tried on.
					if (one.isNew && !nowTold.includes(one)) continue;
					const [key] = one.matter.keys.filter((each) => lacking.has(each));
					const tries = (key === undefined ? 0 : lacking.get(key)!) + (isFailed ? 1 : 0);
					for (const each of one.matter.keys) lacking.delete(each);
					if (tries < TRIES_MAX) lacking.set(one.matter.keys[0]!, tries);
				}
				refused.set(device.device, {
					person,
					fails: fails + (isFailed ? 1 : 0),
					until: isFailed ? now + Math.min(AGAIN_MS * 2 ** fails, AGAIN_MAX_MS) : until,
					lacks: lacking,
				});
			}
			if (nowTold.length === 0) return;
			const keys = nowTold.flatMap(({ matter }) => [...keysOf(matter), ...(answers.get(matter) ?? [])]);
			// With one of Bots' own among them the notice would have gone anyway, and is one of those.
			if (nowTold.every(({ matter }) => matter.isOther)) keys.unshift(`${OTHERS}${keys[0]}`);
			await store.tell({ person, keys, at: now as EpochMs, sent: true }, ctx);
		}

		async function step(now: number, ctx: Call): Promise<void> {
			const byPerson = new Map<PersonId, StoredDevice[]>();
			const devices = await allOf((options) => store.devices.all.page({}, PAGE, ctx, options));
			for (const device of devices) byPerson.set(device.person, [...(byPerson.get(device.person) ?? []), device]);
			for (const id of refused.keys()) if (!devices.some(({ device }) => device === id)) refused.delete(id);
			if (byPerson.size === 0) return;
			const { host: server } = runtime.value;
			let people: Promise<PersonId[]> | undefined;
			const shared: Shared = {
				host: server,
				talks: await coordinatorSessions(server, ctx),
				people: () => {
					people ??= orElse(() => inTime(server, signedInPeople, ctx), [], ctx);
					return people;
				},
			};
			await eachApart(byPerson, ([person, own]) => noticeTo(person, own, now, shared, ctx), ctx);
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
			seen: async ({ person, keys }) => {
				for (const one of refused.values())
					if (one.person === person) for (const key of keys) one.lacks.delete(key);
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
