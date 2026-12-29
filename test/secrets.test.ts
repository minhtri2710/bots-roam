// What no memory keeps, and what it must not take for a secret. The values are put together here, so that no scanner takes them for real.
import assert from "node:assert/strict";
import { it } from "node:test";
import { masked, type SecretKind, secretIn } from "../src/secrets.ts";

const word = ["Tr0ub", "4dor"].join("");
const card = ["4111", "1111", "1111", "1111"];
const long = "a1B2".repeat(10);
const SECRETS: Record<SecretKind, readonly (readonly [text: string, secret: string])[]> = {
	privateKey: ["", "RSA ", "OPENSSH ", "EC "].map((of) => {
		const pem = [`-----BEGIN ${of}PRIVATE`, `KEY-----\nabc\n-----END ${of}PRIVATE`, "KEY-----"].join(" ");
		return [`Deploy with ${pem} please`, "abc"] as const;
	}),
	key: [
		...[
			`sk-${long}`,
			`sk-ant-api03-${long}`,
			`sk_live_${long}`,
			`ghp_${long}`,
			`github_pat_${long}`,
			`glpat-${long}`,
		].map((key) => [`Use ${key} here`, key] as const),
		...[`xoxb-${long}`, `AKIA${"A1B2".repeat(4)}`, `AIza${long}`, `npm_${long}`, `eyJ${long}.eyJ${long}.${long}`].map(
			(key) => [`Use ${key} here`, key] as const,
		),
		[`https://hooks.slack.com/services/T0/B0/${long}`, long],
		[`https://calendar.google.com/calendar/ical/a/private-${"0a1b".repeat(8)}/basic.ics`, "0a1b0a1b"],
		[`The API key is ${long}`, long],
		[`client_secret = "${long}"`, long],
		[`Khoá API: ${long}`, long],
		[`curl -H "Authorization: Bearer ${long}"`, long],
	],
	password: [
		[`The password for staging is ${word}`, word],
		[`password: ${word}`, word],
		[`Password=${word}`, word],
		[`DB_PASSWORD=${word}`, word],
		[`{"password": "${word}"}`, word],
		[`**Password:** ${word}`, word],
		[`Password:\n${word}`, word],
		[`the wifi password is now ${word}.`, word],
		[`The password is "banana"`, "banana"],
		["Password: banana", "banana"],
		["The password is 123456", "123456"],
		[`Log in with password ${word}`, word],
		[`${word} is the password`, word],
		[`Mật khẩu wifi là ${word}`, word],
		[`Mật khẩu: ${word}`, word],
		[`mat khau la ${word}`, word],
		[`${word} là mật khẩu`, word],
		[`pass wifi là ${word}`, word],
		[`Mật khẩu wifi là ${word}`.normalize("NFD"), word],
		[`pass\u200bword: ${word}`, word],
		[`Recovery code: ${word}`, word],
		[`my password's ${word}`, word],
		[`password for the db, user ann: ${word}`, word],
		[`Password (staging): ${word}`, word],
		[`The password to log in to the staging server at Acme is ${word}`, word],
		[`The password was changed to ${word}`, word],
		[`Use ${word} as the password`, word],
		[`Đổi mật khẩu thành ${word}`, word],
	],
	code: [
		["The PIN is 4821.", "4821"],
		["PIN 4821", "4821"],
		["pin: 4821", "4821"],
		["PIN for the door: 4821", "4821"],
		["4821 is the PIN", "4821"],
		["OTP 482193", "482193"],
		["Your verification code is 482 193.", "482 193"],
		["The door code is 48213", "48213"],
		["The code to the door is 4821", "4821"],
		["CVV: 482", "482"],
		["Mã PIN là 4821", "4821"],
		["Mã PIN của thẻ là 4821", "4821"],
		["Mã OTP: 482193", "482193"],
		["mã xác nhận là 482193", "482193"],
		["482193 là mã OTP", "482193"],
	],
	card: [
		[`Pay with ${card.join(" ")}`, card.join(" ")],
		[`Card ${card.join("-")}, 12/29`, card.join("-")],
		[card.join(""), card.join("")],
		[["3782", "822463", "10005"].join(" "), "822463"],
	],
	signIn: [
		[`postgres://shop:${word}@db.example.com/shop`, word],
		[`https://ann:${word}@example.com`, word],
		[`https://example.com/feed?token=${long}`, long],
	],
};

