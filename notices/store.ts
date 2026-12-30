// What is stored for notices: people's devices, whether they want details, what they were told or saw, and where the vault
// keeps the signing key. Server code of this plugin only: it checks no caller.
// Adapted in part from Alerts by Jan Bureš, MIT: THIRD_PARTY_NOTICES.md.
import {
	and,
	arr,
	bool,
	EpochMs,
	epochNow,
	eq,
	type FacetHost,
	gt,
	inArray,
	invalid,
	lt,
	method,
	nul,
	obj,
	PersonId,
	type PiRoamPrincipal,
	queries,
	query,
	type Static,
	str,
	ThingId,
	union,
	uuidv7,
} from "@earendil-works/pi-roam/v1";
import { botsPlugin } from "../plugin.ts";
import { DEVICES_MAX } from "./contract.ts";
import { messages } from "./messages.ts";

/** Longer than anything waits: a key forgotten earlier would be told again. */
const REMEMBER_MS = 180 * 24 * 3_600_000;

/** What a page and its sign-in say of a device: `signIn` is the one it was added in, `contact` the page's address. */
const GIVEN = {
	person: PersonId,
	endpoint: str(),
	p256dh: str(),
	auth: str(),
	name: str(),
	contact: str(),
	signIn: str(),
};
const DEVICE = { device: str(), ...GIVEN, addedAt: EpochMs, problem: str() };
export const StoredDevice = obj(DEVICE);
export type StoredDevice = Static<typeof StoredDevice>;
/** `sent`: a notice went out for it; else the person saw it first, or another key of the same notice stands for it. */
const TOLD = { person: PersonId, key: str(), at: EpochMs, sent: bool() };
const KEY = { thing: ThingId, token: str(), publicKey: str() };
const Key = obj(KEY);

export const NoticeStore = botsPlugin.local("notice-store", {
	version: 1,
	params: {},
	members: {
		devices: queries(StoredDevice, { of: obj({ person: PersonId }), all: obj({}) }),
		details: queries(bool(), { of: obj({ person: PersonId }) }),
		/** Since when a person wants a notice of every question; no row: they don't. */
		everySince: queries(EpochMs, { of: obj({ person: PersonId }) }),
		/** The last first. */
		told: queries(obj(TOLD), { of: obj({ person: PersonId }), since: obj({ person: PersonId, at: EpochMs }) }),
		add: method(obj(GIVEN)),
		here: method(obj({ person: PersonId, endpoint: str(), signIn: str(), contact: str() })),
		remove: method(obj({ person: PersonId, device: str() })),
		tried: method(obj({ device: str(), problem: str() })),
		showDetails: method(obj({ person: PersonId, details: bool() })),
		tellEvery: method(obj({ person: PersonId, every: bool() })),
		/** Of `keys` the first counts as the notice `sent`. One told before stays as it is. */
		tell: method(obj({ person: PersonId, keys: arr(str()), at: EpochMs, sent: bool() })),
		forget: method(obj({ persons: arr(PersonId) })),
		key: method(obj({}), union([Key, nul()])),
		/** Keeps a new signing key. The devices go: a browser takes pushes signed with the key it subscribed with only. */
		setKey: method(Key),
	},
});

const Devices = botsPlugin.table("notice-devices", {
	version: 1,
	columns: DEVICE,
	key: ["device"],
	indexes: { person: ["person", "device"], endpoint: ["endpoint"] },
});
const Choices = botsPlugin.table("notice-choices", {
	version: 1,
	columns: { person: PersonId, details: bool() },
	key: ["person"],
});
/** Apart from the choices: a version before this one refuses a table that was raised, and leaves one it doesn't know. */
const Every = botsPlugin.table("notice-every", {
	version: 1,
	columns: { person: PersonId, since: EpochMs },
	key: ["person"],
});
const Told = botsPlugin.table("notice-told", {
	version: 1,
	columns: TOLD,
	key: ["person", "key"],
	indexes: { person: ["person", "at"], at: ["at"] },
});
const Keys = botsPlugin.table("notice-keys", { version: 1, columns: { slot: str(), ...KEY }, key: ["slot"] });
/** The one key's. */
const SLOT = "vapid";

type Whose = { person: PersonId };
const devicesOf = ({ person }: Whose) =>
	query(Devices)
		.where((row) => eq(row.person, person))
		.orderBy((row) => row.device, "asc");

