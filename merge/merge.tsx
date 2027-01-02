// Merging without CI on a bot's page: each repository with its switch and its command, and what Bots tested and merged.
import { Button, ControlAndLabel, IconButton, Input, TextArea } from "@earendil-works/elanor-react";
import type { WorkspaceId } from "@earendil-works/pi-roam/v1";
import {
	ConfirmPopover,
	DeleteIcon,
	EditIcon,
	ErrorLine,
	RowList,
	SheetFrame,
	SwitchRow,
	useAction,
	useHeld,
	useMessages,
	useSheet,
} from "@earendil-works/pi-roam/v1/web";
import { useState } from "react";
import type { BotId } from "../contract.ts";
import { Few } from "../door/fold.tsx";
import { messages as viewMessages } from "../view/messages.ts";
import { Part, Waiting } from "../view/parts.tsx";
import styles from "../view/view.module.css";
import { COMMAND_MAX, isGoing, type MergeRun, Merging, type Rule } from "./contract.ts";
import { messages } from "./messages.ts";

const SEEN = ["seen"] as const;
const SHORT = 12;
const useMerging = (bot: BotId, project: WorkspaceId) => useHeld(Merging, { bot, project }, SEEN);
type Hold = ReturnType<typeof useMerging>;
type Held = Extract<Hold, { kind: "ready" }>["held"];

export function MergePart({ bot, project }: { readonly bot: BotId; readonly project: WorkspaceId }) {
	const { t } = useMessages(messages);
	const hold = useMerging(bot, project);
	const sheet = useSheet();
	const [picked, setPicked] = useState<Rule>();
	if (hold.kind !== "ready")
		return (
			<Part title={t("title")}>
				<Waiting hold={hold as never} />
			</Part>
		);
	const { held } = hold;
	const { seen } = held.data;
	if (seen === null) return null;
	const { mayEdit, rules, runs } = seen;
	const open = (rule: Rule | undefined) => {
		setPicked(rule);
		sheet.open("merging");
	};
	return (
		<Part
			actions={
				mayEdit ? (
					<Button hierarchy="secondary" onClick={() => open(undefined)}>
						{t("add")}
					</Button>
				) : null
			}
			line={t("line")}
			title={t("title")}
		>
			{rules.length === 0 ? <p>{t("none")}</p> : null}
			<ul className={styles.list}>
				{rules.map((rule) => (
					<RuleRow held={held} key={rule.repo} mayEdit={mayEdit} onEdit={() => open(rule)} rule={rule} />
				))}
			</ul>
			{rules.length === 0 ? null : <p className={styles.quiet}>{t("risk")}</p>}
			{runs.length === 0 ? null : (
				<>
					<h4 className={styles.label}>{t("runs")}</h4>
					<Few always>
						{runs.map((run) => (
							<RunRow held={held} key={run.id} mayEdit={mayEdit} run={run} />
						))}
					</Few>
				</>
			)}
			{mayEdit && sheet.isOpen("merging") ? (
				<RuleForm held={held} key={picked?.repo} onClose={sheet.close} rule={picked} />
			) : null}
		</Part>
	);
}

function RuleRow({
	held,
	rule,
	mayEdit,
	onEdit,
}: {
	readonly held: Held;
	readonly rule: Rule;
	readonly mayEdit: boolean;
	readonly onEdit: () => void;
}) {
	const { t } = useMessages(messages);
	const { t: shared } = useMessages(viewMessages);
	const action = useAction(held);
	const { repo, on, command, rev } = rule;
	return (
		<li className={styles.job} data-merge-repo={repo}>
			<RowList>
				<SwitchRow
					checked={on}
					description={t("on")}
					disabled={action.pending}
					label={<span className={styles.whole}>{repo}</span>}
					{...(mayEdit && {
						onChange: (next: boolean) =>
							void action.run((ctx) => held.plain.set({ repo, command, rev, on: next }, ctx)),
					})}
				/>
			</RowList>
			{command === "" ? null : (
				<p className={styles.text}>
					{t("command")}: <code>{command}</code>
				</p>
			)}
			<p className={styles.quiet}>{t("setBy", rule.name, shared("when", rule.at))}</p>
			{mayEdit ? (
				<div className={styles.acts}>
					<IconButton aria-label={`${t("edit")}: ${repo}`} onClick={onEdit} title={t("edit")}>
						<EditIcon />
					</IconButton>
					<ConfirmPopover
						act={t("remove")}
						onConfirm={async (ctx) => {
							await held.plain.remove({ repo }, ctx);
						}}
						text={t("removeText")}
						title={t("removeTitle", repo)}
						trigger={
							<IconButton aria-label={`${t("remove")}: ${repo}`} title={t("remove")}>
								<DeleteIcon />
							</IconButton>
						}
					/>
				</div>
			) : null}
			{action.error === undefined ? null : <ErrorLine text={action.error} />}
		</li>
	);
}

