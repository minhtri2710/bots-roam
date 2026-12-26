// The door on every page: a button and a key that open a sheet with what needs the reader, what runs and what was done over
// all projects, and below it the conversation with their coordinator.
import { Button } from "@earendil-works/elanor-react";
import { type Command, GroupIcon, SheetFrame, useCommand, useMessages, useSheet } from "@earendil-works/pi-roam/v1/web";
import { TitleBarItem } from "@earendil-works/pi-roam/v1/web/chrome";
import { usePreference } from "@earendil-works/pi-roam/v1/web/preferences";
import { botsPlugin } from "../plugin.ts";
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
	const { error, jobs, requests } = useNeeds();
	// Read for the page's life, so that the sheet never opens on another coordinator first.
	const [picked, pick] = usePreference(Picked);
	const isOpen = sheet.isOpen("door");
	useCommand(OpenDoor, () => (isOpen ? sheet.close() : sheet.open("door")));
	const count = jobs.length + requests.length;
	const unread = count === 0 && error !== undefined;
	const shown = unread ? "?" : count > MOST ? `${MOST}+` : String(count);
	return (
		<>
			<TitleBarItem id={botsPlugin.id("door")}>
				<Button
					aria-label={unread ? t("buttonUnread") : count === 0 ? t("coordinator") : t("buttonNeeds", shown)}
					data-door=""
					hierarchy="tertiary"
					iconStart={<GroupIcon />}
					onClick={() => sheet.open("door")}
				>
					<span className={styles.label}>{t("coordinator")}</span>
					{count === 0 && !unread ? null : (
						<span className={styles.badge} data-door-badge="">
							{shown}
						</span>
					)}
				</Button>
			</TitleBarItem>
			{isOpen ? (
				<SheetFrame onClose={sheet.close} title={t("coordinator")}>
					<DoorSheet pick={pick} picked={picked} />
				</SheetFrame>
			) : null}
		</>
	);
}
