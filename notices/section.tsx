// The notices' part of the settings: this browser on or off, the person's own devices, and what leaves this machine.
// Adapted in part from Alerts by Jan Bureš, MIT: THIRD_PARTY_NOTICES.md.
import { announce, Button, Notice, Stack } from "@earendil-works/elanor-react";
import { type Context, invalid } from "@earendil-works/pi-roam/v1";
import {
	ConfirmPopover,
	ErrorLine,
	type Held,
	NotAvailable,
	RowHeading,
	RowList,
	RowNote,
	SwitchRow,
	useAction,
	useHeld,
	useMessages,
	ValueRow,
} from "@earendil-works/pi-roam/v1/web";
import { useCallback, useEffect, useRef, useState } from "react";
import type { Settings } from "../contract.ts";
import { markOf, type Support, subscribe, subscription, support } from "./browser.ts";
import { type Device, MyNotices } from "./contract.ts";
import { messages } from "./messages.ts";
import styles from "./section.module.css";

const READ = ["devices", "details", "every"] as const;
type Mine = Held<typeof MyNotices, typeof READ>;
/** This browser, once it was looked at: whether it can, and its subscription's mark if it has one. */
type Here = { readonly can: Support; readonly mark: string | undefined };

const hour = (value: number) => `${String(value).padStart(2, "0")}:00`;

export function NoticeSettings({ looks }: { readonly looks: Settings["looks"] }) {
	const { t } = useMessages(messages);
	const hold = useHeld(MyNotices, {}, READ);
	const { quietFrom, quietTo, wakesPerDay } = looks;
	return (
		<section aria-label={t("notices")} data-notices="">
			<RowHeading>{t("notices")}</RowHeading>
			<RowNote>{t("what")}</RowNote>
			<RowNote>{t("limits", wakesPerDay, hour(quietFrom), hour(quietTo))}</RowNote>
			{hold.kind === "ready" ? <Loaded mine={hold.held} /> : null}
			{hold.kind === "failed" ? <ErrorLine text={hold.error} /> : null}
			{hold.kind === "unavailable" ? <NotAvailable /> : null}
			<RowNote>{t("leaves")}</RowNote>
		</section>
	);
}

function Loaded({ mine }: { readonly mine: Mine }) {
	const { t } = useMessages(messages);
	const [here, setHere] = useState<Here>();
	const look = useCallback(async () => {
		const own = await subscription().catch(() => undefined);
		setHere({ can: support(), mark: own && (await markOf(own)) });
	}, []);
	useEffect(() => {
		void look();
		// Back from the browser's own settings, where the permission may have changed.
		const again = () => void look();
		window.addEventListener("focus", again);
		return () => window.removeEventListener("focus", again);
	}, [look]);
	const details = useAction(mine);
	const every = useAction(mine);
	const { devices } = mine.data;
	const own = here?.mark === undefined ? undefined : devices.find(({ mark }) => mark === here.mark);
	return (
		<>
			<ThisDevice here={here} look={look} mine={mine} own={own} />
			<RowList>
				<SwitchRow
					checked={mine.data.every}
					description={t("everyLine")}
					disabled={every.pending}
					label={t("every")}
					onChange={(on) => void every.run((ctx) => mine.plain.tellEvery({ every: on }, ctx))}
				/>
				<SwitchRow
					checked={mine.data.details}
					description={t("detailsLine")}
					disabled={details.pending}
					label={t("details")}
					onChange={(on) => void details.run((ctx) => mine.plain.showDetails({ details: on }, ctx))}
				/>
			</RowList>
			<ErrorLine text={every.error ?? details.error} />
			<Devices look={look} mine={mine} own={own} />
		</>
	);
}

type OwnProps = { readonly own: Device | undefined; readonly mine: Mine; readonly look: () => Promise<void> };

