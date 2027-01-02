// Updates of plugins that a person allowed with their answer to ask_person, on the server. A yes is for content: the
// commit that the answer is about is fetched when the question is asked, and before an update what the source has by then is
// fetched and compared file by file, since a merge makes a commit nobody knew before. What is installed is the very copy that
// was compared, so nothing that moves in between comes in. In any doubt nothing is allowed here, and the gate asks a person.
import {
	allow,
	awaitWithContext,
	BACKGROUND_CONTEXT,
	type Ctx,
	constant,
	deny,
	epochNow,
	type FacetHost,
	forbidden,
	type Host,
	invalid,
	type PersonId,
	type PiRoamPrincipal,
	type PluginSourceKey,
	Request,
	reportError,
	type SessionId,
	sleep,
	ThingPlace,
	withAbortSignal,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import {
	callerKey,
	type ListedSource,
	OwnerAccess,
	RequestOutcomeOf,
	ServerRuntime,
	type Staged,
	type Submitted,
} from "@earendil-works/pi-roam/v1/server";
import { agentsHoldWork } from "@earendil-works/pi-roam/v1/server/control";
import { heldBot } from "../dream/places.ts";
import { mayWrite } from "../gate/server.ts";
import { holds, pausedAt } from "../jobs/follow.ts";
import { askPerson } from "../looks/matters.ts";
import { ring } from "../looks/server.ts";
import { BotsStore } from "../src/store.ts";
import { plain } from "../src/stored.ts";
import { written } from "../src/words.ts";
import { LEAVE_MS, PluginUpdates, type Ran, type Update, UpdateRequest, type Updates } from "./contract.ts";
import { printOf, repositoryOf } from "./print.ts";
import { type Leave, serveUpdateStore, UpdateStore } from "./store.ts";

type Call = Ctx<PiRoamPrincipal>;
type Sources = ServerRuntime["plugins"]["sources"];
const refused = (text: string) => invalid("args", `bots: ${text}`);

/** How long the gate waits for a source before a person is asked instead. */
const LOOK_MS = 90_000;
const NOTES_MS = 60_000;
const limited = (ctx: Call, ms: number) => withAbortSignal(AbortSignal.timeout(ms), ctx);

/** How long a server that just started may take to have its list of sources. */
const LISTS_MS = 30_000;
/** What the list says of `source` now; undefined where it isn't in it, or the list doesn't come. */
async function listedNow(sources: Sources, source: string, ctx: Call): Promise<ListedSource | undefined> {
	for (const until = Date.now() + LISTS_MS; ; await sleep(100, ctx)) {
		const watch = await sources.listed({ advance: () => {}, end: () => {} }, ctx);
		watch?.detach();
		if (watch?.value.kind === "ready") return watch.value.sources.find((one) => one.source === source);
		if (Date.now() > until) return undefined;
	}
}

type Following = ListedSource & { running: { kind: "git"; commit: string } };
/** Whether it runs a commit of a git repository and could follow it on, with nothing else under way. */
const isFollowing = (one: ListedSource | undefined): one is Following =>
	one?.running?.kind === "git" &&
	one.admitted &&
	!one.pinned &&
	one.case === "current" &&
	one.pending === null &&
	one.state.kind === "ready";

const namesOf = ({ plugins }: Staged): string[] => plugins.map(({ manifest }) => manifest.name);

/** What the coordinator named, as the server finds it: what the request shows, and what is compared later. */
async function updatesOf(
	{
		yes,
		plugins,
		choices,
	}: { yes: string; plugins: { source: string; commit: string }[]; choices: readonly string[] },
	sources: Sources,
	ctx: Call,
): Promise<Updates> {
	// Two a person can't tell apart would leave open what they said yes to: punctuation outside numbers, spaces and capitals tell nothing apart.
	const shown = new Set(
		choices.map((choice) =>
			choice
				.normalize("NFKC")
				.toLowerCase()
				.replace(/(?<!\p{N})[\p{P}\s]+|[\p{P}\s]+(?!\p{N})/gu, ""),
		),
	);
	const scripts = [/\p{Script=Latin}/u, /\p{Script=Cyrillic}/u, /\p{Script=Greek}/u];
	if (!choices.includes(yes)) throw refused("yes has to be one of the choices, word for word");
	// One with a quote or a line of its own could say something else in the sentence that names it.
	if (
		shown.size < choices.length ||
		shown.has("") ||
		choices.some((choice) => written(choice) !== choice || /["“”„«»‘‹›\n\t]/.test(choice)) ||
		choices.some((choice) =>
			choice.split(/\s+/).some((word) => scripts.filter((script) => script.test(word)).length > 1),
		)
	)
		throw refused(
			"with updates the choices have to differ plainly, each on one line, each word in one script, without quotes or signs that don't show",
		);
	if (new Set(plugins.map(({ source }) => source)).size < plugins.length)
		throw refused("name each source once in updates");
	const updates: Update[] = [];
	for (const { source, commit } of plugins) {
		const one = await listedNow(sources, source, ctx);
		if (!isFollowing(one))
			throw refused(
				`${source} can't be allowed in advance: take a source from the plugins' sources tool that follows a git branch and is ready. Ask without updates instead`,
			);
		if (one.running.commit === commit) throw refused(`${source} runs ${commit} already`);
		const now = await sources.stage(one.request, one.running, ctx);
		if (now.kind !== "staged")
			throw refused(`what ${source} runs can't be fetched to compare: ${now.why}. Ask without updates instead`);
		await sources.discard(now, ctx);
		const had = namesOf(now);
		const staged = await sources.stage(one.request, { ...one.running, commit }, ctx);
		if (staged.kind !== "staged")
			throw refused(`${commit} of ${source} can't be fetched, or can't be installed: ${staged.why}. Push it first`);
		try {
			const print = await printOf(repositoryOf(staged), ctx);
			const names = namesOf(staged);
			updates.push({
				...{ source: one.source, label: one.label, plugins: names },
				adds: names.filter((name) => !had.includes(name)),
				drops: had.filter((name) => !names.includes(name)),
				...{ from: one.running.commit, to: commit, print },
			});
		} finally {
			await sources.discard(staged, ctx);
		}
	}
	return { yes, updates };
}

/** What `source` has now, fetched, where that is what `update` says file by file; null where it isn't, or can't be told. */
async function fetched(update: Update, sources: Sources, ctx: Call): Promise<Staged | null> {
	const one = await listedNow(sources, update.source, ctx);
	if (!isFollowing(one) || one.running.commit !== update.from) return null;
	const staged = await sources.stage(one.request, undefined, ctx);
	if (staged.kind !== "staged") return null;
	try {
		// Pi refuses to install a copy fetched for another state of its list than the one it has by then.
		const isSame =
			staged.source === update.source &&
			staged.against.revision === one.revision &&
			(staged.against.generation ?? null) === one.generation &&
			(await printOf(repositoryOf(staged), ctx)) === update.print;
		if (isSame) return staged;
	} catch (error) {
		await sources.discard(staged, ctx);
		throw error;
	}
	await sources.discard(staged, ctx);
	return null;
}

/**
 * The update of `source` that the last answer about it allows `session` now, by Pi's own record of what a person saw and
 * answered. A newer question about the same source takes the place of an older yes.
 */
async function allowed(
	{ session, source }: Pick<Leave, "session" | "source">,
	host: Host<PiRoamPrincipal>,
	root: Call,
): Promise<{ leave: Leave; update: Update } | null> {
	const store = await root.get(UpdateStore, {});
	const leave = (await store.leaves.of.page({ session, source }, 1, root)).items[0];
	if (leave === undefined) return null;
	const { request, coordinator } = leave;
	const outcome = (await root.get(RequestOutcomeOf, { request })).outcome.value;
	if (outcome.kind !== "resolved" || outcome.answers.length !== 1) return null;
	const age = epochNow() - outcome.at;
	if (age < 0 || age > LEAVE_MS) return null;
	const { person, answer } = outcome.answers[0]!;
	// As the one who answered: only people read what a request says.
	const seen = await host.root(
		async (own) => withTicks(await own.get(Request, { request }), "view")?.read({}, own),
		root,
		{ principal: { kind: "person", person, name: "" } },
	);
	if (seen?.type !== UpdateRequest.name || (seen.workspace as string) !== session) return null;
	const { yes, updates } = seen.input as Updates;
	const { choice, text } = answer as { choice?: string; text?: string };
	// What they wrote beside it may take part of it back, and nobody here can tell.
	if (choice !== yes || text !== undefined) return null;
	const update = updates.find((one) => one.source === source);
	if (update === undefined) return null;
	const may =
		(await mayUpdate(person, root)) &&
		(await mayWrite(session, person, root)) &&
		(await holds({ coordinator, asker: session }, root)) &&
		!(await pausedAt(coordinator, true, root)) &&
		(await agentsHoldWork(session, root));
	return may ? { leave, update } : null;
}

/** Whether Pi lets `person` update plugins: its Plugins page is for its owners alone. */
const mayUpdate = async (person: PersonId, root: Call): Promise<boolean> =>
	(await root.get(OwnerAccess, { callerKey: callerKey({ kind: "person", person, name: "" }) })).owner.value;

const ranOf = ({ changes, rollout, restartNeeded }: Submitted): Ran =>
	plain({
		kind: "changed",
		sources: changes.map(({ source, label, outcome }) => ({ source, label, outcome })),
		rollout,
		restartNeeded,
	});
const MOVED = "what a person allowed no longer holds, or the plugin's source changed a moment ago";

/** Installs what `allowed` allows, and no other content. The leave is used by now, whatever comes of it. */
async function update(
	which: Pick<Leave, "session" | "source" | "request">,
	runtime: ServerRuntime,
	root: Call,
): Promise<Ran> {
	const { sources } = runtime.plugins;
	const now = await allowed(which, runtime.host as Host<PiRoamPrincipal>, root);
	// Another question was answered since: its yes is another one's to use.
	const staged = now?.leave.request === which.request ? await fetched(now.update, sources, root) : null;
	if (now === null || staged === null) return { kind: "failed", why: MOVED };
	return ranOf(await sources.submit([{ kind: "update", staged }], root));
}

export function serveUpdates(host: FacetHost<PiRoamPrincipal>): void {
	serveUpdateStore(host);
	host.serve(
		PluginUpdates,
		(_params, principal, _admitted, self) => {
			const runtime = self.registry(ServerRuntime);
			const mine = (): SessionId => {
				if (principal.kind !== "worker") throw forbidden("bots: a session's worker asks this");
				return principal.session;
			};
			const inServer = <A>(act: (root: Call) => Promise<A>, ctx: Call) => runtime.value.host.root(act, ctx);
			return {
				ask: ({ updates: { yes, plugins }, ...ask }, ctx) =>
					inServer(async (root) => {
						const asker = mine();
						const { sessions } = await root.get(BotsStore, {});
						const coordinator = (await sessions.of.page({ session: asker }, 1, root)).items[0]?.coordinator;
						if (coordinator === undefined || !(await holds({ coordinator, asker }, root)))
							throw refused("this session no longer has the coordinator");
						const named = { yes, plugins, choices: ask.choices ?? [] };
						const updates = await updatesOf(named, runtime.value.plugins.sources, root);
						const workspace = (await root.get(ThingPlace, { thing: coordinator as never })).workspace.value;
						const me = { thing: coordinator as never, coordinator: true, workspace, name: "" };
						const name = (await heldBot(me, root)).name.value;
						const said = await askPerson({ coordinator, name, asker }, { ...ask, updates }, root);
						ring();
						return said;
					}, ctx),
				allows: ({ source: named, call }, ctx) =>
					inServer(async (root) => {
						const source = named as PluginSourceKey;
						const { host: server, plugins } = runtime.value;
						const now = await allowed({ session: mine(), source }, server as Host<PiRoamPrincipal>, root);
						const isTaken =
							now?.leave.state === "used" || (now?.leave.state === "kept" && now.leave.call !== call);
						if (now === null || isTaken) return null;
						const { request } = now.leave;
						const staged = await fetched(now.update, plugins.sources, limited(root, LOOK_MS) as Call);
						if (staged === null) return null;
						await plugins.sources.discard(staged, root);
						const store = await root.get(UpdateStore, {});
						return (await store.keep({ request, source, call }, root)) ? request : null;
					}, ctx),
				run: async ({ request, source, call }, ctx) => {
					const session = mine();
					const now = runtime.value;
					const isMine = await inServer(
						async (root) => (await root.get(UpdateStore, {})).use({ request, source, call, session }, root),
						ctx,
					);
					if (!isMine) throw refused("this yes was used already, or is another call's");
					// Not bound to this object: where the update is of this plugin, it is replaced while it waits here.
					const going = now.host
						.root((root) => update({ session, source, request }, now, root as Call), BACKGROUND_CONTEXT)
						.catch((error: unknown): Ran => {
							reportError(`bots: updating ${source}`, error, BACKGROUND_CONTEXT);
							return { kind: "failed", why: (error as Error).message };
						})
						.then(async (ended) => {
							// An update back to a version without this store leaves nobody to tell.
							await now.host.root(
								async (root) => (await root.get(UpdateStore, {})).end({ request, source, ended }, root),
								withAbortSignal(AbortSignal.timeout(NOTES_MS), BACKGROUND_CONTEXT),
							);
							return ended;
						});
					going.catch((error: unknown) => reportError("bots: noting an update", error, BACKGROUND_CONTEXT));
					return awaitWithContext(going, ctx);
				},
				ended: ({ request, source, call }, ctx) =>
					inServer(async (root) => {
						const store = await root.get(UpdateStore, {});
						const row = (await store.leaves.one.page({ request, source }, 1, root)).items[0];
						return row?.session === mine() && row.call === call ? row.ended : null;
					}, ctx),
			};
		},
		{
			admit: (_params, principal) =>
				constant(principal.kind === "worker" ? allow({}) : deny("bots: a session's worker asks this")),
		},
	);
}
