// The model a job is asked for with: only one that new sessions of its project are offered, never another in its place.
import { sleep, until, type WorkspaceId, withCancel, withTicks } from "@earendil-works/pi-roam/v1";
import type { ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import { SessionModels } from "@earendil-works/pi-roam/v1/providers";
import type { JobModel } from "../contract.ts";
import type { Call } from "../dream/places.ts";

/** Longer than this a list that isn't complete isn't waited for. */
const LIST_MS = 15_000;

type Offered =
	| { readonly model: JobModel }
	| { readonly why: "model" | "thinking"; readonly levels: readonly string[] };

/** The model as `project` offers it to new sessions now, or why it doesn't. Throws where that can't be told in time. */
export async function offeredIn(project: WorkspaceId, choice: ModelChoice, ctx: Call): Promise<Offered> {
	const { context, cancel } = withCancel(ctx);
	const rowsOf = async () => {
		const held = await ctx.get(SessionModels, { workspace: project, agents: "new" });
		const list = withTicks(held, "worker");
		if (list === undefined) throw new Error("the project's list of models isn't open to Bots");
		await until(list.complete, (complete) => complete, context);
		return list.list({}, ctx);
	};
	const late = async (): Promise<never> => {
		await sleep(LIST_MS, context);
		throw new Error("the project's list of models doesn't answer");
	};
	try {
		const rows = await Promise.race([rowsOf(), late()]);
		const found = rows
			.find(({ provider }) => provider === choice.provider)
			?.models.find(({ model }) => model === choice.model);
		if (found === undefined) return { why: "model", levels: [] };
		// Pi would run it at the nearest level, without a word.
		if (!found.thinkingLevels.includes(choice.thinking)) return { why: "thinking", levels: found.thinkingLevels };
		return { model: { choice, name: found.name } };
	} finally {
		cancel();
	}
}
