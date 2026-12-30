// The door on every page: a button and a key that open a sheet with what needs the reader, what runs and what was done over
// all projects, and below it the conversation with their coordinator.
import { Button } from "@earendil-works/elanor-react";
import {
	type Command,
	GroupIcon,
	SheetFrame,
	useCommand,
	useMessages,
	usePageSlot,
	useSheet,
} from "@earendil-works/pi-roam/v1/web";
import { TitleBarItem } from "@earendil-works/pi-roam/v1/web/chrome";
import { usePreference } from "@earendil-works/pi-roam/v1/web/preferences";
import { useEffect, useState } from "react";
import { FaceCounts, RailShown } from "../chat/shown.ts";
import { botsPlugin } from "../plugin.ts";
import { ReminderNotice } from "../remind/remind.tsx";
import { useNeeds } from "../view/needs.tsx";
import { WaitingSessions } from "../view/waiting.tsx";
import { Picked } from "./contract.ts";
import styles from "./door.module.css";
import { messages } from "./messages.ts";
import { DoorSheet } from "./sheet.tsx";

export const OpenDoor: Command = {
	id: botsPlugin.id("open-door"),
	title: messages.message("open"),
	icon: GroupIcon,
	keys: ["mod+shift+j"],
};
const MOST = 99;

export function Door() {
	return (
		<WaitingSessions>
			<DoorButton />
		</WaitingSessions>
	);
}

function DoorButton() {
	const { t } = useMessages(messages);
	const sheet = useSheet();
	const [hasRail] = usePageSlot(RailShown);
	const [faces] = usePageSlot(FaceCounts);
	const { error, jobs, requests } = useNeeds();
	// Read for the page's life, so that the sheet never opens on another coordinator first.
	const [picked, pick] = usePreference(Picked);
	const isOpen = sheet.isOpen("door");
	/** Whether the lists of a phone are unfolded. Here, as turning it makes the sheet anew. */
	const [isUnfolded, setUnfolded] = useState(false);
	useEffect(() => {
		if (!isOpen) setUnfolded(false);
	}, [isOpen]);
	useCommand(OpenDoor, () => (isOpen ? sheet.close() : sheet.open("door")));
	const count = jobs.length + requests.length;
	const isUnread = error !== undefined;
	const shown = count > MOST ? `${MOST}+` : String(count);
	const needs = isUnread ? t("buttonNeedsUnread", shown) : t("buttonNeeds", shown);
	const none = isUnread ? t("buttonUnread") : t("coordinator");
	return (
		<>
			{hasRail || faces > 0 ? null : (
				<TitleBarItem id={botsPlugin.id("door")}>
					<Button
						aria-label={count === 0 ? none : needs}
						data-door=""
						hierarchy="tertiary"
						iconStart={<GroupIcon />}
						onClick={() => sheet.open("door")}
						title={count === 0 ? none : needs}
					>
						{count === 0 && !isUnread ? null : (
							<span className={styles.badge} data-door-badge="" data-unread={isUnread ? "" : undefined}>
								{count === 0 ? "" : shown}
								{isUnread ? "?" : ""}
							</span>
						)}
					</Button>
				</TitleBarItem>
			)}
			{isOpen ? (
				<SheetFrame onClose={sheet.close} title={t("coordinator")}>
					<DoorSheet isUnfolded={isUnfolded} onUnfold={setUnfolded} pick={pick} picked={picked} />
				</SheetFrame>
			) : (
				<ReminderNotice />
			)}
		</>
	);
}
