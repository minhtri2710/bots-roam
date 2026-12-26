// Long work done in slices, so that Pi's server goes on meanwhile.
import { setImmediate as turn } from "node:timers/promises";

const SLICE_MS = 8;
/** When the process last had its turn. One for all work here: many short pieces in a row hold it as one long one does. */
let since = 0;

/** Takes `steps` to their end; between two of them the process does its other work once a slice is over. */
export async function paced<T>(steps: Generator<undefined, T>, signal?: AbortSignal): Promise<T> {
	for (;;) {
		const { done, value } = steps.next();
		if (performance.now() - since >= SLICE_MS) {
			await turn();
			since = performance.now();
			signal?.throwIfAborted();
		}
		if (done) return value;
	}
}
