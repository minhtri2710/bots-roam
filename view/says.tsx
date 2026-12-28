// What a held call will do and to whom, for the person who is about to allow it. The call gives ids alone; every name is
// what the server tells this reader now.
import {
	ArchivedPlace,
	type EpochMs,
	Pi,
	type Static,
	type ThingId,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import {
	Sentence,
	slot,
	useAction,
	useHeld,
	useLocate,
	useMessages,
	useNames,
	useTargetNames,
} from "@earendil-works/pi-roam/v1/web";
import { usePluginInfo } from "@earendil-works/pi-roam/v1/web/kit";
import { TimeAgo } from "@earendil-works/pi-roam/v1/web/sessions";
import { Fragment, type ReactNode, useEffect, useMemo, useState } from "react";
import { type AlikeAnswer, type CallRequest, Lookalikes } from "../gate/contract.ts";
import { messages } from "../gate/messages.ts";
import { newName, shownName } from "../gate/names.ts";
import { type Said, saidOf, type Target } from "../gate/says.ts";
import { shownOf } from "../gate/shown.ts";
import styles from "./view.module.css";

const ARCHIVED = ["parent", "name"] as const;
const NOTHING = [] as const;

/** An id is text the agent wrote: quoted, with nothing hidden in it. */
const shownId = (id: string) => shownName(shownOf(id));

type Found =
	| { kind: "loading" | "missing" | "failed"; id: string }
	| { kind: "ready"; id: string; name: string; path: string; type?: string; workspace: WorkspaceId; thing?: ThingId };

/** The target as the reader may see it, live. `archived`: it is looked for in the archive. */
function useFound(target: Target | undefined, archived = false): Found | undefined {
	const names = useNames();
	const thing = target?.thing as ThingId | undefined;
	const home = useTargetNames({ things: thing !== undefined && target?.workspace === undefined ? [thing] : [] });
	const workspace = (target?.workspace ?? (thing && home.things.get(thing)?.workspace)) as WorkspaceId | undefined;
	const past = useHeld(ArchivedPlace, archived && workspace !== undefined ? { workspace } : undefined, ARCHIVED);
	const at = archived ? (past.kind === "ready" ? past.held.data.parent : undefined) : workspace;
	const asked = useMemo(
		() =>
			at === undefined
				? undefined
				: !archived && thing !== undefined
					? ({ kind: "thing", workspace: at, thing } as const)
					: ({ kind: "workspace", workspace: at } as const),
		[at, thing, archived],
	);
	const located = useLocate(asked);
	if (target === undefined) return undefined;
	const id = (target.thing ?? target.workspace) as string;
	if (workspace === undefined) return { kind: home.loading ? "loading" : "missing", id };
	for (const hold of archived ? [past, located] : [located]) {
		if (hold.kind === "unavailable") return { kind: "missing", id };
		if (hold.kind === "failed") return { kind: "failed", id };
		if (hold.kind !== "ready") return { kind: "loading", id };
	}
	if (located.kind !== "ready") return { kind: "loading", id };
	const places = located.path.map((row) => names.place(row.kind, row.name));
	const found = { kind: "ready", id, workspace, ...(thing === undefined ? {} : { thing }) } as const;
	if (archived && past.kind === "ready") return { ...found, name: past.held.data.name, path: pathOf(places) };
	if (located.placement === "workspace") {
		const { kind } = located.path.at(-1)!;
		return { ...found, name: places.at(-1)!, path: pathOf(places.slice(0, -1)), type: names.kind(kind) };
	}
	if (located.placement !== "here") return { kind: "missing", id };
	const { kind, name } = located.row;
	return { ...found, name: names.thing(kind, name), path: pathOf(places), type: names.kind(kind) };
}

/** Pi itself is named only where nothing is between. */
const pathOf = (places: readonly string[]) => (places.length > 1 ? places.slice(1) : places).map(shownName).join(" › ");

type Alike = { kind: "loading" | "failed" } | ({ kind: "ready" } & Static<typeof AlikeAnswer>);

/** How often it is looked again for a similar name while the card is open. */
const AGAIN_MS = 3_000;

/** What else has a name like the one found; asked again when the name or the place changes, and every few seconds. */
function useAlike(found: Found | undefined): Alike | undefined {
	const [workspace, thing, name, path] =
		found?.kind === "ready" ? [found.workspace, found.thing, found.name, found.path] : [];
	const hold = useHeld(Lookalikes, workspace === undefined ? undefined : {}, NOTHING);
	const held = hold.kind === "ready" ? hold.held : undefined;
	const { overlap } = useAction(held);
	const [alike, setAlike] = useState<Alike>({ kind: "loading" });
	// biome-ignore lint/correctness/useExhaustiveDependencies: another name or place has other ones like it
	useEffect(() => {
		if (held === undefined || workspace === undefined) return;
		let current = true;
		setAlike({ kind: "loading" });
		let again: ReturnType<typeof setTimeout> | undefined;
		const look = async () => {
			const asked = { workspace, ...(thing === undefined ? {} : { thing }) };
			const result = await overlap((ctx) => held.plain.of(asked, ctx));
			if (!current) return;
			setAlike(result.kind === "done" ? { kind: "ready", ...result.value } : { kind: "failed" });
			again = setTimeout(look, AGAIN_MS);
		};
		void look();
		return () => {
			current = false;
			clearTimeout(again);
		};
	}, [held, overlap, workspace, thing, name, path]);
	if (workspace === undefined) return undefined;
	return hold.kind === "unavailable" || hold.kind === "failed" ? { kind: "failed" } : alike;
}

function Named({ found }: { readonly found: Found }) {
	if (found.kind !== "ready") return <strong>{shownId(found.id)}</strong>;
	const about = [found.type, found.path].filter((part) => part !== undefined && part !== "").join(" · ");
	return (
		<>
			<strong>
				<bdi>{shownName(found.name) || shownId(found.id)}</bdi>
			</strong>
			{about === "" ? null : <bdi>{` (${about})`}</bdi>}
		</>
	);
}

/** Whether `Doubts` has something to say. */
const isDoubted = (found: Found | undefined, alike: Alike | undefined): boolean =>
	found?.kind === "missing" ||
	found?.kind === "failed" ||
	alike?.kind === "failed" ||
	(alike?.kind === "ready" && alike.others.length > 0);

/** What a reader must know of a target besides its name. */
function Doubts({ found, alike }: { readonly found: Found; readonly alike: Alike | undefined }) {
	const { t } = useMessages(messages);
	const names = useNames();
	if (found.kind === "missing" || found.kind === "failed")
		return <p className={styles.stale}>{t(found.kind, shownId(found.id))}</p>;
	if (alike?.kind === "failed") return <p className={styles.stale}>{t("alikeFailed")}</p>;
	if (found.kind !== "ready" || alike?.kind !== "ready" || alike.others.length === 0) return null;
	const row = (label: string, id: string, name: string, path: string, touchedAt?: EpochMs) => (
		<li key={id}>
			<span className={styles.label}>{label}</span> <bdi>{shownName(name) || shownId(id)}</bdi>
			<span className={styles.quiet}>
				<bdi>{path}</bdi> · {touchedAt === undefined ? null : <TimeAgo at={touchedAt} />} · {id}
			</span>
		</li>
	);
	return (
		<div data-alike="">
			<p className={styles.stale}>{t("alike", shownName(found.name))}</p>
			<ul className={styles.alike}>
				{row(t("meant"), found.id, found.name, found.path, alike.target?.touchedAt)}
				{alike.others.map(({ id, name, path, touchedAt }) =>
					row(
						t("other"),
						id,
						name,
						pathOf(path.map((one, i) => (i === 0 ? names.place(Pi.name, one) : one))),
						touchedAt,
					),
				)}
			</ul>
			{alike.more ? <p className={styles.quiet}>{t("alikeMore")}</p> : null}
		</div>
	);
}

/** The name a call will give, on lines of its own: nothing in it can pass for a word of the card. */
function NewName({ name }: { readonly name: string }) {
	const { t } = useMessages(messages);
	const parts = newName(name);
	return (
		<div>
			<span className={styles.label}>{t("newName")}</span>
			<p className={styles.newName} data-new-name="" dir="auto">
				{parts.map(({ text, isHidden }, i) =>
					// biome-ignore lint/suspicious/noArrayIndexKey: the parts of one text, in its order
					isHidden ? <code key={i}>{text}</code> : <Fragment key={i}>{text}</Fragment>,
				)}
			</p>
			{parts.some(({ isHidden }) => isHidden) ? <p className={styles.stale}>{t("hiddenSigns")}</p> : null}
		</div>
	);
}

/** What a call sets besides what its sentence says. */
function Sets({ said }: { readonly said: Said }) {
	const { t } = useMessages(messages);
	return (
		<>
			{"name" in said && said.name !== undefined ? <NewName name={said.name} /> : null}
			{"shared" in said && said.shared !== undefined ? <p>{t(said.shared ? "shared" : "private")}</p> : null}
			{said.act === "makeSession" && said.shared === undefined ? <p>{t("byDefault")}</p> : null}
			{"also" in said && said.also.length > 0 ? (
				<p>{t("also", said.also.map((setting) => t(setting)).join(", "))}</p>
			) : null}
		</>
	);
}

/**
 * The sentence for a call, or null for one nobody here knows; `waits` until the reader has all there is to see before
 * a yes. `own`: the session that calls. `brief`: the sentence, and only that there
 * is a warning where the whole has one: nobody says yes to it.
 */
export function useSays(
	input: Static<typeof CallRequest.input> | undefined,
	own: string | undefined,
	brief = false,
): { waits: boolean; says: ReactNode } {
	const { t } = useMessages(messages);
	const said = useMemo(() => (input && own !== undefined ? saidOf(input, own) : undefined), [input, own]);
	const found = useFound(said && "target" in said ? said.target : undefined, said?.act === "restore");
	const to = useFound(said?.act === "move" ? said.to : undefined);
	const alike = useAlike(found);
	const alikeTo = useAlike(to);
	const plugins = usePluginInfo((said && "plugins" in said ? said.plugins : NOTHING) as never);
	if (said === undefined) return { waits: false, says: null };
	if ("plugins" in said) {
		if (plugins === undefined) return { waits: true, says: <p className={styles.quiet}>{t("loading")}</p> };
		const rows = said.plugins.map((id) => ({ id, title: plugins.get(id as never)?.title }));
		return {
			waits: false,
			says: (
				<div className={styles.says} data-says="">
					<p>
						<Sentence
							slots={[
								rows.map(({ id, title }, i) => (
									<span key={id}>
										{i === 0 ? null : ", "}
										<strong>
											<bdi>{title === undefined ? shownId(id) : shownName(title) || shownId(id)}</bdi>
										</strong>
										{title === undefined ? null : ` (${id})`}
									</span>
								)),
							]}
							text={t(said.act, slot(0))}
						/>
					</p>
					{said.isAlone && !brief ? <p>{t("leftAlone")}</p> : null}
					{rows.map(({ id, title }) =>
						title === undefined ? (
							<p className={styles.stale} key={id}>
								{t("noPlugin", shownId(id))}
							</p>
						) : null,
					)}
				</div>
			),
		};
	}
	const all = [found, to];
	if (all.some((one) => one?.kind === "loading"))
		return { waits: true, says: <p className={styles.quiet}>{t("loading")}</p> };
	const waits = [alike, alikeTo].some((one) => one?.kind === "loading");
	// The sentence alone would read as harmless until the names are compared.
	if (brief && waits) return { waits, says: <p className={styles.quiet}>{t("loading")}</p> };
	const hasHidden = "name" in said && said.name !== undefined && newName(said.name).some(({ isHidden }) => isHidden);
	const hasWarning = hasHidden || isDoubted(found, alike) || isDoubted(to, alikeTo);
	return {
		waits,
		says: (
			<div className={styles.says} data-says="">
				<p>
					<Sentence
						slots={all.map((one) => (one === undefined ? null : <Named found={one} key={one.id} />))}
						text={said.act === "move" ? t("move", slot(0), slot(1)) : t(said.act, slot(0))}
					/>
				</p>
				{brief && hasWarning ? <p className={styles.stale}>{t("hasWarning")}</p> : null}
				{brief ? null : <Sets said={said} />}
				{brief || found === undefined ? null : <Doubts alike={alike} found={found} />}
				{brief || to === undefined ? null : <Doubts alike={alikeTo} found={to} />}
			</div>
		),
	};
}
