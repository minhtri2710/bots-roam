// What a job works with, on its row and on the request that asks for it: its model, which who approves it may change first.

import { Button } from "@earendil-works/elanor-react";
import type { WorkspaceId } from "@earendil-works/pi-roam/v1";
import type { ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import { ErrorLine, useAction, useHeld, useMessages } from "@earendil-works/pi-roam/v1/web";
import { ModelPicker, useSessionModels } from "@earendil-works/pi-roam/v1/web/providers";
import { useEffect } from "react";
import { type Job, STANDING, type StandingKind } from "../contract.ts";
import { JobTerms } from "../jobs/contract.ts";
import { messages, type Words } from "./messages.ts";
import styles from "./view.module.css";

const TERMS = ["terms"] as const;
/** `job` undefined: not held. */
export const useTerms = (job: string | undefined) => useHeld(JobTerms, job === undefined ? undefined : { job }, TERMS);

const MAY = {
	push: "mayPush",
	pullRequest: "mayPullRequest",
	merge: "mayMerge",
	cleanUp: "mayCleanUp",
} as const;
export const inWords = (kinds: readonly StandingKind[], t: Words): string =>
	kinds.map((kind) => t(MAY[kind])).join("; ");
const BEGUN: readonly Job["state"][] = ["running", "waiting", "reported"];

/**
 * Its model, unless it runs on what new sessions of the project start with; what people allowed it, and what it asks for. With
 * `open` who may act on it can allow it what it didn't ask for.
 */
export function TermsLine({ job, open }: { readonly job: Job; readonly open: boolean }) {
	const { t } = useMessages(messages);
	const hold = useTerms(job.id);
	const held = hold.kind === "ready" ? hold.held : undefined;
	const action = useAction(held);
	const terms = held?.data.terms;
	if (held === undefined || terms == null) return null;
	const { model, allowed, asks } = terms;
	const mayAllow = job.canAct && BEGUN.includes(job.state) && job.why !== "run-stopped";
	const allow = (needs: StandingKind[]) => void action.run((ctx) => held.plain.allow({ needs }, ctx));
	const others = STANDING.filter((kind) => !asks.includes(kind) && !allowed.some((one) => one.kind === kind));
	return (
		<>
			{model === null ? null : (
				<p className={styles.quiet} data-job-model="">
					{t("jobModelLine", model.name, model.choice.thinking)}
				</p>
			)}
			{allowed.map(({ kind, by }) => (
				<p className={styles.quiet} key={kind}>
					{t("jobAllowed", t(MAY[kind]), by.name, by.at)}
				</p>
			))}
			{asks.length === 0 ? null : (
				<div data-job-asks="">
					<p>{t("jobAsksLine", inWords(asks, t))}</p>
					{mayAllow ? (
						<Button disabled={action.pending} hierarchy="secondary" onClick={() => allow([...asks])}>
							{t("allowJob")}
						</Button>
					) : null}
				</div>
			)}
			{open && mayAllow && others.length > 0 ? (
				<div data-job-more="">
					<p className={styles.label}>{t("allowMore")}</p>
					<div className={styles.jobActs}>
						{others.map((kind) => (
							<Button disabled={action.pending} hierarchy="tertiary" key={kind} onClick={() => allow([kind])}>
								{t(MAY[kind])}
							</Button>
						))}
					</div>
					<p className={styles.quiet}>{t("leaveLine")}</p>
				</div>
			) : null}
			{action.error === undefined ? null : <ErrorLine text={action.error} />}
		</>
	);
}

/** The model of a job that waits for its approval. It is stored as it is picked: approving takes what is stored. */
export function PickModel({
	job,
	workspace,
	onPending,
}: {
	readonly job: string;
	readonly workspace: WorkspaceId;
	/** A pick is being stored: an approval now could be of the model before it. */
	readonly onPending: (pending: boolean) => void;
}) {
	const { t } = useMessages(messages);
	const hold = useTerms(job);
	const held = hold.kind === "ready" ? hold.held : undefined;
	const action = useAction(held);
	const models = useSessionModels(workspace, "new");
	const { pending } = action;
	useEffect(() => {
		onPending(pending);
		return () => onPending(false);
	}, [pending, onPending]);
	const terms = held?.data.terms;
	if (hold.kind === "failed") return <ErrorLine text={hold.error} />;
	if (held !== undefined && terms == null) return null;
	const set = (model: ModelChoice | null) => {
		if (held !== undefined) void action.run((ctx) => held.plain.setModel({ model }, ctx));
	};
	const isNone = terms == null || terms.model === null;
	return (
		<div data-job-model="">
			<p className={styles.label}>{t("jobModel")}</p>
			{isNone ? (
				// While it loads it keeps its place: the buttons below don't move under a finger.
				<p className={styles.quiet} style={terms == null ? { visibility: "hidden" } : undefined}>
					{t("jobModelNone")}
				</p>
			) : null}
			<ModelPicker
				models={models.kind === "ready" ? models.rows : undefined}
				onChange={set}
				onNone={() => set(null)}
				value={terms?.model?.choice ?? null}
			/>
			{action.error === undefined ? null : <ErrorLine text={action.error} />}
		</div>
	);
}
