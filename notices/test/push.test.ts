// Adapted in part from Alerts by Jan Bureš, MIT (https://github.com/jan-bures/pi-roam-plugins, b8b2aee): THIRD_PARTY_NOTICES.md.
// The push protocol against the RFCs' own examples, where the server may push, and until when a notice may arrive.
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { globalAgent } from "node:https";
import { createServer } from "node:net";
import { it, mock } from "node:test";
import { FIRST_SETTINGS } from "../../contract.ts";
import { isPublicAddress, publicLookup, pushAddress } from "../push/address.ts";
import { encrypt, PAYLOAD_MAX, validKeys } from "../push/encrypt.ts";
import { type Post, post, push } from "../push/post.ts";
import { newVapidJwk, vapidKey, vapidSigner } from "../push/vapid.ts";
import { keepFor } from "../work.ts";
import { checkVapid, decrypt, testBrowser } from "./stand-in.ts";

const bytes = (text: string) => Buffer.from(text, "base64url");
const p256dh = "BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4";
const auth = "BTBZMqHH6r4Tts7J_aSIgg";

it("encrypts as RFC 8291 shows it, with a new salt and key each time", () => {
	const text = "When I grow up, I want to be a watermelon";
	const fixed = {
		salt: bytes("DGv6ra1nlYgDCS1FRnbzlw"),
		privateKey: bytes("yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw"),
	};
	const made = encrypt(Buffer.from(text), { p256dh, auth }, fixed);
	assert.equal(
		made.toString("base64url"),
		"DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN",
	);
	assert.equal(decrypt(made, bytes("q1dXpw3UpT5VOmu_cf_v6ih07Aems3njxI-JWgLcM94"), bytes(auth)), text);
	const hello = () => encrypt(Buffer.from("hello"), { p256dh, auth });
	assert.notDeepEqual(hello(), hello());
	assert.ok(encrypt(randomBytes(PAYLOAD_MAX), { p256dh, auth }).length <= 4096);
	assert.throws(() => encrypt(randomBytes(PAYLOAD_MAX + 1), { p256dh, auth }));
});

it("knows a subscription's keys from others", () => {
	assert.ok(validKeys({ p256dh, auth }));
	assert.ok(!validKeys({ p256dh, auth: "AAAA" }));
	assert.ok(!validKeys({ p256dh: Buffer.concat([Buffer.from([4]), randomBytes(64)]).toString("base64url"), auth }));
});

it("signs for one push service, for less than a day, and not anew each time", () => {
	const key = vapidKey(newVapidJwk());
	const sign = vapidSigner(key);
	const now = Date.now();
	const at = (url: string, when: number, contact = "https://pi.example.org") => sign(new URL(url), contact, when);
	const first = at("https://web.push.apple.com/a", now);
	const { key: said, claims } = checkVapid(first);
	assert.equal(said, key.publicKey);
	assert.deepEqual([claims.aud, claims.sub], ["https://web.push.apple.com", "https://pi.example.org"]);
	assert.ok(claims.exp * 1000 > now && claims.exp * 1000 - now < 24 * 3_600_000);
	assert.equal(at("https://web.push.apple.com/b", now + 3_600_000), first);
	const later = now + 11 * 3_600_000;
	assert.ok(checkVapid(at("https://web.push.apple.com/a", later)).claims.exp * 1000 > later);
	assert.equal(checkVapid(at("https://fcm.googleapis.com/a", now)).claims.aud, "https://fcm.googleapis.com");
	assert.equal(checkVapid(at("https://fcm.googleapis.com/a", now, "http://localhost:1")).claims.sub, undefined);
});

