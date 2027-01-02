// The one session that calls the model picked for Dream Mode, for every bot: a session's worker loads only the models its
// own settings name. It is Private in Pi, works in an empty folder of its own, and no agent ever runs in it by itself.
// The dreams go one after the other, so each sets the model of then and asks before the next one does.
import {
	ArchivedPlace,
	type FacetHost,
	isChordError,
	method,
	nul,
	obj,
	PI_WORKSPACE,
	type PiRoamPrincipal,
	type SessionId,
	sessionOf,
	union,
	until,
	Workspace,
	WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import type { ConversationKey, ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import { SessionModels } from "@earendil-works/pi-roam/v1/providers";
import { makeWorkspace, ServerRuntime, Things } from "@earendil-works/pi-roam/v1/server";
import { listOffers } from "@earendil-works/pi-roam/v1/server/providers";
import { ConversationChoice, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { botsPlugin } from "../plugin.ts";
import { AllSessions, agentOf, type Call, piOf, rowsOf } from "./places.ts";
import { DreamStore } from "./store.ts";

const NAME = "Dream";

/** Where an archived workspace would come back; null for one that is gone, or in an archived place itself. */
const ArchivedIn = botsPlugin.local("archived-in", {
	version: 1,
	params: { workspace: WorkspaceId },
	members: { parent: method(obj({}), union([WorkspaceId, nul()])) },
});

export function serveDreamSession(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(ArchivedIn, ({ workspace }, self) => {
		const runtime = self.registry(ServerRuntime);
		return {
			// Pi tells this to people only, so it is asked as its owner.
			parent: async (_args, ctx) => {
				const person = await runtime.value.host.root(
					async (root) => (await root.get(Things, {})).owner({}, root),
					ctx,
				);
				try {
					return await runtime.value.host.root(
						async (root) => (await root.get(ArchivedPlace, { workspace })).parent.value,
						ctx,
						{ principal: { kind: "person", person, name: "" } },
					);
				} catch (error) {
					if (isChordError(error, "forbidden")) return null;
					throw error;
				}
			},
		};
	});
}

/** How long it may take to tell which models a place has. */
const LOOK_MS = 10_000;

/** What `look` answers in time. One that hangs is left behind: it must not hold up the dreams of all bots. */
function inTime<A>(look: Promise<A>, ctx: Call): Promise<A> {
	const limit = AbortSignal.any([
		AbortSignal.timeout(LOOK_MS),
		...(ctx.abortSignal === undefined ? [] : [ctx.abortSignal]),
	]);
	const over = new Promise<never>((_resolve, reject) => {
		if (limit.aborted) reject(limit.reason);
		limit.addEventListener("abort", () => reject(limit.reason), { once: true });
	});
	return Promise.race([look, over]);
}

const offers = (at: { workspace: WorkspaceId; agents: "new" | "own" }, model: ModelChoice, ctx: Call) =>
	inTime(
		ctx.get(SessionModels, at).then((list) => listOffers(list, model, ctx)),
		ctx,
	);

/** Whether a new session at `workspace` may use `model`. Throws where that can't be told. */
export const isOfferedAt = (workspace: WorkspaceId, model: ModelChoice, ctx: Call): Promise<boolean> =>
	offers({ workspace, agents: "new" }, model, ctx);

/** Whether `session`'s own agents may use `model`, where it is now. Throws where that can't be told. */
export const mayUse = (session: SessionId, model: ModelChoice, ctx: Call): Promise<boolean> =>
	offers({ workspace: session as unknown as WorkspaceId, agents: "own" }, model, ctx);

/** The model that `conversation` of `session` is set to. */
export const modelOf = (session: SessionId, conversation: ConversationKey, ctx: Call): Promise<ModelChoice | null> =>
	inTime(
		ctx.get(ConversationChoice, { session, conversation }).then(({ model }) => model.value),
		ctx,
	);

/** The Dream session, set to `model`; null when no session in Pi may use that model. */
export async function dreamSessionOn(
	model: ModelChoice,
	ctx: Call,
): Promise<{ session: SessionId; conversation: ConversationKey } | null> {
	if (!(await isOfferedAt(await piOf(ctx), model, ctx))) return null;
	const session = await theSession(ctx);
	const agent = await agentOf(session, ctx);
	const configure = agent && withTicks(agent, "configure");
	if (!configure) throw new Error("the Dream session can't be set up");
	await configure.setModel({ model }, ctx);
	return { session, conversation: (await until(agent.main, (main) => main !== null, ctx))! };
}

/**
 * The Dream session as it is kept, restored from the archive, or made. Its mark is stored first and stands in its name
 * until its id is stored too, so a server that stops in between finds it again instead of making a second one.
 */
async function theSession(ctx: Call): Promise<SessionId> {
	const store = await ctx.get(DreamStore, {});
	const { mark, session: kept } = await store.markSession({}, ctx);
	let session = kept;
	if (session === null || !(await isBack(session, ctx))) {
		const marked = `${NAME} [${mark}]`;
		const made = (await rowsOf(AllSessions.name, PI_WORKSPACE, ctx)).find(({ name }) => name === marked);
		const by = { kind: "plugin", plugin: botsPlugin.name } as const;
		const input = { model: null, location: null, shared: false };
		const args = { workspace: await piOf(ctx), name: marked, input, by };
		const workspace =
			made?.row ?? (await makeWorkspace(await ctx.get(Things, {}), SessionWorkspace, args, ctx)).workspace;
		session = sessionOf(workspace as WorkspaceId);
		await store.keepSession({ session }, ctx);
	}
	const place = withTicks(await ctx.get(Workspace, { workspace: session as unknown as WorkspaceId }), "rename");
	if (place?.info.value.name.endsWith(`[${mark}]`)) await place.setName({ name: NAME }, ctx);
	return session;
}

/**
 * Whether `session` is there, taken out of the archive if it was in it, and back in Pi if a person moved it to a project,
 * where other models may be used. False once it was deleted, or archived with the
 * project it was in, which stays as it is.
 */
async function isBack(session: SessionId, ctx: Call): Promise<boolean> {
	const workspace = session as unknown as WorkspaceId;
	const moverAt = async (place: WorkspaceId) => {
		const mover = withTicks(await ctx.get(Workspace, { workspace: place }), "move");
		if (mover === undefined) throw new Error("the Dream session can't be restored");
		return mover;
	};
	const live = (await rowsOf(AllSessions.name, PI_WORKSPACE, ctx)).find(({ row }) => row === workspace);
	let parent: WorkspaceId;
	if (live !== undefined) parent = live.parent;
	else {
		const place = await (await ctx.get(ArchivedIn, { workspace })).parent({}, ctx);
		if (place === null) return false;
		parent = place;
		await (await moverAt(parent)).archiveWorkspace({ workspace, archived: false }, ctx);
	}
	const pi = await piOf(ctx);
	if (parent !== pi) await (await moverAt(parent)).moveWorkspace({ workspace, to: pi }, ctx);
	return true;
}