/** Found by a judge: the word stands right beside the value. */
const BESIDE: Record<string, readonly string[]> = {
	[word]: [
		...[
			"Set password to W",
			"We set the password to W",
			"Password has been set to W",
			"password will be W",
			"password - W",
		],
		...[
			"password – W",
			"Password (wifi) W",
			"pass W",
			"Pass wifi: W",
			"password | W",
			"| Password | W |",
			"password: [W]",
		],
		...[
			"password: <W>",
			"password: {W}",
			"password: $W",
			"password： W",
			"ｐａｓｓｗｏｒｄ: W",
			"password for the form page is W",
		],
		...["The password from 1Password is W", "mật khẩu đã đổi thành W", "matkhau: W", "mk wifi: W", "mật mã: W"],
		"https://h.com/?pw=W",
	],
	[long]: [
		...["API key W", "api key for prod W", "token W", "client secret W", "aws secret W", "The key is W", "key: W"],
		"https://W@github.com/a/b",
	],
	letmein: ["password: W, user: ann", "https://h.com/?password=W"],
	JBSWY3DPEHPK3PXP: ["TOTP secret W"],
	"YW5uOlRyMHViNGRvcg==": ["Authorization: Basic W"],
	"sk-proj-abcdefghijklmnopqrstuvwx": ["Use W here"],
	"482193": ["passcode W", "access code W"],
	"88888888": ["mật khẩu wifi W"],
	"1234-5678": ["backup code W"],
	"4821": [
		...["pin W", "entry code is W", "safe code W", "code for the front door: W", "The gate code: #W", "Mã PIN thẻ W"],
		...["Mã mở cửa: W", "mã khóa cửa là W", "mã số két là W", "mật mã là W"],
	],
	[card.join(".")]: ["Card W"],
	[card.join("–")]: ["Card W"],
	[card.join("  ")]: ["Card W"],
	[card.join("\n")]: ["Card W"],
	[card.join(" ")]: ["Card W 123", "Card W exp 12/29"],
	[card.join("")]: ["Card W 123"],
};

