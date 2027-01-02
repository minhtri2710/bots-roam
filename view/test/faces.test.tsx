// The faces as a browser draws them: every pair of eyes inside every shape, and each told from the others where it is small.
import assert from "node:assert/strict";
import { it } from "node:test";
import { componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { EXPRESSIONS, type Look, MOTIONS, SHAPES } from "../../contract.ts";
import { Avatar } from "../avatar.tsx";
import { COLORS } from "../look.ts";
import { MOODS } from "../state.ts";

const LOOK: Look = { color: "#000000", shape: "round", expression: "happy", motion: "still" };
/** What the later states of a bot are to be told by. */
const STATES = ["surprised", "sad", "sleepy", "focused", "happy"] as const;

/** How much of each pixel `markup` covers, drawn `size` pixels wide, with `room` units round the face's own box. */
async function covered(markup: string, size: number, room = 0): Promise<number[]> {
	const image = new Image();
	const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${-room} ${-room} ${100 + 2 * room} ${100 + 2 * room}" width="${size}" height="${size}">${markup}</svg>`;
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
	const room = 50;
	const size = 400;
	const edge = 5;
	const outside: string[] = [];
	for (const shape of SHAPES) {
		const body = await covered(face(shape, "happy").body, size, room);
		for (const expression of EXPRESSIONS) {
			const eyes = await covered(face(shape, expression).eyes, size, room);
			const left = eyes.filter((_, at) => at % size < size / 2);
			for (const eye of [sum(left), sum(eyes) - sum(left)])
				assert.ok(eye > 50, `${shape} ${expression} has two eyes`);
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

/** How differently two drawings cover their pixels, 0 to 1, each eye of the second moved to fit the first best. */
function apart(one: readonly number[], other: readonly number[], size: number): number {
	const reach = Math.max(1, Math.round(size / 20));
	const moves = Array.from({ length: 2 * reach + 1 }, (_, at) => at - reach);
	const eyes = [0, 1].map((side) => {
		const only = (face: readonly number[]) =>
			face.map((part, at) => (Math.floor((at % size) / (size / 2)) === side ? part : 0));
		const [a, b] = [only(one), only(other)];
		const fits = moves.flatMap((dx) =>
			moves.map((dy) => sum(a.map((part, at) => Math.abs(part - (b[at + dx + dy * size] ?? 0))))),
		);
		return Math.min(...fits) / (sum(a) + sum(b));
	});
	return Math.max(...eyes);
}

it("has expressions that can be told apart by their form at every size a page shows", async () => {
	const face = await drawn();
	const alike: string[] = [];
	// The triangle has the smallest eyes.
	for (const shape of ["round", "triangle"] as const)
		for (const size of [20, 28, 44, 64]) {
			const eyes = new Map<string, number[]>();
			for (const expression of EXPRESSIONS) eyes.set(expression, await covered(face(shape, expression).eyes, size));
			for (const [at, one] of EXPRESSIONS.entries())
				for (const other of EXPRESSIONS.slice(at + 1)) {
					const by = apart(eyes.get(one)!, eyes.get(other)!, size);
					const areStates = [one, other].every((each) => (STATES as readonly string[]).includes(each));
					if (by < (areStates ? 0.3 : 0.15))
						alike.push(`${one} and ${other} in ${shape} at ${size}: ${by.toFixed(2)}`);
				}
		}
	assert.deepEqual(alike, []);
});

it("blinks at 44 and 64 pixels alone, and a still face never moves, whatever it shows", async () => {
	const at = await componentPage();
	const sizes = [20, 28, 32, 36, 44, 64, 72];
	at.render(
		MOTIONS.flatMap((motion) =>
			MOODS.flatMap((mood) =>
				sizes.map((size) => (
					<div key={motion + mood + size} title={`${motion} ${mood} ${size}`}>
						<Avatar look={{ ...LOOK, expression: "curious", motion }} mood={mood} size={size} />
					</div>
				)),
			),
		),
	);
	await at.screen.findByTitle("still idle 72");
	const shown = {
		needs: "surprised",
		failed: "sad",
		paused: "sleepy",
		working: "focused",
		done: "happy",
		idle: "curious",
	};
	for (const motion of MOTIONS)
		for (const mood of MOODS)
			for (const size of sizes) {
				const title = `${motion} ${mood} ${size}`;
				const face = at.screen.getByTitle(title).querySelector<SVGElement>("svg")!;
				const moving = [face, ...face.querySelectorAll("*")].filter(
					(e) => getComputedStyle(e).animationName !== "none",
				);
				const eyes = moving.filter((e) => e.closest("mask") !== null);
				assert.equal(eyes.length, motion !== "still" && [44, 64].includes(size) ? 1 : 0, title);
				if (motion === "still") assert.equal(moving.length, 0, title);
				assert.equal(face.dataset.expression, shown[mood], title);
			}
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
