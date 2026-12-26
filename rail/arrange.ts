// Moves in a person's arrangement of their bots: each takes the arrangement and answers the next one.
import type { ArrangedBot, Arrangement } from "./contract.ts";

/** The groups that aren't sections; no section has such an id (`uuidv7`). */
export const PINNED = "pinned";
export const REST = "rest";

export const thingOf = (one: ArrangedBot): string => ("bot" in one ? one.bot : one.coordinator);

/** Beside which bot of the group one goes. */
export type Spot = { readonly by: string; readonly side: "before" | "after" };

const without = (bots: readonly ArrangedBot[], thing: string) => bots.filter((one) => thingOf(one) !== thing);

function insert(bots: readonly ArrangedBot[], one: ArrangedBot, spot: Spot | undefined): ArrangedBot[] {
	const others = without(bots, thingOf(one));
	const by = others.findIndex((other) => thingOf(other) === spot?.by);
	return by < 0 ? [...others, one] : others.toSpliced(spot!.side === "after" ? by + 1 : by, 0, one);
}

/** Where a bot is: `PINNED`, a section's id, or `REST`. */
export function groupOf({ pinned, sections }: Arrangement, thing: string): string {
	const has = (bots: readonly ArrangedBot[]) => bots.some((one) => thingOf(one) === thing);
	return has(pinned) ? PINNED : (sections.find(({ bots }) => has(bots))?.id ?? REST);
}

/**
 * Puts a bot into a group, at its end without a `spot`. In `REST` that is back among the others, by name; with a spot
 * `shown` is the order its list has now, which is kept as far as somebody moved one there by hand.
 */
export function put(
	now: Arrangement,
	one: ArrangedBot,
	group: string,
	spot?: Spot,
	shown: readonly ArrangedBot[] = [],
): Arrangement {
	const thing = thingOf(one);
	const next = {
		pinned: without(now.pinned, thing),
		sections: now.sections.map((section) => ({ ...section, bots: without(section.bots, thing) })),
		rest: without(now.rest, thing),
	};
	if (group === PINNED) return { ...next, pinned: insert(next.pinned, one, spot) };
	if (group !== REST)
		return {
			...next,
			sections: next.sections.map((section) =>
				section.id === group ? { ...section, bots: insert(section.bots, one, spot) } : section,
			),
		};
	if (!shown.some((other) => thingOf(other) === spot?.by)) return next;
	const order = insert(shown, one, spot);
	const moved = new Set([thing, ...now.rest.map(thingOf)]);
	const kept = order.slice(0, order.findLastIndex((other) => moved.has(thingOf(other))) + 1);
	const listed = new Set(order.map(thingOf));
	return { ...next, rest: [...kept, ...next.rest.filter((other) => !listed.has(thingOf(other)))] };
}

/** `rows` in the order of `REST`: those moved by hand first, the others as they are. */
export function inOrder<T>(rows: readonly T[], { rest }: Arrangement, idOf: (row: T) => string): T[] {
	const at = new Map(rest.map((one, index) => [thingOf(one), index]));
	const place = (row: T) => at.get(idOf(row)) ?? rest.length;
	return rows.toSorted((a, b) => place(a) - place(b));
}

export const addSection = (now: Arrangement, id: string, name: string): Arrangement => ({
	...now,
	sections: [...now.sections, { id, name, folded: false, bots: [] }],
});

export const editSection = (
	now: Arrangement,
	id: string,
	fields: { readonly name?: string; readonly folded?: boolean },
): Arrangement => ({
	...now,
	sections: now.sections.map((section) => (section.id === id ? { ...section, ...fields } : section)),
});

/** Its bots go back among the others. */
export const removeSection = (now: Arrangement, id: string): Arrangement => ({
	...now,
	sections: now.sections.filter((section) => section.id !== id),
});
