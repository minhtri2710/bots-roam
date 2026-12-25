// What goes by a session or a project rather than by a bot: a session's role, the coordinator it took on, and the projects
// that got their bot. Server code of this plugin only: it checks no caller.
import {
	arr,
	eq,
	type FacetHost,
	invalid,
	json,
	method,
	obj,
	type PiRoamPrincipal,
	queries,
	query,
	SessionId,
	union,
	WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { BotId, By, CoordinatorId, SpecialRole } from "../contract.ts";
import { botsPlugin } from "../plugin.ts";

/** For a live read of every row there is. */
export const EVERY = 1_000_000;

export const BotsStore = botsPlugin.local("store", {
	version: 2,
	params: {},
	members: {
		roles: queries(SpecialRole, { ofBot: obj({ bot: BotId }) }),
		sessions: queries(obj({ session: SessionId, coordinator: CoordinatorId }), {
			ofCoordinator: obj({ coordinator: CoordinatorId }),
			/** The one it took on. */
			of: obj({ session: SessionId }),
		}),
		/**
		 * `role.rev` is the one read, 0 for none; answers the role with its new one. `away`: sessions whose role doesn't
		 * count now; one of the same name goes, for its name is taken.
		 */
		setRole: method(obj({ bot: BotId, role: SpecialRole, away: arr(SessionId) }), SpecialRole),
		/** Refused when the session has none of this bot, and to an agent one that a person set. */
		removeRole: method(obj({ bot: BotId, session: SessionId, by: By })),
		takeOn: method(obj({ coordinator: CoordinatorId, session: SessionId })),
		letGo: method(obj({ coordinator: CoordinatorId, session: SessionId })),
		/** Of these projects, those that never got a bot. */
		without: method(obj({ projects: arr(WorkspaceId) }), arr(WorkspaceId)),
		got: method(obj({ project: WorkspaceId })),
		/** Safe to repeat, as the hooks that call it are. */
		gone: method(
			obj({
				what: union([obj({ workspace: WorkspaceId }), obj({ bot: BotId }), obj({ coordinator: CoordinatorId })]),
			}),
		),
	},
});

const Roles = botsPlugin.table("roles", {
	version: 1,
	columns: { session: SessionId, bot: BotId, role: json(SpecialRole, { version: 1 }) },
	key: ["session"],
	indexes: { bot: ["bot"] },
});
const Taken = botsPlugin.table("taken", {
	version: 1,
	columns: { session: SessionId, coordinator: CoordinatorId },
	key: ["session"],
	indexes: { coordinator: ["coordinator"] },
});
const Projects = botsPlugin.table("projects", { version: 1, columns: { project: WorkspaceId }, key: ["project"] });

const rolesOf = ({ bot }: { bot: BotId }) => query(Roles).where((row) => eq(row.bot, bot));
const takenOf = ({ coordinator }: { coordinator: CoordinatorId }) =>
	query(Taken).where((row) => eq(row.coordinator, coordinator));

export function serveStore(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(BotsStore, (_params, self) => {
		const roles = self.table(Roles);
		const taken = self.table(Taken);
		const projects = self.table(Projects);
		return {
			roles: self.queries(roles, { map: ({ role }) => role, reads: ["role"] }, { ofBot: rolesOf }),
			sessions: self.queries(
				taken,
				{
					map: ({ session, coordinator }) => ({ session, coordinator }),
					reads: ["session", "coordinator"],
				},
				{
					ofCoordinator: takenOf,
					of: ({ session }: { session: SessionId }) => query(Taken).where((row) => eq(row.session, session)),
				},
			),
			setRole: ({ bot, role, away }, ctx) =>
				self.tx(async (tx) => {
					const { session } = role;
					const row = await tx.get(roles, { session });
					const own = row?.bot === bot ? row.role : undefined;
					const now = own?.rev ?? 0;
					if (now !== role.rev)
						throw invalid("args", "bots: the session's role changed since you read it: read it again");
					if (role.by.kind === "agent" && own !== undefined && own.by.kind !== "agent")
						throw invalid("args", "bots: a person set this session's role: a person changes it");
					const freed: SessionId[] = [];
					for await (const other of tx.rows(roles, rolesOf({ bot })))
						if (other.session !== session && other.role.name.toLowerCase() === role.name.toLowerCase()) {
							if (!away.includes(other.session))
								throw invalid("args", `bots: another session of this project is ${other.role.name} already`);
							freed.push(other.session);
						}
					for (const one of freed) tx.delete(roles, { session: one });
					const next = { ...role, rev: now + 1 };
					tx.put(roles, { session, bot, role: next });
					return next;
				}, ctx),
			removeRole: ({ bot, session, by }, ctx) =>
				self.tx(async (tx) => {
					const row = await tx.get(roles, { session });
					if (row?.bot !== bot) throw invalid("args", "bots: the session has no role in this project");
					if (by.kind === "agent" && row.role.by.kind !== "agent")
						throw invalid(
							"args",
							"bots: a person set this session's role, and only a person removes it: ask them",
						);
					tx.delete(roles, { session });
					return null;
				}, ctx),
			takeOn: ({ coordinator, session }, ctx) =>
				self.tx(async (tx) => {
					tx.put(taken, { session, coordinator });
					return null;
				}, ctx),
			letGo: ({ coordinator, session }, ctx) =>
				self.tx(async (tx) => {
					if ((await tx.get(taken, { session }))?.coordinator === coordinator) tx.delete(taken, { session });
					return null;
				}, ctx),
			without: ({ projects: asked }, ctx) =>
				self.tx(async (tx) => {
					const left: WorkspaceId[] = [];
					for (const project of asked) if ((await tx.get(projects, { project })) === undefined) left.push(project);
					return left;
				}, ctx),
			got: ({ project }, ctx) =>
				self.tx(async (tx) => {
					tx.put(projects, { project });
					return null;
				}, ctx),
			gone: ({ what }, ctx) =>
				self.tx(async (tx) => {
					const sessions: SessionId[] = [];
					if ("workspace" in what) {
						const session = what.workspace as unknown as SessionId;
						if ((await tx.get(roles, { session })) !== undefined) tx.delete(roles, { session });
						if ((await tx.get(taken, { session })) !== undefined) tx.delete(taken, { session });
						if ((await tx.get(projects, { project: what.workspace })) !== undefined)
							tx.delete(projects, { project: what.workspace });
					} else if ("bot" in what) {
						for await (const { session } of tx.rows(roles, rolesOf(what))) sessions.push(session);
						for (const session of sessions) tx.delete(roles, { session });
					} else {
						for await (const { session } of tx.rows(taken, takenOf(what))) sessions.push(session);
						for (const session of sessions) tx.delete(taken, { session });
					}
					return null;
				}, ctx),
		};
	});
}