export function serveNoticeStore(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(NoticeStore, (_params, self) => {
		const devices = self.table(Devices);
		const choices = self.table(Choices);
		const every = self.table(Every);
		const told = self.table(Told);
		const keys = self.table(Keys);
		return {
			devices: self.queries(
				devices,
				{ map: (row) => row },
				{ of: devicesOf, all: (_args: Record<never, never>) => query(Devices) },
			),
			details: self.queries(
				choices,
				{ map: ({ details }) => details, reads: ["details"] },
				{ of: ({ person }: Whose) => query(Choices).where((row) => eq(row.person, person)) },
			),
			everySince: self.queries(
				every,
				{ map: ({ since }) => since, reads: ["since"] },
				{ of: ({ person }: Whose) => query(Every).where((row) => eq(row.person, person)) },
			),
			told: self.queries(
				told,
				{ map: (row) => row },
				{
					of: ({ person }: Whose) =>
						query(Told)
							.where((row) => eq(row.person, person))
							.orderBy((row) => row.at, "desc"),
					since: ({ person, at }: Whose & { at: EpochMs }) =>
						query(Told)
							.where((row) => and(eq(row.person, person), gt(row.at, at)))
							.orderBy((row) => row.at, "desc"),
				},
			),
			add: (given, ctx) =>
				self.tx(async (tx) => {
					const same = query(Devices).where((row) => eq(row.endpoint, given.endpoint));
					let known: StoredDevice | undefined;
					for await (const row of tx.rows(devices, same)) known = row;
					// Whoever holds the browser has its keys too, and then it is theirs now. The address alone proves nothing.
					if (known !== undefined && (known.p256dh !== given.p256dh || known.auth !== given.auth))
						throw invalid("args", "bots: this push address is another subscription's");
					let others = 0;
					for await (const row of tx.rows(devices, devicesOf(given))) if (row.device !== known?.device) others++;
					if (others >= DEVICES_MAX)
						throw invalid("args", "bots: too many devices", { message: messages.message("tooMany") });
					// Of somebody else before, it is a new one: what waited until now is no news to it.
					const mine = known?.person === given.person ? known : undefined;
					if (known !== undefined && mine === undefined) tx.delete(devices, { device: known.device });
					const { device = uuidv7(), addedAt = epochNow() } = mine ?? {};
					tx.put(devices, { ...given, device, addedAt, problem: "" });
					return null;
				}, ctx),
			here: ({ person, endpoint, signIn, contact }, ctx) =>
				self.tx(async (tx) => {
					const own: StoredDevice[] = [];
					for await (const row of tx.rows(devices, devicesOf({ person })))
						if (row.endpoint === endpoint && (row.signIn !== signIn || row.contact !== contact)) own.push(row);
					for (const { device } of own) tx.update(devices, { device }, { signIn, contact });
					return null;
				}, ctx),
			remove: ({ person, device }, ctx) =>
				self.tx(async (tx) => {
					if ((await tx.get(devices, { device }))?.person === person) tx.delete(devices, { device });
					return null;
				}, ctx),
			tried: ({ device, problem }, ctx) =>
				self.tx(async (tx) => {
					const row = await tx.get(devices, { device });
					if (row !== undefined && row.problem !== problem) tx.update(devices, { device }, { problem });
					return null;
				}, ctx),
			showDetails: (row, ctx) =>
				self.tx(async (tx) => {
					tx.put(choices, row);
					return null;
				}, ctx),
			tellEvery: ({ person, every: isOn }, ctx) =>
				self.tx(async (tx) => {
					if (!isOn) tx.delete(every, { person });
					else if ((await tx.get(every, { person })) === undefined) tx.put(every, { person, since: epochNow() });
					return null;
				}, ctx),
			tell: ({ person, keys, at, sent }, ctx) =>
				self.tx(async (tx) => {
					let counts = sent;
					for (const key of new Set(keys)) {
						if ((await tx.get(told, { person, key })) !== undefined) continue;
						tx.put(told, { person, key, at, sent: counts });
						counts = false;
					}
					tx.deleteWhere(told, (row) => lt<number>(row.at, epochNow() - REMEMBER_MS));
					return null;
				}, ctx),
			forget: ({ persons }, ctx) =>
				self.tx(async (tx) => {
					tx.deleteWhere(devices, (row) => inArray(row.person, persons));
					tx.deleteWhere(choices, (row) => inArray(row.person, persons));
					tx.deleteWhere(every, (row) => inArray(row.person, persons));
					tx.deleteWhere(told, (row) => inArray(row.person, persons));
					return null;
				}, ctx),
			key: (_args, ctx) =>
				self.tx(async (tx) => {
					const row = await tx.get(keys, { slot: SLOT });
					return row === undefined ? null : { thing: row.thing, token: row.token, publicKey: row.publicKey };
				}, ctx),
			setKey: (next, ctx) =>
				self.tx(async (tx) => {
					tx.put(keys, { slot: SLOT, ...next });
					tx.deleteWhere(devices, (row) => gt(row.device, ""));
					return null;
				}, ctx),
		};
	});
}
