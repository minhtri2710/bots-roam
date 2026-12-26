// A project's special threads: which session has which standing role, and the form that gives, changes or takes one.
import { Button, ControlAndLabel, IconButton, Input, TextArea } from "@earendil-works/elanor-react";
import { type SelectionRow, type SessionId, sessionOf, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	ConfirmPopover,
	DeleteIcon,
	EditIcon,
	PickRow,
	RowList,
	SheetFrame,
	useAction,
	useMessages,
	useSelection,
	useSheet,
	useWorkspace,
} from "@earendil-works/pi-roam/v1/web";
import { useEffect, useRef, useState } from "react";
import { BotSessions, ICONS, ROLE_TEXT_MAX, type RoleDraft, type SpecialRole } from "../contract.ts";
import { Few } from "../door/fold.tsx";
import { ROLE_PRESETS } from "../presets.ts";
import type { BotHeld } from "./data.ts";
import { messages } from "./messages.ts";
import { Choices, Part, SaveError, SessionLink } from "./parts.tsx";
import { RoleIcon } from "./role-icon.tsx";
import styles from "./view.module.css";

const ACCENTS = {
	amber: "#f59e0b",
	red: "#ef4444",
	indigo: "#6366f1",
	emerald: "#10b981",
	pink: "#ec4899",
	cyan: "#06b6d4",
	violet: "#8b5cf6",
	orange: "#f97316",
} as const;
const NEW = "";

export function RolesPart({
	held,
	project,
	asked,
	here,
}: {
	readonly held: BotHeld;
	readonly project: WorkspaceId;
	/** A session whose role the address asks to edit. */
	readonly asked?: SessionId | undefined;
	/** The session it shows beside: it can be given a role in one press. */
	readonly here?: SessionId | undefined;
}) {
	const { t } = useMessages(messages);
	const sheet = useSheet();
	const list = useSelection(BotSessions, { workspace: project });
	const rows = list.kind === "ready" ? list.rows : [];
	const [picked, setPicked] = useState<SessionId | undefined>(asked);
	const { roles } = held.data;
	const edit = held.can.edit;
	const { open } = sheet;
	const opened = useRef<SessionId>(undefined);
	const may = edit !== undefined;
	useEffect(() => {
		if (asked === undefined || !may || opened.current === asked) return;
		opened.current = asked;
		setPicked(asked);
		open("role");
	}, [asked, may, open]);
	const start = (session: SessionId | undefined) => {
		setPicked(session);
		open("role");
	};
	return (
		<Part
			actions={
				may ? (
					<Button hierarchy="secondary" onClick={() => start(undefined)}>
						{t("newRole")}
					</Button>
				) : null
			}
			line={t("rolesLine")}
			title={t("roles")}
		>
			{here === undefined || roles.some(({ session }) => session === here) ? null : (
				<p>
					{t("noRoleHere")}{" "}
					{may ? (
						<Button density="compact" hierarchy="secondary" onClick={() => start(here)}>
							{t("giveRole")}
						</Button>
					) : null}
				</p>
			)}
			{roles.length === 0 && here === undefined ? <p>{t("noRoles")}</p> : null}
			<Few>
				{roles.map((role) => {
					const row = rows.find((one) => one.row === role.session);
					return (
						<li className={styles.entry} data-bot-role={role.name} key={role.session}>
							<div className={styles.words}>
								<SessionLink
									name={row?.name ?? (list.kind === "ready" && !list.moreAfter ? t("gone") : "")}
									role={role}
									session={role.session}
									status={row}
								/>
								<p className={styles.text}>{role.instruction}</p>
							</div>
							{edit === undefined ? null : (
								<div className={styles.acts}>
									<IconButton
										aria-label={t("editRole", role.name)}
										onClick={() => start(role.session)}
										title={t("edit")}
									>
										<EditIcon />
									</IconButton>
									<ConfirmPopover
										act={t("remove")}
										onConfirm={async (ctx) => {
											await edit.removeRole({ session: role.session }, ctx);
										}}
										text={t("removeRoleText")}
										title={t("removeRole", role.name)}
										trigger={
											<IconButton aria-label={t("removeRole", role.name)} title={t("remove")}>
												<DeleteIcon />
											</IconButton>
										}
									/>
								</div>
							)}
						</li>
					);
				})}
			</Few>
			{edit !== undefined && sheet.isOpen("role") ? (
				<RoleForm
					held={held}
					key={picked}
					onClose={sheet.close}
					project={project}
					role={roles.find(({ session }) => session === picked)}
					rows={rows}
					session={picked}
					setRole={edit.setRole}
				/>
			) : null}
		</Part>
	);
}

