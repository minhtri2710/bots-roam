// What a coordinator's session may see across projects, read as the server: a person who may edit the coordinator let the
// session take it on. Private projects and sessions never show.
import {
	type Ctx,
	epochNow,
	type Host,
	idOf,
	invalid,
	type PiRoamPrincipal,
	SelectionList,
	type SelectionRow,
	type SessionId,
	sessionOf,
	ThingsList,
	until,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import {
	BotKind,
	BotProjects,
	BotSessions,
	CoordinatorKind,
	INSPECT_SESSIONS,
	type Inspected,
	type Overview,
} from "../contract.ts";
import { botsPlugin } from "../plugin.ts";
import { openTo } from "./place.ts";
import { inForce } from "./until.ts";

type Root = Ctx<PiRoamPrincipal>;
type Server = Pick<Host<PiRoamPrincipal>, "root">;
const PROJECTS_MAX = 200;

/** The first `max` rows of a Selection at `workspace`; `reader` keeps each session's paging apart. */
async function rowsOf(selection: string, workspace: WorkspaceId, reader: SessionId, max: number, ctx: Root) {
	const screen = `${botsPlugin.id("overview")}:${reader}`;
	const { list, more } = await ctx.get(SelectionList, { screen, selection, workspace });
	// A list has its rows only while followed.
	const followed = await list.watch(ctx);
	followed.start(async () => {});
	try {
		while (followed.value.moreAfter && followed.value.rows.length < max) await more(ctx);
		return followed.value.rows.slice(0, max) as readonly SelectionRow<WorkspaceId>[];
	} finally {
		await followed.stop();
	}
}

/** Those of `all` that nothing Private hides from `place`, wherever on the way up it is. */
async function open<T>(place: WorkspaceId, all: readonly T[], at: (one: T) => string, ctx: Root): Promise<T[]> {
	const seen = await Promise.all(all.map((one) => openTo(place, at(one), ctx)));
	return all.filter((_one, index) => seen[index]);
}

const projectsOf = async (place: WorkspaceId, reader: SessionId, ctx: Root) =>
	open(place, await rowsOf(BotProjects.name, place, reader, PROJECTS_MAX, ctx), ({ row }) => row, ctx);

async function botOf(project: WorkspaceId, ctx: Root) {
	const { list } = await ctx.get(ThingsList, { workspace: project, kind: BotKind.name, from: "" });
	const row = (await until(list, () => true, ctx)).rows.find((one) => one.from === null);
	const thing = row && idOf(BotKind, row);
	return thing && withTicks(await ctx.get(BotKind.contract, { workspace: project, thing }), "read");
}

export const overview = (host: Server, place: WorkspaceId, reader: SessionId, ctx: Root): Promise<Overview> =>
	host.root(async (root) => {
		const projects = await projectsOf(place, reader, root);
		const { list } = await root.get(ThingsList, { workspace: place, kind: CoordinatorKind.name, from: "" });
		return {
			projects: await Promise.all(
				projects.map(async ({ row: project, name }) => {
					const bot = await botOf(project, root);
					const roles = await open(place, bot?.roles.value ?? [], ({ session }) => session, root);
					return {
						project,
						name,
						bot: bot ? { name: bot.name.value, role: bot.profile.value.role, paused: bot.paused.value } : null,
						roles: roles.map((role) => ({ name: role.name, session: role.session })),
					};
				}),
			),
			coordinators: await Promise.all(
				(await until(list, () => true, root)).rows.map(async (row) => {
					const thing = idOf(CoordinatorKind, row)!;
					const one = withTicks(await root.get(CoordinatorKind.contract, { workspace: place, thing }), "read")!;
					const { profile, paused, sessions } = one;
					return {
						name: row.name,
						role: profile.value.role,
						paused: paused.value,
						sessions: await open(place, sessions.value, (session) => session, root),
					};
				}),
			),
		};
	}, ctx);

export const inspect = (
	host: Server,
	place: WorkspaceId,
	{ project, reader }: { project: WorkspaceId; reader: SessionId },
	ctx: Root,
): Promise<Inspected> =>
	host.root(async (root) => {
		const projects = await projectsOf(place, reader, root);
		const found = projects.find(({ row }) => row === project);
		if (found === undefined) throw invalid("args", "bots: there is no such project here: take one from list");
		const bot = await botOf(project, root);
		const last = await rowsOf(BotSessions.name, project, reader, INSPECT_SESSIONS, root);
		const rows = await open(place, last, ({ row }) => row, root);
		return {
			name: found.name,
			bot: bot
				? {
						name: bot.name.value,
						role: bot.profile.value.role,
						soul: bot.profile.value.soul,
						paused: bot.paused.value,
						memory: inForce(bot.memory.value, epochNow()),
					}
				: null,
			sessions: rows.map(({ row, name, attention, touchedAt }) => {
				const session = sessionOf(row);
				const role = bot?.roles.value.find((one) => one.session === session)?.name;
				return { session, name, ...(role === undefined ? {} : { role }), state: attention, lastActive: touchedAt };
			}),
		};
	}, ctx);