it("pushes only to the push services it knows, over https", async () => {
	for (const good of [
		"https://fcm.googleapis.com/fcm/send/abc",
		"https://updates.push.services.mozilla.com/wpush/v2/abc",
		"https://web.push.apple.com/abc",
		"https://wns2-par02p.notify.windows.com/w/?token=abc",
	])
		assert.ok(pushAddress(good), good);
	const sent: string[] = [];
	const by: Post = async (url) => {
		sent.push(url.href);
		return 201;
	};
	const { device } = testBrowser("");
	for (const bad of [
		"http://fcm.googleapis.com/x",
		"https://example.com/x",
		"https://localhost/x",
		"https://127.0.0.1/x",
		"https://2130706433/x",
		"https://[::1]/x",
		"https://192.168.1.5/x",
		"https://nas.local/x",
		"https://metadata.google.internal/x",
		"https://web.push.apple.com.example.com/x",
		"https://web.push.apple.com./x",
		"https://evil-push.apple.com/x",
		"https://a.b.push.apple.com/x",
		"https://googleapis.com/x",
		"https://fcm.googleapis.com:8443/x",
		"https://user:pw@fcm.googleapis.com/x",
		"https://example.com\\@fcm.googleapis.com/x",
		"file:///etc/passwd",
		"nonsense",
	]) {
		assert.equal(pushAddress(bad), undefined, bad);
		// Also one that was stored before.
		const to = { ...device, endpoint: bad, contact: "" };
		assert.deepEqual(await push(to, "{}", { keepS: 1, sign: () => "", by }), { kind: "failed", why: "address" });
	}
	assert.deepEqual(sent, []);
});

it("connects to public addresses only, whatever a name points at", async () => {
	for (const good of ["142.250.1.1", "2a00:1450:4001::1"]) assert.ok(isPublicAddress(good), good);
	for (const bad of [
		...["10.1.2.3", "100.100.1.1", "127.0.0.1", "169.254.169.254", "172.20.0.1", "192.168.0.1", "0.0.0.0"],
		...["::1", "::ffff:10.0.0.1", "fd00::1", "fe80::1", "2002:7f00:1::", "nonsense"],
	])
		assert.ok(!isPublicAddress(bad), bad);
	const code = await new Promise((resolve) =>
		publicLookup("localhost", {}, (error) => resolve((error as { code?: string } | null)?.code)),
	);
	assert.equal(code, "EPRIVATE");
});

it("opens no connection to a name that points at a private address", async () => {
	let reached = 0;
	const near = createServer((socket) => {
		reached++;
		socket.destroy();
	});
	await new Promise<void>((resolve) => near.listen(0, "localhost", resolve));
	try {
		const { port } = near.address() as { port: number };
		await assert.rejects(post(new URL(`https://localhost:${port}/x`), Buffer.from("x"), {}), { code: "EPRIVATE" });
		assert.equal(reached, 0);
	} finally {
		near.close();
	}
});

it("uses no connection that was kept, whose address nobody checked", async () => {
	const kept = mock.method(globalAgent, "createConnection");
	try {
		await assert.rejects(post(new URL("https://localhost:1/x"), Buffer.from("x"), {}), { code: "EPRIVATE" });
		assert.equal(kept.mock.callCount(), 0);
	} finally {
		kept.mock.restore();
	}
});

it("says of a failure its status or code, never the address", async () => {
	const { device } = testBrowser("");
	const answers = async (by: Post) => push({ ...device, contact: "" }, "{}", { keepS: 1, sign: () => "", by });
	assert.deepEqual(await answers(async () => 201), { kind: "sent" });
	assert.deepEqual(await answers(async () => 404), { kind: "gone" });
	assert.deepEqual(await answers(async () => 410), { kind: "gone" });
	assert.deepEqual(await answers(async () => 302), { kind: "failed", why: "302" });
	const lost = async () => {
		throw Object.assign(new Error(`connect to ${device.endpoint}`), { code: "ECONNRESET" });
	};
	assert.deepEqual(await answers(lost), { kind: "failed", why: "ECONNRESET" });
});

it("lets no notice arrive in the quiet hours after it was sent", () => {
	const at = (hour: number) => new Date(2026, 5, 10, hour, 30).getTime();
	const looks = { ...FIRST_SETTINGS.looks, quietFrom: 22, quietTo: 7 };
	assert.equal(keepFor(at(21), looks), 30 * 60_000);
	assert.equal(keepFor(at(8), looks), 12 * 3_600_000);
	assert.equal(keepFor(at(21), { ...looks, quietTo: 22 }), 12 * 3_600_000);
});
