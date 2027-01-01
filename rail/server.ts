// The faces of the rail's tree on the server, each reader's own.
import {
	type Caller,
	type Context,
	constant,
	type FacetHost,
	idOf,
	type ListOf,
	PI_WORKSPACE,
	type PiRoamPrincipal,
	SelectionList,
	type SelectionRow,
	ThingsList,
	until,
	type Watchable,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { callerOfPrincipal, ServerRuntime } from "@earendil-works/pi-roam/v1/server";
import { BotKind, RailBots, SettingsKind } from "../contract.ts";
import { botsPlugin } from "../plugin.ts";
import { peopleOnly } from "../src/people.ts";
import { attachHeld, givenAt, type Server } from "../src/roles.ts";
import { type Face, Faces } from "./faces.ts";

type Runtime = Watchable<{ readonly host: Server }>;

const attachFaces = (host: () => Server, caller: Caller) => {
	/** The next page of the list held now. */
	let more: (live: Context) => Promise<ListOf<SelectionRow>>;
	return attachHeld<null, Face[]>(host, constant(null), async (_none, held, server, live) => {
		let list = await held.read("bots", () => {
			const params = { screen: botsPlugin.id("faces"), selection: RailBots.name, workspace: PI_WORKSPACE };
			const ref = server.hold(SelectionList, params, live);
			more = async (ctx) => {
				const had = ref.list.value.rows.length;
				await ref.more(ctx);
				return until(ref.list, ({ rows, moreAfter }) => rows.length > had || !moreAfter, ctx);
			};
			return { ref, member: () => ref.list };
		});
		while (list?.moreAfter) list = await more!(live);
		const pausedAt = async (workspace: WorkspaceId) => {
			const things = await held.read(`settings:${workspace}`, () => {
				const ref = server.hold(ThingsList, { workspace, kind: SettingsKind.name, from: "" }, live);
				return { ref, member: () => ref.list };
			});
			const row = things?.rows.findLast(({ hidden }) => !hidden);
			const thing = row && idOf(SettingsKind, row);
			if (thing === undefined) return false;
			const settings = await held.read(`choices:${thing}`, () => {
				const ref = server.hold(SettingsKind.contract, { workspace, thing }, live);
				return { ref, member: () => withTicks(ref, "read")!.settings };
			});
			return settings?.paused === true;
		};
		const faces = (list?.rows ?? []).map(async ({ row, kind, name, parent }): Promise<Face[]> => {
			const bot = idOf(BotKind, { kind, thing: row as never })!;
			const project = parent as WorkspaceId;
			const given = await givenAt(held, server, project, caller, live);
			if (given === undefined || !Object.hasOwn(given, bot)) return [];
			const alone = !Object.hasOwn(given, project);
			const at = { workspace: project, thing: bot };
			const profile = await held.read(`profile:${bot}`, () => {
				const ref = server.hold(BotKind.contract, at, live);
				return { ref, member: () => withTicks(ref, "read")!.profile };
			});
			const paused = await held.read(`paused:${bot}`, () => {
				const ref = server.hold(BotKind.contract, at, live);
				return { ref, member: () => withTicks(ref, "read")!.paused };
			});
			if (profile === undefined || paused === undefined) return [];
			const { look, edited, role } = profile;
			// Of a project its reader can't open nothing is told, nor that all work there is stopped.
			const isPaused = paused || (!alone && (await pausedAt(project)));
			return [{ project, bot, name, look, edited, role, paused: isPaused, alone }];
		});
		return (await Promise.all(faces)).flat();
	});
};

export function serveRail(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(
		Faces,
		(_params, principal, _admitted, own) => {
			const runtime = own.registry(ServerRuntime) as unknown as Runtime;
			return { faces: own.follow(attachFaces(() => runtime.value.host, callerOfPrincipal(principal))) };
		},
		peopleOnly,
	);
}