const ORDINARY = [
	"Pass timeout=5000 to the call",
	"Pass size = 1200 for the chart",
	"pass limit=200000 to the query",
	"pass seed=12345678 for a fixed run",
	"pass --port=5432 to the server",
	"Pass the flag mode=node26 on CI",
	"We pass retries=1200 there",
	"mk facebook hết 5000000",
	"mk đợt này tăng 150000 lượt",
	"mk cho sản phẩm iphone17",
	"mk chiến dịch Tet2026",
	"Mật khẩu lưu trong server2",
	"Mật khẩu dùng thuật toán sha256",
	"Pass this build to staging v2beta1",
	"Pass the parcel to Ann by 20261228",
	"Please pass the id to order 24681012",
	"Tests pass on CI: node26",
	"All checks pass on the new runner: node26",
	"Checks pass in e2e: 120",
	"They pass on every machine: macos15",
	"Pass rate of the suite: 99.95%",
	"Pass count in e2e: 1200",
	"Boarding pass for Hue: A1234",
	"mk 2026: tăng 10%",
	"mk facebook: tăng 10% so với 2025",
	"mk quý 3: 50000000 đồng",
	"Chi phí mk 2026 tăng",
	"Ngân sách mk 50000000 đồng",
	"Kế hoạch mk cho năm 2026",
	"We pass 1000000 events a day",
	"Mật khẩu của máy in ở trong 1Password",
	"Mật khẩu wifi đổi ngày 2026-12-28",
	"Login for staging: see https://acme.com/login2",
	"Login for staging: use SSO / Google",
	"User for the demo: Ann / Bob",
	"Login on phones: 120 / 1200",
	"Account of the week: Acme, Hue",
	"Login for staging: runs on localhost:3000",
	"Login for staging: from 14:30",
	"120 tests pass 200000 rows",
	"All checks pass 128000 tokens to the model",
	"We pass 100000 records at once",
	"First pass 200000 rows, second pass the rest",
	"The tests pass 2026-12-28",
	"Pass 5432 as the port",
	"The pass is 1200 m high",
	"The second pass is v2_draft",
	"Mã nhà cung cấp: 20391",
	"Mã nhà thầu là 4821",
	"Mã số nhà: 1234",
	"mã cửa hàng là 12345",
	"Mã cửa hàng: 102938",
	"Mã số thuế là 0312345678",
	"The password is printed on the router",
	"The password is handled by the login form",
	"The password was mailed to Ann",
	"The password is configurable",
	"Password: contact IT",
	"password: redacted",
	"Password: Lan has it",
	"Mật khẩu: Lan giữ",
	"The password: Ann knows it",
	"mật khẩu: liên hệ Lan",
	"Mật khẩu là tùy chọn",
	"Mật khẩu là trường bắt buộc.",
	"wifi: 2.4GHz / 5GHz",
	"The password is stored in Vault",
	"The password is kept by Ann",
	"The password is not in the repository",
	"The password is needed for the deploy",
	"The wifi password is on the fridge",
	"Password is optional for guests",
	"password: str",
	"Passwords are hashed",
	"Password managers are good",
	"We talked about the password and Ann is happy",
	"The password page is blue",
	"The password was lost, ask Ann: she knows",
	"Mật khẩu là gì?",
	"Mật khẩu đã được đổi",
	"Mật khẩu - ít nhất 12 ký tự",
	"Mật khẩu wifi là do Lan giữ",
	"JWT_SECRET=$JWT_SECRET",
	"JWT_SECRET is set in the env",
	"GITHUB_TOKEN: secrets.GITHUB_TOKEN",
	"SESSION_SECRET: stored in Vault",
	"PRIMARY_KEY=order_id",
	"MAX_TOKEN=128000",
	"mysql -u root -p shop",
	"mysql -u root -p$DB_PASSWORD shop",
	"mysql -P3306 --port 3306",
	"curl -u ann:$TOKEN https://h.com",
	"docker login -u ann --password-stdin",
	"Login page: https://example.com/login2",
	"Login runs on localhost:3000",
	"Login at 14:30",
	"The login fix is in auth/login2.ts:12",
	"The user tests pass 1200 times",
	"User tests: 120 / 1200",
	"Login / Sign up",
	"The account is ann / acme",
	"The API key is required",
	"The access token is in the keychain",
	"re_render_everything_after_2_seconds",
	"secret_name_of_the_shop_2024",
	"https://example.com/?page=settings",
	"First pass: v2_draft",
	"First pass = 2026",
	"Boarding pass: A1234",
	"On the second pass: use_cache",
	"The login code is 1200 lines",
	"login code was 1500 lines before",
	"The verification code is 2000 lines",
	"The security code review is 2026",
	"security code scanning: 2026",
	"2024 was the security code rewrite",
	"2026 is the PIN year",
	"Secret name: shop-prod-tls-2026",
	"api key name is shop-prod-2026-key",
	"The deploy key is id_ed25519_bots",
	"design token = color-blue-500-dark",
	"Design token: spacing-large-16px",
	"sk-learn-2024-compatible-x",
	"sk-toggleable__label-arrow2",
	"postgres://postgres:postgres@localhost:5432/test",
	"http://user:password@localhost:3000",
	"redis://default:redis@localhost",
	"ftp://anonymous:guest@ftp.org",
	"postgres://postgres:postgres@example.com/test",
	"The password is in 1Password.",
	"The password is in 1Password: item Shop2024",
	"Password: see 1Password",
	"Password: 1Password",
	"The password manager is 1Password",
	"Mật khẩu ở trong 1Password.",
	"Mật khẩu: trong 1Password",
	"1Password is our password manager",
	"The password is wrong.",
	"The password is required",
	"Password: required",
	"password: string",
	"Passwords are 12+ characters",
	"The password length is 8-64 characters",
	"Password rotation is every 90 days, last on 2026-12-01",
	"Password hashing is argon2id",
	"password = process.env.DB_PASSWORD",
	"password: $DB_PASSWORD",
	"Never write a password into a memory.",
	"The password reset page is /reset2",
	"Call Ann on +84 90 123 45 67 or 0901234567.",
	"Phones: 0901234567, 0912345678",
	"+1 (415) 555-2671",
	"The release is on 2026-12-28 at 14:30; the next on 28/12/2027.",
	"Between 2026-12-28 and 2026-12-29",
	"Office: 12 Nguyen Hue, District 1, Ho Chi Minh City 700000",
	"Fixed in 8943548eba9ba064518f3a90251f3a0533417af2",
	"The token fix is commit 8943548eba9ba064518f3a90251f3a0533417af2",
	"The token is in the keychain",
	"The token limit is 128000",
	"Tests need Node 26 and port 5432.",
	"Pin node to 2600",
	"Pin the version: node 26.15.1",
	"PIN 13 of the board is the LED",
	"The OTP expires after 3000 ms",
	"The OTP service port is 8080",
	"The PIN was changed in 2026",
	"The error code is 4821",
	"Order 1735430400000 was paid",
	"Order 4111111111111112 was paid",
	"id 01a2a648-8f38-718b-bc08-ed3d2f03707d",
	"sk-learn-compatible-estimators work",
	"https://example.com/a?key=settings&page=2",
	"postgres://localhost:5432/shop",
	"postgres://shop:$DB_PASSWORD@db/shop",
	"git@github.com:acme/shop.git",
	"https://example.com:8080/a@b",
	"Tests pass on CI: node26",
	"Tests: pass: node26",
	"Password: ask Ann",
	"Mật khẩu: hỏi Lan",
	"The password was changed to a longer one",
	"The password check is in auth/password2.ts:12",
	"The access token expires on 2026-12-28",
	"The secret of a good test is a clear name.",
	"She likes short answers; her email is ann@example.com.",
];

