// A bot's look: the shapes, colours and faces are adapted from bloub (MIT), see ../THIRD_PARTY_NOTICES.md, but for the shapes
// of `DRAWN`, which are this plugin's own.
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

export const PATHS: Record<Look["shape"], string> = {
	round: "M50 4A46 46 0 1 1 49.99 4Z",
	blob: "M50 4C69 2 89 13 94 32C99 51 91 76 74 89C58 101 32 96 17 82C2 68 3 43 12 25C20 9 34 6 50 4Z",
	squircle:
		"M50 5C70 5 82 6 90 14C98 22 99 34 99 50C99 66 98 78 90 86C82 94 70 95 50 95C30 95 18 94 10 86C2 78 1 66 1 50C1 34 2 22 10 14C18 6 30 5 50 5Z",
	capsule: "M26 30H74A20 20 0 0 1 74 70H26A20 20 0 0 1 26 30Z",
	triangle: "M50 10L90 86H10Z",
	hexagon: "M50 8L86 29V71L50 92L14 71V29Z",
	cloud: "M18 58C10 58 8 46 18 42C16 28 32 22 42 30C48 16 72 16 80 30C94 28 98 46 88 52C96 62 88 74 74 70C66 80 38 80 28 68C16 72 12 64 18 58Z",
	droplet: "M50 8C76 32 80 48 80 66A30 30 0 1 1 20 66C20 48 24 32 50 8Z",
	star: "M43 12Q50 -1 57 12L64 27Q67 33 74 34L90 36Q104 38 94 49L82 61Q78 65 79 72L82 87Q84 101 71 95L56 87Q50 84 44 87L29 95Q16 101 18 87L21 72Q22 65 18 61L6 49Q-4 38 10 36L26 34Q33 33 36 27Z",
	flower:
		"M35 18A16 16 0 0 1 65 18A16 16 0 0 1 86 39A16 16 0 0 1 86 65A16 16 0 0 1 65 86A16 16 0 0 1 35 86A16 16 0 0 1 14 65A16 16 0 0 1 14 39A16 16 0 0 1 35 18Z",
	heart: "M50 92C22 74 4 56 4 34C4 18 16 8 29 8C38 8 46 13 50 21C54 13 62 8 71 8C84 8 96 18 96 34C96 56 78 74 50 92Z",
	leaf: "M9 91C-4 36 32 2 91 9C104 64 68 98 9 91Z",
};

/** Keeps the eyes inside pointed and flat shapes. */
export const EYE_FIT: Partial<Record<Look["shape"], string>> = {
	capsule: "translate(50 50) scale(0.82 0.92) translate(-50 -50)",
	triangle: "translate(50 62) scale(0.66) translate(-50 -45)",
	hexagon: "translate(50 50) scale(0.84) translate(-50 -50)",
	cloud: "translate(50 56) scale(0.76) translate(-50 -45)",
	droplet: "translate(50 60) scale(0.7) translate(-50 -45)",
	star: "translate(50 54) scale(0.66) translate(-50 -45)",
	heart: "translate(50 40) scale(0.88) translate(-50 -45)",
};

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
