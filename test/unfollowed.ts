// A page whose reader may read bots and coordinators and not follow them: no role gives a person that today, but the kinds
// keep the two apart, and so do their pages. Taken away here where the server's grant reaches the page.
import type { ComponentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { BotKind, CoordinatorKind } from "../contract.ts";

const FOLLOWED: readonly PropertyKey[] = ["jobs", "proposal", "looks", "waits"];

/** Before the page draws anything. */
export function unfollowed({ host }: Pick<ComponentPage, "host">): void {
	const hold = host.hold.bind(host) as (...args: unknown[]) => object;
	/** One per grant, as the page takes another one for a change. */
	const kept = new WeakMap<ReadonlySet<string>, ReadonlySet<string>>();
	const without = (reference: object) =>
		new Proxy(reference, {
			get: (target, name) => {
				if (FOLLOWED.includes(name)) return undefined;
				const value = Reflect.get(target, name, target);
				if (name !== "granted" || value === undefined) return value;
				if (!kept.has(value)) kept.set(value, new Set([...value].filter((tick) => tick !== "follow")));
				return kept.get(value);
			},
		});
	Object.assign(host, {
		hold: (Type: { name: string }, ...more: unknown[]) => {
			const reference = hold(Type, ...more);
			return [BotKind.name, CoordinatorKind.name].includes(Type.name as never) ? without(reference) : reference;
		},
	});
}
