// A page's clock that a test moves on, so that hours pass without waiting for them.

/** What waits this long waits for the clock; anything shorter is the page's or the test's own business. */
const LONG_MS = 60_000;

/** Before the page draws anything. The answer moves the clock on, and rings what was due by then. */
export function clockOfPage(): (ms: number) => void {
	const { now } = Date;
	const { setTimeout: set, clearTimeout: clear } = window;
	const long = new Map<unknown, { at: number; ring: () => void }>();
	let moved = 0;
	Date.now = () => now() + moved;
	window.setTimeout = ((ring: () => void, ms = 0, ...more: []) => {
		const id = set(ring, ms, ...more);
		if (ms >= LONG_MS) long.set(id, { at: Date.now() + ms, ring });
		return id;
	}) as typeof window.setTimeout;
	window.clearTimeout = ((id?: number) => {
		long.delete(id);
		clear(id);
	}) as typeof window.clearTimeout;
	return (ms) => {
		moved += ms;
		for (const [id, { at, ring }] of [...long])
			if (at <= Date.now()) {
				window.clearTimeout(id as number);
				ring();
			}
	};
}