for (const [kind, all] of Object.entries(SECRETS))
	it(`finds each ${kind}, and leaves it out`, () => {
		for (const [text, secret] of all) {
			assert.equal(secretIn(text), kind, text);
			const left = masked(text);
			assert.ok(!left.includes(secret), left);
			assert.match(left, /left out\]/);
			assert.equal(secretIn(left), undefined, `left out, it is none any more: ${left}`);
		}
	});

/** Kinds from daily work: the secret, and how people write it. */
const DAILY: Record<string, readonly string[]> = {
	"88889999": [
		"pass W",
		"wifi pass W",
		"the wifi pass is W",
		"mk W",
		"mk wifi W",
		"pw W",
		"admin pass W",
		"The pass is W.",
		"Pass (guest) W",
		"mk là W",
		"router pw W",
		"Lan: mk W nhé",
		"pass W for the guests",
		"last pass W",
	],
	"4821": ["mk wifi W", "the wifi pass is W", "pw W"],
	hunter22: ["wifi pass W", "the pass is W", "mk W", "mk wifi W"],
	[word]: [
		...[
			"Staging login: ann@acme.com / W",
			"credentials are ann:W",
			"Login ann:W",
			"Admin account: admin / W",
			"Login: admin/W",
		],
		...[
			"Login for staging: admin / W",
			"Account for the demo: demo / W",
			"User for the db: shop / W",
			"Đăng nhập staging: admin / W",
			"Tài khoản staging: admin / W",
			"Login for staging.acme.com: ann@acme.com / W",
			"Credentials of the new test shop in Hue: shop:W",
			"Login (staging, EU): admin / W",
			"Sign-in for the printer:\nadmin / W",
			"Login for staging: admin, W",
			"Tài khoản của máy chủ thử: admin | W",
			"Login with ann@acme.com and W",
			"Test user ann@acme.com:W",
			"Tài khoản admin / W",
			"đăng nhập bằng admin / W",
			"htpasswd ann:W",
		],
		...[
			"PGPASSWORD=W",
			"MYSQL_PWD=W",
			"mysql -u root -pW shop",
			"sshpass -p 'W' ssh a@b",
			"curl -u ann:W https://h.com",
		],
		...["curl --user 'ann:W' https://h.com", "redis-cli -a W", "docker login -u ann -p W", "password reset to W"],
	],
	admin123: ["Login: admin / W", "Login for staging: admin / W"],
	hunter2: ["Account for the demo: demo / W"],
	"12345678": ["wifi: HomeNet / W", "Wifi HomeNet pass W"],
	"123456": ["tk admin mk W", "tk/mk: admin/W", "tk: admin mk: W"],
	Tired: ["The password is W", "Password: W in the morning"],
	bluehorse: [
		"The wifi password is W",
		"Wifi password: W",
		"password is W, user ann",
		"mật khẩu wifi là W",
		"The password was changed to W.",
	],
	Sommer: ["The password is W!"],
	letmein: [
		"Password: W for staging",
		"the password is W",
		"https://h.com/?token=W",
		"https://h.com/?client_secret=W",
	],
	"correct-horse-battery-staple": ["password is W", "Password: W"],
	"correct horse battery staple": ["Password: W"],
	"hoa phượng 2024": ["mật khẩu: W"],
	supersecretjwtkey: ["JWT_SECRET=W", "export JWT_SECRET='W'"],
	keyboardcat: ["SESSION_SECRET=W", "SESSION_SECRET: W"],
	abcdefghijklmnopqrstuvwxyzabcd: ["API key: W", "API_KEY=W", "The access token is W"],
	"abcd-1234-efgh-5678": ["api key W", "API key: W", "client secret W"],
	[long]: [
		...[
			"gsk_W",
			"xai-W",
			"whsec_W",
			"re_W",
			"sbp_W",
			"ntn_W",
			"secret_W",
			"lin_api_W",
			"figd_W",
			"glsa_W",
			"dckr_pat_W",
			"ATATT3xFfGF0W",
		],
		...["tvly-W", "sq0atp-W", "pplx-W", "r8_W", "vercel_W", "EAAGW"],
	].map((key) => `Use ${key} for it`),
	["0a1b".repeat(8)]: ["Use shpat_W for it", "Use key-W for it"],
	[`AA${long.slice(0, 33)}`]: ["https://api.telegram.org/bot12345678:W/x"],
};

