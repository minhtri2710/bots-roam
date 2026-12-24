// The sessions with a program running in one of their terminals: archiving such a session would kill it. The terminals
// plugin tells no other plugin's server, so this asks every machine for the terminals it keeps, under the name and the
// tag the terminals plugin gives them, which are not part of its public API. Where that stays unclear, it says so.
import {
	arr,
	type FacetHost,
	method,
	nul,
	obj,
	PI_WORKSPACE,
	type PiRoamPrincipal,
	reportError,
	SessionId,
	type ThingId,
	union,
	withAbortSignal,
} from "@earendil-works/pi-roam/v1";
import { Machine } from "@earendil-works/pi-roam/v1/environments";
import { type KeptTerminal, Things } from "@earendil-works/pi-roam/v1/server";
import { MachineConnections, reachMachine } from "@earendil-works/pi-roam/v1/server/environments";
import { botsPlugin } from "../plugin.ts";
import { rowsOf } from "./places.ts";

const REACH_MS = 20_000;

export const AllMachines = botsPlugin.selection("all-machines", {
	kinds: { implementing: Machine },
	depth: "everything",
	sort: [{ by: "name", dir: "asc" }],
});

export const SessionPrograms = botsPlugin.local("session-programs", {
	version: 1,
	params: {},
	/** Null: a machine can't be reached, or a program doesn't say whose it is. */
	members: { running: method(obj({}), union([arr(SessionId), nul()])) },
});

/** The sessions whose programs run in `kept`; null when one doesn't say whose it is. */
export function ownersOf(kept: readonly Pick<KeptTerminal, "tag" | "exitCode">[]): SessionId[] | null {
	const owners = kept
		.filter(({ exitCode }) => exitCode === null)
		.map(({ tag }) => (tag as { owner?: { session?: unknown } } | null)?.owner?.session);
	return owners.every((owner) => typeof owner === "string") ? (owners as SessionId[]) : null;
}

export function serveSessionPrograms(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(SessionPrograms, (_params, self) => {
		const things = self.get(Things, {});
		const machines = self.registry(MachineConnections);
		let told = "";
		return {
			running: async (_args, ctx) => {
				const limit = AbortSignal.any([
					AbortSignal.timeout(REACH_MS),
					...(ctx.abortSignal === undefined ? [] : [ctx.abortSignal]),
				]);
				const running: SessionId[] = [];
				try {
					const scope = `pi.terminals.kept:${await things.pi({}, ctx)}`;
					for (const { row, parent } of await rowsOf(AllMachines.name, PI_WORKSPACE, ctx)) {
						const machine = row as ThingId;
						const at = await reachMachine(things, machines.value, parent, machine, withAbortSignal(limit, ctx));
						if (at === undefined) throw new Error(`machine ${machine} can't be reached`);
						const owners = at.terminals === undefined ? [] : ownersOf(await at.terminals.list(scope));
						if (owners === null) throw new Error(`a terminal on machine ${machine} doesn't say whose it is`);
						running.push(...owners);
					}
					told = "";
					return running;
				} catch (error) {
					ctx.abortSignal?.throwIfAborted();
					// Once, not at every look while a machine is off.
					const { message } = error as Error;
					if (message !== told)
						reportError("bots: no session is archived while a machine's terminals can't be read", error, ctx);
					told = message;
					return null;
				}
			},
		};
	});
}
