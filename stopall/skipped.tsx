// One line below a schedule's prompt that was skipped, since one that comes only once is gone for good.
import { useMessages } from "@earendil-works/pi-roam/v1/web";
import view from "../view/view.module.css";
import { messages } from "./messages.ts";

export function SkippedView() {
	const { t } = useMessages(messages);
	return (
		<p className={view.quiet} data-bots-skipped="">
			{t("skipped")}
		</p>
	);
}