it("finds each kind of secret from daily work, and leaves it out", () => {
	const missed: string[] = [];
	for (const [secret, all] of Object.entries(DAILY))
		for (const form of all) {
			const text = form.replace(/W(?![a-zA-Z])/, () => secret);
			const left = masked(text);
			if (secretIn(text) === undefined || left.includes(secret) || secretIn(left) !== undefined)
				missed.push(`${text} -> ${left}`);
		}
	assert.deepEqual(missed, []);
});

/** What a password is for, in no list of the check: it must not hang on one. */
const FOR = [
	...[
		"email",
		"facebook",
		"zalo",
		"của Lan",
		"của shop",
		"két",
		"máy tính",
		"máy chủ",
		"tủ đồ tầng 2",
		"camera sân sau",
		"app ngân hàng của mẹ",
	],
	...[
		"laptop",
		"máy in",
		"for the tablet",
		"of the router",
		"for the greenhouse sensor",
		"of Ann's old scooter",
		"for shop.acme.com",
	],
];

it("finds a password after a short word for one and what it is for", () => {
	const missed: string[] = [];
	const tryAll = (forms: readonly string[], secrets: readonly string[]) => {
		for (const what of FOR)
			for (const form of forms)
				for (const secret of secrets) {
					const text = `${form.replace("FOR", () => what)}${secret}`;
					const left = masked(text);
					if (secretIn(text) === undefined || left.includes(secret) || secretIn(left) !== undefined)
						missed.push(text);
				}
	};
	tryAll(
		["mk FOR: ", "pass FOR: ", "pw FOR : ", "Lan's pass FOR: ", "Nhớ mk FOR:\n"],
		["24681012", "4821", word, "hunter22", "ann@77"],
	);
	for (const text of [`All tests pass on CI: ${word}`, "The guests pass for the tablet: 24681012"])
		if (secretIn(text) === undefined) missed.push(text);
	// With or without a space, with "=", and inside a sentence, a list or a table.
	const around = [
		"mk FOR:",
		"mk FOR=",
		"mk FOR =",
		"pass FOR:",
		"pw FOR=",
		"password FOR:",
		"mật khẩu FOR:",
		"mật khẩu FOR=",
	];
	tryAll(around, ["24681012", "4821", word, "hunter22"]);
	tryAll(
		around.flatMap((form) => [
			`Lan nhắn là ${form}`,
			`- zalo: ok, ${form}`,
			`1. ${form}`,
			`(${form}`,
			`Nhớ nhé; ${form} `,
		]),
		["24681012", word],
	);
	tryAll(["**mk** FOR: ", "**mk FOR:** ", "mk FOR: **", "mk FOR/web: "], ["24681012", word]);
	// After "pass", mostly the verb, "=" is mostly an option's: only a mixed value counts.
	tryAll(["pass FOR=", "Pass FOR = ", "I noted that pass FOR="], [word]);
	const two = `mk zalo:24681012, mk email=${word}`;
	if (/24681012|Tr0ub/.test(masked(two))) missed.push(two);
	tryAll(["mk FOR ", "mật khẩu FOR ", "Mật khẩu FOR "], ["24681012", word]);
	assert.deepEqual(missed, []);
});

