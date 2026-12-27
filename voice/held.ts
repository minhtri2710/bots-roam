// The voice of the machine Pi runs on, as the page holds it.
import { useHeld } from "@earendil-works/pi-roam/v1/web";
import { Voice } from "./contract.ts";

const HEX = ["hex"] as const;

export function useVoice() {
	const hold = useHeld(Voice, {}, HEX);
	return hold.kind === "ready" ? hold.held : undefined;
}
export type VoiceHeld = NonNullable<ReturnType<typeof useVoice>>;