function RoleForm({
	held,
	project,
	role,
	rows,
	session,
	setRole,
	onClose,
}: {
	readonly held: BotHeld;
	readonly project: WorkspaceId;
	readonly role: SpecialRole | undefined;
	readonly rows: readonly SelectionRow[];
	readonly session: SessionId | undefined;
	readonly setRole: NonNullable<BotHeld["can"]["edit"]>["setRole"];
	readonly onClose: () => void;
}) {
	const { t } = useMessages(messages);
	const action = useAction(held);
	const here = useWorkspace(project, NOTHING);
	const make = here.kind === "ready" ? here.held.can.make?.makeWorkspace : undefined;
	const taken = new Set(held.data.roles.map((one) => one.session as string));
	const free = rows.filter(({ row }) => !taken.has(row));
	const [first] = useState(role);
	const [draft, setDraft] = useState<RoleDraft>(
		first === undefined
			? { name: "", icon: "compass", color: ACCENTS.amber, instruction: "", prompt: "" }
			: {
					name: first.name,
					icon: first.icon,
					color: first.color,
					instruction: first.instruction,
					prompt: first.prompt,
				},
	);
	const [target, setTarget] = useState<string>(session ?? NEW);
	const set = (fields: Partial<RoleDraft>) => setDraft((now) => ({ ...now, ...fields }));
	const accents = Object.keys(ACCENTS) as (keyof typeof ACCENTS)[];
	const accent = accents.find((name) => ACCENTS[name] === draft.color) ?? "";
	const ready = draft.name.trim() !== "" && draft.instruction.trim() !== "" && (target !== NEW || make !== undefined);
	const save = async () => {
		const done = await action.run(async (ctx) => {
			let to = target;
			if (to === NEW) {
				const made = await make!({ kind: SessionWorkspace.name, name: draft.name.trim(), input: {} }, ctx);
				to = made.workspace;
				setTarget(to);
			}
			await setRole(
				{
					...draft,
					name: draft.name.trim(),
					instruction: draft.instruction.trim(),
					prompt: draft.prompt.trim(),
					session: sessionOf(to as WorkspaceId),
					...(first === undefined ? {} : { rev: first.rev }),
				},
				ctx,
			);
		});
		if (done.kind === "done") onClose();
	};
	const named = rows.find(({ row }) => row === target)?.name;
	return (
		<SheetFrame onClose={onClose} title={first === undefined ? t("newRole") : t("editRole", first.name)}>
			<form
				className={styles.form}
				onSubmit={(event) => {
					event.preventDefault();
					void save();
				}}
			>
				{first === undefined ? (
					<div className={styles.presets}>
						<span className={styles.label}>{t("presets")}</span>
						{ROLE_PRESETS.map((preset) => (
							<Button
								hierarchy="secondary"
								iconStart={<RoleIcon color={preset.color} icon={preset.icon} />}
								key={preset.name}
								onClick={() => setDraft({ ...preset })}
							>
								{preset.name}
							</Button>
						))}
					</div>
				) : null}
				<RowList>
					<PickRow
						label={t("session")}
						options={[
							...(make === undefined ? [] : [{ value: NEW, label: t("newSession") }]),
							...free.map(({ row, name }) => ({ value: row as string, label: name })),
						]}
						placeholder={named ?? ""}
						presentation="dropdown"
						value={target}
						{...(first === undefined ? { onPick: setTarget } : {})}
					/>
				</RowList>
				<ControlAndLabel label={t("roleName")}>
					<Input maxLength={80} onValueChange={(name) => set({ name })} required value={draft.name} />
				</ControlAndLabel>
				<Choices
					label={t("icon")}
					name={(icon) => t(icon)}
					onPick={(icon) => set({ icon })}
					options={ICONS}
					value={draft.icon}
				>
					{(icon) => <RoleIcon color={draft.color} icon={icon} />}
				</Choices>
				<Choices
					label={t("accent")}
					name={(name) => t(name)}
					onPick={(name) => set({ color: ACCENTS[name] })}
					options={accents}
					value={accent}
				>
					{(name) => <span className={styles.swatch} style={{ background: ACCENTS[name] }} />}
				</Choices>
				<ControlAndLabel label={t("instruction")}>
					<TextArea
						maxLength={ROLE_TEXT_MAX}
						onValueChange={(instruction) => set({ instruction })}
						required
						rows={4}
						value={draft.instruction}
					/>
				</ControlAndLabel>
				<ControlAndLabel label={t("prompt")}>
					<TextArea
						maxLength={ROLE_TEXT_MAX}
						onValueChange={(prompt) => set({ prompt })}
						rows={4}
						value={draft.prompt}
					/>
				</ControlAndLabel>
				<SaveError changed={role?.rev !== first?.rev} error={action.error} />
				<div className={styles.ends}>
					<Button hierarchy="secondary" onClick={onClose}>
						{t("cancel")}
					</Button>
					<Button disabled={!ready} hierarchy="primary" pending={action.pending} type="submit">
						{t("save")}
					</Button>
				</div>
			</form>
		</SheetFrame>
	);
}
const NOTHING = [] as const;