it("finds a secret with the word right beside it, and leaves it out", () => {
	const missed: string[] = [];
	for (const [secret, all] of Object.entries(BESIDE))
		for (const form of all) {
			const text = form.replace(/\bW\b/, () => secret);
			if (secretIn(text) === undefined || masked(text).includes(secret)) missed.push(text);
			else assert.equal(secretIn(masked(text)), undefined, masked(text));
		}
	assert.deepEqual(missed, []);
});

/** Found by a judge: what an exception for ordinary texts let through. */
const NEAR_ORDINARY = [
	...[
		"postgres://admin:password@localhost.example.com/db",
		"mysql://root:root@127.0.0.1.nip.io/x",
		`ftp://anonymous:${word}@h.com`,
	],
	...[
		"postgres://admin:hunter2@localhost/db",
		"https://h.com/?token=hunter2",
		"https://h.com/?secret=banana1",
		"https://h.com/?key=sunshine7",
	],
	...[
		"https://h.com/?api_key=summer4",
		"https://h.com/?access_token=dragon9",
		"https://maps.google.com/?q=a&key=section2",
	],
	...[
		"sk-litellm-master-key-1234",
		"sk-abcd-1234-efgh-5678",
		"sk-live-horse-battery-42",
		"sk-lf-abcdef12-abcd-abcd-abcd-abcdefabcdef",
	],
	...[
		"k8s secret: horse-battery-staple-42",
		"Kubernetes secret: shop-prod-tls-2026",
		"Kubernetes token: abcd12-efgh34-ijkl56",
	],
	...[
		"The api key is abcd-1234-efgh-5678 in Vault",
		"The secret is horse-battery-staple-42 in Vault",
		"token: id_abcd1234_efgh5678",
	],
	...["api key name: qwfp-3921-zxcv-8812", "design token: figd-abcdefgh-12345-xyz"],
	...[
		`First pass: ${word}`,
		`last pass: ${word}`,
		`Next pass = ${word}`,
		`Second pass wifi: ${word}`,
		`test pass: ${word}`,
	],
	...["Pass: node26", "pw: java123", "mk: ruby99", "Pass wifi: chrome123", "pw = playwright1"],
	...[
		"door code 4821 users know it",
		"Mã cửa là 4821 dòng",
		"The safe code is 4821 lines",
		"PIN is 4821 words",
		"login code: 4821 files",
	],
	"security code review is 4821",
];

