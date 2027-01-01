// A bot's look. The colours from brown to pink are bloub's (MIT), and so is the idea of the first eight shapes, see
// ../THIRD_PARTY_NOTICES.md. Every outline is this plugin's own, most of them worked out below from circles and polygons.
import { EXPRESSIONS, FIRST_SHAPES, type Look, MOTIONS, SHAPES } from "../contract.ts";

export const COLORS = {
	violet: "#6d5efc",
	rose: "#e44f67",
	teal: "#168b75",
	copper: "#cb7428",
	blue: "#2f6dcc",
	brown: "#8b5e3c",
	red: "#e8483f",
	orange: "#f08a24",
	amber: "#f0b429",
	green: "#3ecf8e",
	turquoise: "#2fbfa0",
	sky: "#3b93f0",
	purple: "#8b5cf6",
	pink: "#e152b0",
} as const;

type Point = readonly [x: number, y: number];
const at = ([x, y]: Point): string => `${Math.round(x * 10) / 10} ${Math.round(y * 10) / 10}`;
const towards = ([x, y]: Point, [toX, toY]: Point, part: number): Point => [x + (toX - x) * part, y + (toY - y) * part];
/** What `point` gives for `count` angles all the way round. */
const around = (count: number, point: (angle: number) => Point): Point[] =>
	Array.from({ length: count }, (_, step) => point((step / count) * 2 * Math.PI));

/** Straight sides between `corners`, each corner cut `cut` before it and bridged by a curve. */
function rounded(corners: readonly Point[], cut: number): string {
	const sides = corners.map((corner, index) => {
		const near = (other: Point) =>
			towards(corner, other, cut / Math.hypot(other[0] - corner[0], other[1] - corner[1]));
		const [before, after] = [corners.at(index - 1)!, corners[(index + 1) % corners.length]!];
		return `${at(near(before))}Q${at(corner)} ${at(near(after))}`;
	});
	return `M${sides.join("L")}Z`;
}

/** A closed curve through `points` (Catmull-Rom). */
function smooth(points: readonly Point[]): string {
	const point = (index: number) => points.at(index % points.length)!;
	const curves = points.map((from, index) => {
		const [before, to, after] = [point(index - 1), point(index + 1), point(index + 2)];
		const leave: Point = [from[0] + (to[0] - before[0]) / 6, from[1] + (to[1] - before[1]) / 6];
		const arrive: Point = [to[0] - (after[0] - from[0]) / 6, to[1] - (after[1] - from[1]) / 6];
		return `C${at(leave)} ${at(arrive)} ${at(to)}`;
	});
	return `M${at(points[0]!)}${curves.join("")}Z`;
}

const disc = ([x, y]: Point, r: number): string =>
	`M${at([x - r, y])}a${r} ${r} 0 0 1 ${2 * r} 0a${r} ${r} 0 0 1 ${-2 * r} 0Z`;

/** A tip at `tip` on a circle below it, the sides touching the circle. */
function drop(tip: Point, [x, y]: Point, r: number): string {
	const angle = Math.acos(r / (y - tip[1]));
	const [side, up] = [r * Math.sin(angle), r * Math.cos(angle)];
	return `M${at(tip)}L${at([x + side, y - up])}A${r} ${r} 0 1 1 ${at([x - side, y - up])}Z`;
}

/** A root that keeps the sign: what makes a squircle of a circle. */
const root = (value: number): number => Math.sign(value) * Math.sqrt(Math.abs(value));

export const PATHS: Record<Look["shape"], string> = {
	round: disc([50, 50], 46),
	blob: smooth(
		around(12, (angle) => {
			const r = 43 + 2.5 * Math.cos(2 * angle + 0.9) + 2.5 * Math.sin(3 * angle);
			return [50 + r * Math.cos(angle), 50 + r * Math.sin(angle)];
		}),
	),
	squircle: smooth(around(24, (angle) => [50 + 45 * root(Math.cos(angle)), 50 + 45 * root(Math.sin(angle))])),
	capsule: "M30 22H70A28 28 0 0 1 70 78H30A28 28 0 0 1 30 22Z",
	triangle: rounded(
		[
			[50, 0],
			[98, 90],
			[2, 90],
		],
		18,
	),
	hexagon: rounded(
		around(6, (angle) => [50 + 48 * Math.sin(angle), 50 - 48 * Math.cos(angle)]),
		10,
	),
	// Puffs on a flat bottom.
	cloud: [disc([22, 62], 20), disc([40, 43], 24), disc([65, 46], 22), disc([80, 64], 18), "M22 50H80V82H22Z"].join(""),
	droplet: drop([50, 4], [50, 61], 34),
	star: "M43 12Q50 -1 57 12L64 27Q67 33 74 34L90 36Q104 38 94 49L82 61Q78 65 79 72L82 87Q84 101 71 95L56 87Q50 84 44 87L29 95Q16 101 18 87L21 72Q22 65 18 61L6 49Q-4 38 10 36L26 34Q33 33 36 27Z",
	flower:
		"M35 18A16 16 0 0 1 65 18A16 16 0 0 1 86 39A16 16 0 0 1 86 65A16 16 0 0 1 65 86A16 16 0 0 1 35 86A16 16 0 0 1 14 65A16 16 0 0 1 14 39A16 16 0 0 1 35 18Z",
	heart: "M50 92C22 74 4 56 4 34C4 18 16 8 29 8C38 8 46 13 50 21C54 13 62 8 71 8C84 8 96 18 96 34C96 56 78 74 50 92Z",
	leaf: "M9 91C-4 36 32 2 91 9C104 64 68 98 9 91Z",
};

/** Where the eyes' middle goes in a shape, and how large they are there, so that all of them stay inside. */
const EYES_AT: Partial<Record<Look["shape"], readonly [x: number, y: number, size: number]>> = {
	triangle: [50, 63, 0.66],
	hexagon: [50, 50, 0.9],
	cloud: [50, 54, 0.95],
	droplet: [50, 61, 0.85],
	star: [50, 52, 0.75],
	flower: [50, 52, 1],
	heart: [50, 41, 0.95],
	leaf: [53, 47, 0.95],
};
/** The middle that the eyes are drawn round. */
export const EYES_MIDDLE: Point = [50, 48];
export function eyesIn(shape: Look["shape"]): string {
	const [x, y, size] = EYES_AT[shape] ?? [50, 48, 1];
	return `translate(${x} ${y}) scale(${size}) translate(${-EYES_MIDDLE[0]} ${-EYES_MIDDLE[1]})`;
}

/** A look picked by `pick`, which answers a number from 0 up to its argument. */
function lookBy(pick: (below: number) => number, shapes: readonly Look["shape"][], motion?: Look["motion"]): Look {
	const one = <T>(of: readonly T[]): T => of[pick(of.length)]!;
	return {
		color: one(Object.values(COLORS)),
		shape: one(shapes),
		expression: one(EXPRESSIONS),
		motion: motion ?? one(MOTIONS),
	};
}

export const randomLook = (): Look => lookBy((below) => Math.floor(Math.random() * below), SHAPES);

/** The look of a bot nobody gave one: always the same for the same id, so bots can be told apart, in every version. */
export function lookFrom(id: string): Look {
	let hash = 2_166_136_261;
	for (const char of id) hash = Math.imul(hash ^ char.charCodeAt(0), 16_777_619) >>> 0;
	return lookBy(
		(below) => {
			const at = hash % below;
			hash = Math.imul(hash ^ (hash >>> 13), 16_777_619) >>> 0;
			return at;
		},
		FIRST_SHAPES,
		"calm",
	);
}
