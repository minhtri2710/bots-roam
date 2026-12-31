// What a job works with, on its row and on the request that asks for it: its model, which who approves it may change first.
import type { WorkspaceId } from "@earendil-works/pi-roam/v1";
import type { ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import { ErrorLine, useAction, useHeld, useMessages } from "@earendil-works/pi-roam/v1/web";
import { ModelPicker, useSessionModels } from "@earendil-works/pi-roam/v1/web/providers";
import type { Job } from "../contract.ts";
import { JobTerms } from "../jobs/contract.ts";
import { messages } from "./messages.ts";
import styles from "./view.module.css";

const TERMS = ["terms"] as const;
/** `job` undefined: not held. */
export const useTerms = (job: string | undefined) => useHeld(JobTerms, job === undefined ? undefined : { job }, TERMS);

/** Nothing for a job on what new sessions of the project start with. */
export function TermsLine({ job }: { readonly job: Job }) {
	const { t } = useMessages(messages);
	const hold = useTerms(job.id);
	const model = hold.kind === "ready" ? hold.held.data.terms?.model : undefined;
	return model == null ? null : (
		<p className={styles.quiet} data-job-model="">
			{t("jobModelLine", model.name, model.choice.thinking)}
		</p>
	);
}

/** The model of a job that waits for its approval. It is stored as it is picked: approving takes what is stored. */
export function PickModel({ job, workspace }: { readonly job: string; readonly workspace: WorkspaceId }) {
	const { t } = useMessages(messages);
	const hold = useTerms(job);
	const held = hold.kind === "ready" ? hold.held : undefined;
	const action = useAction(held);
	const models = useSessionModels(workspace, "new");
	const terms = held?.data.terms;
	if (hold.kind === "failed") return <ErrorLine text={hold.error} />;
	if (held === undefined || terms == null) return null;
	const set = (model: ModelChoice | null) => void action.run((ctx) => held.plain.setModel({ model }, ctx));
	return (
		<div data-job-model="">
			<p className={styles.label}>{t("jobModel")}</p>
			{terms.model === null ? <p className={styles.quiet}>{t("jobModelNone")}</p> : null}
			<ModelPicker
				models={models.kind === "ready" ? models.rows : undefined}
				onChange={set}
				onNone={() => set(null)}
				value={terms.model?.choice ?? null}
			/>
			{action.error === undefined ? null : <ErrorLine text={action.error} />}
		</div>
	);
}
