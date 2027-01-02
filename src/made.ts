/** When a UUID of version 7 was made. */
export const madeAt = (id: string): number | undefined =>
	/^[\da-f]{8}-[\da-f]{4}-7[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/i.test(id)
		? Number.parseInt(id.slice(0, 8) + id.slice(9, 13), 16)
		: undefined;
