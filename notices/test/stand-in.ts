// Adapted from Alerts by Jan Bureš, MIT (https://github.com/jan-bures/pi-roam-plugins, b8b2aee): THIRD_PARTY_NOTICES.md.
// A stand-in for every push service, in place of the one way out: nothing leaves this machine. Beside it the browser that
// can read what came (at a name no service has): decryption is written here from the RFC, not shared with the plugin.
import assert from "node:assert/strict";
import { createDecipheriv, createECDH, createPublicKey, hkdfSync, randomBytes, verify } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Post } from "../push/post.ts";

type Got = { readonly url: string; readonly headers: Readonly<Record<string, string>>; readonly body: Buffer };
export const got: Got[] = [];
/** The status a push address answers with, 201 where none is set; 0: no answer at all. */
export const statuses = new Map<string, number>();

/**
 * The plugin every test server needs beside Bots: it calls what this file sets, for the server has modules of its own. Its
 * folder is made here, since a plugin can't lie inside another; it names the registry as `../contract.server.ts` does.
 */
export const STAND_IN = mkdtempSync(join(tmpdir(), "bots-push-stand-in-"));
process.on("exit", () => rmSync(STAND_IN, { recursive: true, force: true }));
writeFileSync(
	join(STAND_IN, "plugin.json"),
	JSON.stringify({
		name: "beowulf.bots-push-stand-in",
		version: "0.1.0",
		title: "Push stand-in",
		description: "Takes the notices of Bots in place of every push service.",
		requires: ["beowulf.bots"],
	}),
);
writeFileSync(
	join(STAND_IN, "server.ts"),
	`import { defineFacet, plugin } from "@earendil-works/pi-roam/v1";
const transport = plugin("beowulf.bots").registry("push-transport", { version: 1 });
export default defineFacet((_host, self) => {
	self.contribute(transport, (...args) => globalThis.botsPushStandIn(...args));
});
`,
);
const post: Post = async (url, body, headers) => {
	got.push({ url: url.href, headers, body });
	const status = statuses.get(url.href) ?? 201;
	if (status === 0) throw Object.assign(new Error("no network"), { code: "ENETDOWN" });
	return status;
};
Reflect.set(globalThis, "botsPushStandIn", post);

export function testBrowser(name: string, service = "https://stand-in.push.apple.com") {
	const ecdh = createECDH("prime256v1");
	ecdh.generateKeys();
	const auth = randomBytes(16);
	const device = {
		endpoint: `${service}/${randomBytes(8).toString("hex")}`,
		p256dh: ecdh.getPublicKey("base64url"),
		auth: auth.toString("base64url"),
		name,
	};
	return {
		device,
		/** The notices that came, as its service worker reads them. */
		notices: () =>
			got
				.filter(({ url }) => url === device.endpoint)
				.map(({ body }) => JSON.parse(decrypt(body, ecdh.getPrivateKey(), auth)) as Record<string, string>),
	};
}

export function decrypt(body: Buffer, privateKey: Buffer, auth: Buffer): string {
	const ecdh = createECDH("prime256v1");
	ecdh.setPrivateKey(privateKey);
	const salt = body.subarray(0, 16);
	const length = body[20]!;
	const sender = body.subarray(21, 21 + length);
	const sealed = body.subarray(21 + length);
	const info = Buffer.concat([Buffer.from("WebPush: info\0"), ecdh.getPublicKey(), sender]);
	const input = Buffer.from(hkdfSync("sha256", ecdh.computeSecret(sender), auth, info, 32));
	const key = Buffer.from(hkdfSync("sha256", input, salt, "Content-Encoding: aes128gcm\0", 16));
	const nonce = Buffer.from(hkdfSync("sha256", input, salt, "Content-Encoding: nonce\0", 12));
	const open = createDecipheriv("aes-128-gcm", key, nonce);
	open.setAuthTag(sealed.subarray(-16));
	const padded = Buffer.concat([open.update(sealed.subarray(0, -16)), open.final()]);
	assert.equal(padded.at(-1), 2, "the last record's mark");
	return padded.subarray(0, -1).toString();
}

/** Checks a VAPID header's signature with the key it names; that key and its claims. */
export function checkVapid(header: string): { key: string; claims: { aud: string; exp: number; sub?: string } } {
	const [, token, key] = /^vapid t=([^,]+), ?k=(.+)$/.exec(header) ?? [];
	assert.ok(token !== undefined && key !== undefined, header);
	const [head, body, signature] = token.split(".") as [string, string, string];
	assert.deepEqual(JSON.parse(Buffer.from(head, "base64url").toString()), { typ: "JWT", alg: "ES256" });
	const point = Buffer.from(key, "base64url");
	const jwk = {
		kty: "EC",
		crv: "P-256",
		x: point.subarray(1, 33).toString("base64url"),
		y: point.subarray(33).toString("base64url"),
	};
	const publicKey = createPublicKey({ key: jwk, format: "jwk" });
	assert.ok(
		verify(
			"sha256",
			Buffer.from(`${head}.${body}`),
			{ key: publicKey, dsaEncoding: "ieee-p1363" },
			Buffer.from(signature, "base64url"),
		),
		"the signature",
	);
	return { key, claims: JSON.parse(Buffer.from(body, "base64url").toString()) };
}