it("makes an exception only for a text that is harmless as a whole", () => {
	assert.deepEqual(
		NEAR_ORDINARY.filter((text) => secretIn(text) === undefined),
		[],
	);
});

it("takes the most common password for one", () => {
	for (const text of ["The password is changeme", "SECRET=changeme", "Password: changeme"])
		assert.ok(!masked(text).includes("changeme"), text);
});

it("refuses what may be either", () => {
	const passed = [
		...[
			"Pass: hunter2",
			"MK: Mekong2",
			"Pin: 2600",
			"PIN 5432 is used",
			"secret: shop-prod-tls-2026",
			"Order 6011000990139424",
		],
		...[
			"https://example.com/?key=abc12345",
			"postgres://postgres:postgres@db.example.com/shop",
			"Bearer tokens-are-used-in-v2-api",
		],
		...[`Secret name: ${long}`, `design token = ${long}`, "The login code is 1200", "First pass, password: node26"],
	].filter((text) => secretIn(text) === undefined);
	assert.deepEqual(passed, []);
});

it("finds a password before a word that only looks like what it counts", () => {
	const missed = [
		"mk két: 24681012 đồng ý nhé",
		"mk két: 24681012, đồng ý",
		"mk két 24681012 đồng ý",
		"mk két Kestrel77x đồng",
		"pass marketing: 4821",
	].filter((text) => secretIn(text) === undefined);
	assert.deepEqual(missed, []);
	for (const text of ["mk quý 3: 50000000 đồng", "mk quý 3 50000000 đồng", "Pass rates in e2e: 1200"])
		assert.equal(secretIn(text), undefined, text);
});

it("takes ordinary things for no secret, and leaves their text as it is", () => {
	const wrong = ORDINARY.filter((text) => secretIn(text) !== undefined).map((text) => [secretIn(text), text]);
	assert.deepEqual(wrong, []);
	for (const text of ORDINARY) assert.equal(masked(text), text);
});