function ThisDevice({ here, own, mine, look }: OwnProps & { readonly here: Here | undefined }) {
	const { t } = useMessages(messages);
	const action = useAction(mine);
	if (here === undefined) return <RowNote>{t("checking")}</RowNote>;
	if (here.can !== "yes")
		return (
			<Notice.Root data-notices-why={here.can} semantic="warning">
				<Notice.Icon />
				<Notice.Title>{t(here.can)}</Notice.Title>
			</Notice.Root>
		);
	const turnOn = () =>
		action.run(async (ctx) => {
			// First in the press: a browser asks only while it lasts.
			const permission = await Notification.requestPermission();
			if (permission !== "granted") {
				await look();
				if (permission === "denied") return;
				throw invalid("args", "bots: no permission", { message: messages.message("dismissed") });
			}
			await mine.plain.add(await signUp(await mine.plain.key({}, ctx)), ctx);
			await look();
		});
	return (
		<>
			<RowList>
				<ValueRow
					control={
						own === undefined ? (
							<Button data-notices-on="" onClick={() => void turnOn()} pending={action.pending}>
								{t("turnOn")}
							</Button>
						) : undefined
					}
					description={own === undefined ? t("off") : t("on")}
					label={t("thisDevice")}
				/>
			</RowList>
			<ErrorLine text={action.error} />
		</>
	);
}

/** A browser's own words, such as "AbortError: push service error", say little. */
async function signUp(key: string) {
	try {
		return await subscribe(key);
	} catch (error) {
		throw invalid("args", `bots: the browser did not subscribe: ${String(error)}`, {
			message: messages.message("subscribeFailed"),
		});
	}
}

function Devices({ own, mine, look }: OwnProps) {
	const { t } = useMessages(messages);
	const heading = useRef<HTMLDivElement>(null);
	const [gone, setGone] = useState(false);
	const { devices } = mine.data;
	const remove = async (row: Device, ctx: Context) => {
		await mine.plain.remove({ device: row.device }, ctx);
		if (row === own) {
			await (await subscription())?.unsubscribe();
			await look();
		}
		// The row goes, and the focus with it.
		heading.current?.focus();
		if (heading.current !== null) announce(t("removeWhat"), heading.current);
	};
	return (
		<>
			<div ref={heading} tabIndex={-1}>
				<RowHeading>{t("devices")}</RowHeading>
			</div>
			<RowNote>{devices.length === 0 ? t("noDevices") : t("devicesLine")}</RowNote>
			<ul className={styles.devices}>
				{devices.map((row) => (
					<DeviceRow
						isHere={row === own}
						key={row.device}
						mine={mine}
						onGone={() => setGone(true)}
						remove={(ctx) => remove(row, ctx)}
						row={row}
					/>
				))}
			</ul>
			{gone ? <RowNote>{t("gone")}</RowNote> : null}
		</>
	);
}

function DeviceRow({
	row,
	isHere,
	mine,
	remove,
	onGone,
}: {
	readonly row: Device;
	readonly isHere: boolean;
	readonly mine: Mine;
	readonly remove: (ctx: Context) => Promise<void>;
	readonly onGone: () => void;
}) {
	const { t } = useMessages(messages);
	const action = useAction(mine);
	const [said, setSaid] = useState<string>();
	const name = row.name === "" ? t("aBrowser") : row.name;
	const test = async () => {
		setSaid(undefined);
		const result = await action.run((ctx) => mine.plain.test({ device: row.device }, ctx));
		if (result.kind !== "done") return;
		// Its row goes with it, so the list says why.
		if (result.value.kind === "gone") return onGone();
		setSaid(result.value.kind === "sent" ? t("sent") : t("failed", result.value.why));
	};
	const facts = [...(isHere ? [t("here")] : []), t("added", row.addedAt)].join(" · ");
	const problem = row.problem === "" ? undefined : t("lastFailed", row.problem);
	return (
		<li className={styles.device} data-notices-device={row.device}>
			<div className={styles.words}>
				<div>{name}</div>
				<output>{action.error ?? said ?? problem ?? facts}</output>
			</div>
			<Stack align="center" direction="row" gap="xxSmall">
				<Button
					aria-label={t("testTo", name)}
					data-notices-test=""
					hierarchy="secondary"
					onClick={() => void test()}
					pending={action.pending}
				>
					{t("test")}
				</Button>
				<ConfirmPopover
					act={t("remove")}
					data={{ "data-notices-ask": "" }}
					onConfirm={remove}
					text={t("removeWhat")}
					title={t("removeAsk", name)}
					trigger={
						<Button aria-label={t("removeName", name)} data-notices-remove="" hierarchy="tertiary">
							{t("remove")}
						</Button>
					}
				/>
			</Stack>
		</li>
	);
}
