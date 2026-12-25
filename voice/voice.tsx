// The microphone and the voice in the door's sheet. Not here yet.
import type { SessionId } from "@earendil-works/pi-roam/v1";

/** `onText`: puts a transcript into the composer's draft, which only the person sends. */
export type VoiceProps = { readonly session: SessionId; readonly onText: (text: string) => void };

export function VoicePart(_props: VoiceProps) {
	return null;
}