/** What each form begins with, and what may go on for long after it. */
const OPENINGS = [
	...[
		"",
		"password",
		"password is",
		"password:",
		'password: "',
		"the password was changed to",
		"mật khẩu",
		"mã khôi phục",
	],
	...["pass", "mk", "pw =", "recovery phrase", "seed phrase is", "api key", "token =", "khoá api", "secret"],
	...[
		"PIN",
		"pin:",
		"OTP",
		"mã PIN",
		"door code",
		"code to the door",
		"verification code is",
		"CVV",
		"4821 is the",
		"4821 is",
	],
	...[
		"sk-",
		"sk_live_",
		"ghp_",
		"github_pat_",
		"glpat-",
		"xoxb-",
		"xapp-",
		"hooks.slack.com/services/",
		"AKIA",
		"AIza",
		"ya29.",
	],
	...[
		"GOCSPX-",
		"npm_",
		"hf_",
		"pypi-",
		"dop_v1_",
		"SG.",
		"eyJ",
		"eyJaaaaaaaaaa.eyJ",
		"12345678:AA",
		"private-",
		"Bearer ",
	],
	...[
		"discord.com/api/webhooks/",
		"-----BEGIN ",
		"-----BEGIN PRIVATE KEY-----",
		"AGE-SECRET-KEY-1",
		"4111 1111",
		"aaaa is the",
	],
	...[
		"password -",
		"password (a) wifi",
		"set the password to",
		"authorization: Basic",
		"key",
		"key for a",
		"code for the front door",
	],
	...["mã số két", "pass wifi", "https://aaaaaaaaaaaaaaaaaaaaa1", "4111.1111."],
	...[
		"login:",
		"login: a /",
		"login a:",
		"tk a mk",
		"wifi a pass",
		"tài khoản",
		"login with a@b.c and",
		"htpasswd a:",
		"a:a:",
	],
	...[
		"mysql",
		"mysql -p",
		"sshpass -p",
		"curl",
		"curl -u a:",
		"redis-cli -a",
		"docker login",
		"PGPASSWORD=",
		"A_SECRET=",
		"A_",
	],
	...[
		"gsk_",
		"xai-",
		"whsec_",
		"re_",
		"secret_",
		"lin_api_",
		"shpat_",
		"dckr_pat_",
		"ATATT",
		"tvly-",
		"sq0atp-",
		"EAAG",
		"key-",
	],
	...[
		"mã nhà",
		"mã cửa",
		"password is a",
		"password reset to",
		"api key a-",
		"https://a/?client_secret=",
		"bot12345678:AA",
	],
	...["https://", "https://a:", "https://a/?token=", "?key="],
];
OPENINGS.push(
	...["mk a", "mk a:", "pass for a", "tests pass on a:", "mật khẩu a", "mk a b c d", "mk a.a", "mk a: mk a:"],
);
OPENINGS.push(
	"wifi pass",
	"the pass is",
	"mk wifi",
	"pass (a) wifi is",
	"login for a:",
	"login for a: b /",
	"login a.a",
);
const FILLS = [
	" ",
	"\t",
	"\n",
	"\u00a0",
	"a",
	"Z",
	"1",
	"-",
	".",
	",",
	":",
	"=",
	'"',
	"_",
	"a ",
	"1 ",
	"a1",
	"a, ",
	"abc ",
	" \n",
	"- ",
];

it("leaves a secret out at its place, and the blanks around as they are", () => {
	const text = `One  two\n\n\nPassword is \t  ${word}  \n\n and   PIN:\n\n 4821  .`;
	assert.equal(
		masked(text),
		"One  two\n\n\nPassword is \t  [password left out]  \n\n and   PIN:\n\n [code left out]  .",
	);
});

it("reads a long text in no time, also one made to be slow", { timeout: 290_000 }, () => {
	const slow: string[] = [];
	// Its own time on the processor: on a busy machine the clock goes on without it.
	const spent = () => {
		const { user, system } = process.cpuUsage();
		return (user + system) / 1_000;
	};
	const read = (what: string, text: string) => {
		const start = spent();
		masked(text);
		const took = Math.round(spent() - start);
		if (took > 500) slow.push(`${JSON.stringify(what)}: ${took} ms`);
	};
	const long = (part: string) => part.repeat(Math.ceil(200_000 / part.length));
	for (const opening of OPENINGS) {
		if (opening !== "")
			for (const end of ["", " ", "\n"]) read(`${opening}${end}, again and again`, long(opening + end));
		for (const fill of FILLS) {
			// A smaller one first: a slow form would hold the test up for minutes.
			const start = spent();
			masked(opening + fill.repeat(20_000 / fill.length));
			if (spent() - start > 100) slow.push(`${JSON.stringify([opening, fill])}, 20,000 characters`);
			else read(`${opening}|${fill}`, `${opening}${long(fill)}`);
		}
	}
	for (const secret of [`password: ${word}  `, "PIN 4821\n\n", `${card.join(" ")},  `])
		read(`${secret}, again and again`, long(secret));
	assert.deepEqual(slow, []);
});
