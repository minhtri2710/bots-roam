// A brief as its owner reads it: in the session's conversation, and in the settings when they ask for one. Every name and
// title in it is somebody else's, so each is plain text in quotes.
import type { EntryRendererProps } from "@earendil-works/pi-roam/v1/web/transcript";
import { type ReactNode, useId } from "react";
import { InboxLink } from "../view/parts.tsx";
import styles from "./brief.module.css";
import type { Brief } from "./contract.ts";
import { timeIn, wordsIn } from "./text.ts";

export const BriefEntryView = ({ entry }: EntryRendererProps<Brief>) => <BriefView brief={entry.data} />;

export function BriefView({ brief }: { readonly brief: Brief }) {
	const t = wordsIn(brief.language);
	const { needs, done, working, held, more, stopped } = brief;
	const line = (title: string, rest: string, project: string) => (
		<>
			“{title}”{rest === "" ? null : `: ${rest}`}
			{project === "" ? null : <span className={styles.quiet}> · {project}</span>}
		</>
	);
	return (
		<article className={styles.brief} data-bots-brief="" lang={brief.language}>
			<div>
				<h3>{t.title}</h3>
				<p className={styles.quiet}>{timeIn(brief.at, brief)}</p>
			</div>
			{stopped === undefined ? null : (
				<>
					<p>{t.allStopped(timeIn(stopped.at, brief))}</p>
					<Lines
						more={stopped.more}
						rows={stopped.jobs.map(({ title, project, place, session, stopping }) => {
							const said = line(title, stopping === true ? t.stopping : "", project);
							if (session === null) return said;
							return (
								<InboxLink key={session} place={place} session={session}>
									{said}
								</InboxLink>
							);
						})}
						t={t}
						title={t.stoppedJobs}
					/>
				</>
			)}
			<Lines
				more={more.needs}
				rows={needs.map(({ title, project, state, place, session, request }) => {
					const said = title === "" ? t.unnamed : line(title, t.state[state], project);
					if (session === null && request === null) return said;
					return (
						<InboxLink
							key={request ?? session}
							place={place}
							session={session ?? undefined}
							{...(request !== null && { request })}
						>
							{said}
						</InboxLink>
					);
				})}
				t={t}
				title={t.needs}
			/>
			<Lines more={more.done} rows={done.map((job) => line(job.title, "", job.project))} t={t} title={t.done} />
			<Lines
				more={more.working}
				rows={working.map((job) => line(job.title, job.stopping === true ? t.stopping : "", job.project))}
				t={t}
				title={t.working}
			/>
			<Lines
				more={more.held}
				rows={held.map((one) => (
					<>
						{one.url.startsWith("https://") ? (
							<a href={one.url} rel="noreferrer" target="_blank">
								{t.change(one)}
							</a>
						) : (
							t.change(one)
						)}
						<span className={styles.quiet}> · {one.project}</span>
					</>
				))}
				t={t}
				title={t.held}
			/>
		</article>
	);
}

function Lines({
	title,
	rows,
	more,
	t,
}: {
	readonly title: string;
	readonly rows: readonly ReactNode[];
	readonly more: number;
	readonly t: ReturnType<typeof wordsIn>;
}) {
	const id = useId();
	if (rows.length === 0) return null;
	return (
		<section aria-labelledby={id}>
			<h4 id={id}>{title}</h4>
			<ul>
				{rows.map((row, at) => (
					// biome-ignore lint/suspicious/noArrayIndexKey: a brief never changes, and two lines may say the same
					<li key={at}>{row}</li>
				))}
				{more === 0 ? null : <li>{t.more(more)}</li>}
			</ul>
		</section>
	);
}