/** Saves at the revision the form opened with: what another person saved meanwhile is never overwritten. */
function RuleForm({
	held,
	rule,
	onClose,
}: {
	readonly held: Held;
	readonly rule: Rule | undefined;
	readonly onClose: () => void;
}) {
	const { t } = useMessages(messages);
	const action = useAction(held);
	const [repo, setRepo] = useState(rule?.repo ?? "");
	const [command, setCommand] = useState(rule?.command ?? "");
	const [rev] = useState(rule?.rev ?? 0);
	const save = async () => {
		const to = { repo: repo.trim(), command, rev, on: rule?.on ?? false };
		const done = await action.run((ctx) => held.plain.set(to, ctx));
		if (done.kind === "done") onClose();
	};
	return (
		<SheetFrame onClose={onClose} title={rule?.repo ?? t("add")}>
			<form
				className={styles.form}
				onSubmit={(event) => {
					event.preventDefault();
					void save();
				}}
			>
				{rule === undefined ? (
					<ControlAndLabel label={t("repo")}>
						<Input maxLength={140} onValueChange={setRepo} required value={repo} />
					</ControlAndLabel>
				) : null}
				<ControlAndLabel label={t("commandLabel")}>
					<TextArea maxLength={COMMAND_MAX} onValueChange={setCommand} required rows={4} value={command} />
				</ControlAndLabel>
				<p className={styles.quiet}>{t("commandHelp")}</p>
				{action.error === undefined ? null : <ErrorLine text={action.error} />}
				<div className={styles.ends}>
					<Button hierarchy="secondary" onClick={onClose}>
						{t("cancel")}
					</Button>
					<Button
						disabled={repo.trim() === "" || command.trim() === ""}
						hierarchy="primary"
						pending={action.pending}
						type="submit"
					>
						{t("save")}
					</Button>
				</div>
			</form>
		</SheetFrame>
	);
}

function Fact({ name, children }: { readonly name: string; readonly children: string }) {
	return (
		<>
			<dt className={styles.quiet}>{name}</dt>
			<dd className={styles.text}>{children}</dd>
		</>
	);
}

function RunRow({ held, run, mayEdit }: { readonly held: Held; readonly run: MergeRun; readonly mayEdit: boolean }) {
	const { t } = useMessages(messages);
	const { t: shared } = useMessages(viewMessages);
	const action = useAction(held);
	const [open, setOpen] = useState(false);
	const [log, setLog] = useState<{ readonly text: string; readonly cut: boolean }>();
	const { repo, pull, sha, tree, base, suite, review, state, why, detail, merged } = run;
	// It runs only what the reviewer cleared.
	const hasNone = suite.state === "waiting" && state !== "testing";
	const ran = hasNone ? t("suiteNone") : t("suiteSaid", suite.state, suite.exitCode, suite.tests);
	const said = why === "" ? t("state", state) : `${t("state", state)}: ${t("why", why)}`;
	return (
		<li className={styles.job} data-merge-run={run.id} data-merge-state={state}>
			<p className={styles.text}>
				<a href={`https://github.com/${repo}/pull/${pull}`} rel="noreferrer" target="_blank">
					{t("pull", pull)}
				</a>{" "}
				· {repo}
			</p>
			<p>{said}</p>
			<p className={styles.quiet}>
				{`${t("commit")} ${sha.slice(0, SHORT)} · ${shared("when", run.endedAt ?? run.at)}`}
			</p>
			<p className={styles.quiet}>
				{`${t("suite")}: ${ran} · ${t("review")}: ${t("reviewSaid", review.state)}`}
			</p>
			{merged === "" ? null : (
				<p className={styles.text}>
					{t("revert")}: <code>{`git revert -m 1 ${merged.slice(0, SHORT)}`}</code>
				</p>
			)}
			{open ? (
				<dl className={styles.facts}>
					<Fact name={t("commit")}>{sha}</Fact>
					<Fact name={t("tree")}>{tree}</Fact>
					<Fact name={t("base")}>{`${run.main} ${base}`}</Fact>
					{run.command === "" ? null : <Fact name={t("command")}>{run.command}</Fact>}
					{review.text === "" ? null : <Fact name={t("review")}>{review.text}</Fact>}
					{detail === "" ? null : <Fact name={t("detail")}>{detail}</Fact>}
					{merged === "" ? null : <Fact name={t("mergedAs")}>{merged}</Fact>}
				</dl>
			) : null}
			{log === undefined ? null : (
				<>
					{log.cut ? <p className={styles.quiet}>{t("logCut")}</p> : null}
					<pre className={styles.output}>{log.text === "" ? t("noLog") : log.text}</pre>
				</>
			)}
			<div className={styles.jobActs}>
				<Button aria-expanded={open} hierarchy="tertiary" onClick={() => setOpen(!open)}>
					{t(open ? "less" : "details")}
				</Button>
				{mayEdit && open && log === undefined ? (
					<Button
						disabled={action.pending}
						hierarchy="tertiary"
						onClick={() => void action.run(async (ctx) => setLog(await held.plain.log({ run: run.id }, ctx)))}
					>
						{t("log")}
					</Button>
				) : null}
				{mayEdit && !isGoing(run) && state !== "merged" && why !== "unknown" ? (
					<Button
						disabled={action.pending}
						hierarchy="tertiary"
						onClick={() => void action.run((ctx) => held.plain.again({ run: run.id }, ctx))}
					>
						{t("again")}
					</Button>
				) : null}
			</div>
			{action.error === undefined ? null : <ErrorLine text={action.error} />}
		</li>
	);
}
