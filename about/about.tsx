// What coordinators know of the person who looks, for the door's sheet.
import { ErrorLine, useHeld, useMessages } from "@earendil-works/pi-roam/v1/web";
import { MemoryPart } from "../view/memory.tsx";
import { messages } from "../view/messages.ts";
import { AboutMe } from "./contract.ts";

const READ = ["memory"] as const;

export function AboutPart() {
	const { t } = useMessages(messages);
	const hold = useHeld(AboutMe, {}, READ);
	if (hold.kind === "failed") return <ErrorLine text={hold.error} />;
	if (hold.kind !== "ready") return null;
	const { held } = hold;
	return (
		<MemoryPart
			held={{ ...held, can: { read: held.plain, edit: held.plain } }}
			line={t("aboutLine")}
			of="reader"
			title={t("about")}
		/>
	);
}
