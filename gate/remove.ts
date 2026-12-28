// Taking a project out of Pi for a coordinator: it is archived, and its folder is never touched. A person allows the call and sees
// what it says; the server does it only while that is still true.
import {
	type Ctx,
	callerKeyOf,
	invalid,
	type PersonId,
	PI_WORKSPACE,
	type PiRoamPrincipal,
	type Self,
	type SessionId,
	Workspace,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { ServerRuntime, Things } from "@earendil-works/pi-roam/v1/server";
import type { SessionSummary } from "@earendil-works/pi-roam/v1/sessions";
import { BotProjects, type CoordinatorId } from "../contract.ts";
import { AllSessions, rowsOf } from "../dream/places.ts";
import { SessionPrograms } from "../dream/programs.ts";
import { holds, isSeen } from "../jobs/follow.ts";
import { standingNow } from "../src/place.ts";
import { quoted } from "../src/words.ts";

type Call = Ctx<PiRoamPrincipal>;
const refused = (text: string) => invalid("args", `bots: ${text}`);

/** An agent gives text back as it read it, which is quoted. */
const isSame = (said: string, now: string) => quoted(said) === quoted(now);

/** A coordinator's; `reader` answers the calling session, or refuses one that didn't take it on. */
export function removeMembers(
	self: Self<PiRoamPrincipal>,
	{ thing, reader }: { thing: CoordinatorId; reader: () => SessionId },
) {
	const runtime = self.registry(ServerRuntime);

	const look = async (project: WorkspaceId, root: Call) => {
		const asker = reader();
		const canSee = (row: string) => isSeen({ coordinator: thing, project: row as WorkspaceId, session: null }, root);
		const found = (await rowsOf(BotProjects.name, PI_WORKSPACE, root)).find(({ row }) => row === project);
		if (found === undefined || !(await holds({ coordinator: thing, asker }, root)) || !(await canSee(project)))
			throw refused("there is no such project here: take one from list");
		if ((await standingNow(project, asker as unknown as WorkspaceId, root)).below)
			throw refused("this session is in that project: it can't take away its own place");
		const inside: string[] = [];
		for (const { row, name } of await rowsOf(BotProjects.name, project, root)) {
			// Says nothing of a place the coordinator can't see.
			if (!(await canSee(row))) throw refused("it can't be done from here: a person does it in Pi");
			inside.push(name);
		}
		return { name: found.name, parent: found.parent, inside };
	};
	/** Whether something runs in the project or what is in it; also when that can't be told. */
	const isAtWork = async (project: WorkspaceId, root: Call): Promise<boolean> => {
		const running = await (await root.get(SessionPrograms, {})).running({}, root);
		if (running === null) return true;
		return (await rowsOf(AllSessions.name, project, root)).some(({ row, attention, summary }) => {
			const its = summary as SessionSummary | null;
			const works = attention === "working" || its?.run === "busy" || (its?.busy ?? 0) > 0;
			return works || running.includes(row as unknown as SessionId);
		});
	};

	return {
		checkRemoval: ({ project }: { project: WorkspaceId }, ctx: Call) =>
			runtime.value.host.root(async (root) => {
				const { name, inside } = await look(project, root);
				return { name, inside, atWork: await isAtWork(project, root) };
			}, ctx),
		removeProject: (
			{ project, persons, ...said }: { project: WorkspaceId; name: string; inside: string[]; persons: PersonId[] },
			ctx: Call,
		) =>
			runtime.value.host.root(async (root) => {
				const now = await look(project, root);
				const things = await root.get(Things, {});
				const may = await Promise.all(
					persons.map(async (person) => {
						const of = { workspace: now.parent, thing: now.parent as never };
						const callerKey = callerKeyOf({ kind: "person", person });
						return (await things.answerOf({ ...of, callerKey }, root))?.ticks.includes("move") === true;
					}),
				);
				if (may.length === 0 || may.includes(false))
					throw refused(
						"only a person who may archive the project has it taken away: who started the run, and who allowed the call",
					);
				if (!isSame(said.name, now.name)) throw refused(`the project is called ${now.name}: check it again`);
				if (said.inside.length !== now.inside.length || !now.inside.every((one, i) => isSame(said.inside[i]!, one)))
					throw refused("the projects in it aren't as the person was told: check it again");
				if (await isAtWork(project, root))
					throw refused("a session or a terminal is at work in the project: have it stopped first");
				const parent = withTicks(await root.get(Workspace, { workspace: now.parent }), "move");
				if (parent === undefined) throw refused("the project's place is gone");
				await parent.archiveWorkspace({ workspace: project, archived: true }, root);
				return { archived: true };
			}, ctx),
	};
}
