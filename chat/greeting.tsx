// A coordinator's first line in its new chat, in the reader's language.
import { useMessages } from "@earendil-works/pi-roam/v1/web";
import type { EntryRendererProps } from "@earendil-works/pi-roam/v1/web/transcript";
import type { Greeting } from "./contract.ts";
import { messages } from "./messages.ts";

export function GreetingView({ entry }: EntryRendererProps<Greeting>) {
	const { t } = useMessages(messages);
	return <p data-bots-greeting="">{t("greeting", entry.data.name)}</p>;
}
