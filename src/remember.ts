// How an agent writes a memory's change: entries by the ref its prompt shows.
import { arr, type JsonObject, obj, opt, type Static, str } from "@earendil-works/pi-roam/v1";
import { ENTRY, EntryDraft, type MemoryEdit, Until } from "../contract.ts";
import { readRef } from "./prompt.ts";

const Ref = str({ min: 3, max: 60 });
export const Remember = obj({
	add: opt(arr(EntryDraft, { max: 50 })),
	update: opt(
		arr(
			obj({
				ref: Ref,
				section: opt(ENTRY.section),
				text: opt(ENTRY.text),
				confidence: opt(ENTRY.confidence),
				until: opt(Until),
			}),
			{ max: 200 },
		),
	),
	remove: opt(arr(Ref, { max: 200 })),
	note: opt(str({ max: 1_000 })),
});

/** Which change a call made, never its text: a settled script keeps this of its calls, for the line in the chat. */
export const changeOf = (_args: object, outcome: { readonly details: unknown } | undefined): JsonObject =>
	(outcome?.details ?? {}) as JsonObject;

export const editOf = ({ update, remove, ...rest }: Static<typeof Remember>): MemoryEdit => ({
	...rest,
	...(update && { update: update.map(({ ref, ...fields }) => ({ ...readRef(ref), ...fields })) }),
	...(remove && { remove: remove.map(readRef) }),
});
