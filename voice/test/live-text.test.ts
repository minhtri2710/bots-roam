// What of an answer is read aloud while it is being written, and what is taken for the reader's own voice.
import assert from "node:assert/strict";
import { it } from "node:test";
import { ready, whose } from "../live-text.ts";

const READ = "Dự án Shop đang chạy hai việc. Có một câu hỏi đang chờ bạn trả lời về giỏ hàng.";

it("reads a sentence once the next one has begun, and the last one when the answer is finished", () => {
	assert.deepEqual(ready("The build is gre", "en", false), []);
	assert.deepEqual(ready("The build is green.", "en", false), []);
	assert.deepEqual(ready("The build is **green**. Two jobs", "en", false), ["The build is green."]);
	assert.deepEqual(ready("The build is **green**. Two jobs run.", "en", true), [
		"The build is green.",
		"Two jobs run.",
	]);
	assert.deepEqual(ready("Chạy xong. Còn hai", "vi", false), ["Chạy xong."]);
});

it("never reads code, also while its end isn't written yet", () => {
	assert.deepEqual(ready("Look here. \n```\nrm -rf. Now. Then", "en", false), []);
	assert.deepEqual(ready("Look here.\n```\ncode. More.\n```\nDone.", "en", true), ["Look here.", "Done."]);
});

it("only adds to what was ready before, letter by letter", () => {
	const answer =
		"The build is **green**. See [the log](https://a.test/x.y). Two jobs run.\n\n- One waits. \n- One is done.";
	let before: string[] = [];
	for (let to = 1; to <= answer.length; to++) {
		const now = ready(answer.slice(0, to), "en", false);
		assert.deepEqual(now.slice(0, before.length), before, answer.slice(0, to));
		before = now;
	}
	assert.deepEqual(ready(answer, "en", true).slice(0, before.length), before);
});

it("knows its own voice, also as macOS mishears it, from the reader's", () => {
	assert.equal(whose("", READ), "echo");
	assert.equal(whose("Dự án shop đang chạy 2 việc có 1 câu hỏi đang chờ bạn trả lời", READ), "echo");
	assert.equal(whose("Dừng lại việc mới và sửa tổng tiền", READ), "mine");
	assert.equal(whose("Anything at all", ""), "mine");
});

it("is unsure of a mix and of a few words that were also read", () => {
	assert.equal(whose("đang chờ bạn trả lời dừng lại mở việc mới đi", READ), "unsure");
	assert.equal(whose("giỏ hàng", READ), "unsure");
	assert.equal(whose("việc", READ), "unsure");
	assert.equal(whose("dừng", READ), "mine");
});
