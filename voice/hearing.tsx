// Who turns speech into text, in the settings of any place: one choice for the whole Pi, for its Admins.
import { ErrorLine, PickRow, RowNote, useAction, useHeld, useMessages } from "@earendil-works/pi-roam/v1/web";
import { useCallback, useEffect, useState } from "react";
import { Voice } from "./contract.ts";
import { messages } from "./messages.ts";

const NOTHING = [] as const;
type Now = { readonly hex: boolean; readonly found: boolean; readonly mayChange: boolean };

export function HearingRow() {
	const { t } = useMessages(messages);
	const hold = useHeld(Voice, {}, NOTHING);
	const held = hold.kind === "ready" ? hold.held : undefined;
	const action = useAction(held);
	const { overlap } = action;
	const [now, setNow] = useState<Now>();
	const look = useCallback(async () => {
		const result = await overlap((ctx) => held!.plain.hearing({}, ctx));
		if (result.kind === "done") setNow(result.value);
	}, [held, overlap]);
	useEffect(() => {
		if (held !== undefined) void look();
	}, [held, look]);
	if (held === undefined || now === undefined) return null;
	const pick = async (value: string) => {
		if ((await action.run((ctx) => held.plain.setHearing({ hex: value === "hex" }, ctx))).kind === "done")
			await look();
	};
	return (
		<>
			<PickRow
				description={now.mayChange ? t("hearingLine") : `${t("hearingLine")} ${t("adminOnly")}`}
				label={t("hearing")}
				options={(["macos", "hex"] as const).map((value) => ({ value, label: t(value) }))}
				value={now.hex ? "hex" : "macos"}
				{...(now.mayChange && { onPick: (value: string) => void pick(value) })}
			/>
			{now.hex && !now.found ? <RowNote>{t("hexMissing")}</RowNote> : null}
			{action.error === undefined ? null : <ErrorLine text={action.error} />}
		</>
	);
}
