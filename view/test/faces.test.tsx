// The faces as a browser draws them: every pair of eyes inside every shape, and each told from the others where it is small.
import assert from "node:assert/strict";
import { it } from "node:test";
import { componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { EXPRESSIONS, type Look, MOTIONS, SHAPES } from "../../contract.ts";
import { Avatar } from "../avatar.tsx";
import { COLORS } from "../look.ts";

const LOOK: Look = { color: "#000000", shape: "round", expression: "happy", motion: "still" };
/** What the later states of a bot are to be told by. */
const STATES = ["surprised", "sad", "sleepy", "focused", "happy"] as const;

/** How much of each pixel `markup` covers, drawn `size` pixels wide. */
async function covered(markup: string, size: number): Promise<number[]> {
	const image = new Image();
	const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" width="${size}" height="${size}">${markup}</svg>`;
	image.src = `data:image/svg+xml,${encodeURIComponent(svg)}`;
	await image.decode();
	const canvas = document.createElement("canvas");
	canvas.width = size;
	canvas.height = size;
	const on = canvas.getContext("2d")!;
	on.drawImage(image, 0, 0);
	const { data } = on.getImageData(0, 0, size, size);
	return Array.from({ length: size * size }, (_, at) => data[at * 4 + 3]! / 255);
}

const sum = (numbers: readonly number[]) => numbers.reduce((all, one) => all + one, 0);

async function drawn() {
	const at = await componentPage();
	at.render(
		<div data-faces>
			{SHAPES.flatMap((shape) =>
				EXPRESSIONS.map((expression) => (
					<div key={shape + expression} title={`${shape} ${expression}`}>
						<Avatar look={{ ...LOOK, shape, expression }} />
					</div>
				)),
			)}
		</div>,
	);
	await at.screen.findByTitle("leaf unimpressed");
	return (shape: Look["shape"], expression: Look["expression"]) => {
		const mask = at.screen.getByTitle(`${shape} ${expression}`).querySelector("mask")!;
		const [body, eyes] = [mask.querySelector(":scope > path")!, mask.querySelector(":scope > g")!];
		return { body: body.outerHTML, eyes: eyes.outerHTML };
	};
}

it("has every expression whole inside every shape, with an edge round it", async () => {
	const face = await drawn();
	const size = 200;
	const edge = 5;
	const outside: string[] = [];
	for (const shape of SHAPES) {
		const body = await covered(face(shape, "happy").body, size);
		for (const expression of EXPRESSIONS) {
			const eyes = await covered(face(shape, expression).eyes, size);
			assert.ok(sum(eyes) > 100, `${shape} ${expression} has eyes`);
			const isOut = eyes.some(
				(part, at) =>
					part > 0.5 &&
					[-edge, 0, edge].some((dx) => [-edge, 0, edge].some((dy) => !(body[at + dx + dy * size]! > 0.99))),
			);
			if (isOut) outside.push(`${shape} ${expression}`);
		}
	}
	assert.deepEqual(outside, []);
});

it("has expressions that can be told apart at every size a page shows", async () => {
	const face = await drawn();
	const alike: string[] = [];
	for (const size of [20, 28, 44, 64]) {
		const eyes = new Map<string, number[]>();
		for (const expression of EXPRESSIONS) eyes.set(expression, await covered(face("round", expression).eyes, size));
		for (const [at, one] of EXPRESSIONS.entries())
			for (const other of EXPRESSIONS.slice(at + 1)) {
				const [a, b] = [eyes.get(one)!, eyes.get(other)!];
				/** 0 where both cover the same, 1 where they share nothing. */
				const apart = sum(a.map((part, pixel) => Math.abs(part - b[pixel]!))) / (sum(a) + sum(b));
				const isState = [one, other].every((each) => (STATES as readonly string[]).includes(each));
				if (apart < (isState ? 0.4 : 0.25)) alike.push(`${one} and ${other} at ${size}: ${apart.toFixed(2)}`);
			}
	}
	assert.deepEqual(alike, []);
});

it("still draws every look that may be stored", () => {
	// Stored with bots: a name taken away, or a colour changed, would change what people picked.
	assert.deepEqual(SHAPES, [
		...["round", "blob", "squircle", "capsule", "triangle", "hexagon", "cloud", "droplet"],
		...["star", "flower", "heart", "leaf"],
	]);
	assert.deepEqual(EXPRESSIONS, [
		...["curious", "happy", "focused", "sleepy", "neutral", "surprised", "excited", "laughing"],
		...["angry", "sad", "scared", "suspicious", "confused", "proud", "shy", "unimpressed"],
	]);
	assert.deepEqual(MOTIONS, ["calm", "playful", "still"]);
	assert.deepEqual(COLORS, {
		...{ violet: "#6d5efc", rose: "#e44f67", teal: "#168b75", copper: "#cb7428", blue: "#2f6dcc" },
		...{ brown: "#8b5e3c", red: "#e8483f", orange: "#f08a24", amber: "#f0b429", green: "#3ecf8e" },
		...{ turquoise: "#2fbfa0", sky: "#3b93f0", purple: "#8b5cf6", pink: "#e152b0" },
	});
});
