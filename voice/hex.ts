// Hex, a dictation program a person may have installed on this Mac. Its command transcribes a file with the model chosen
// in Hex, there on the Mac, and downloads nothing. It writes no entry to Hex's history.
export const HEX = "/Applications/Hex.app/Contents/MacOS/hex";
/** Longer than a minute of speech takes, also when Hex has to load its model first. After it macOS does it. */
export const HEX_MS = 20_000;

/** What `hex transcribe --json` heard, "" when nobody spoke; undefined for anything else it says. */
export function heardIn(printed: string): string | undefined {
	let reply: { status?: unknown; text?: unknown; code?: unknown } | null;
	try {
		reply = JSON.parse(printed);
	} catch {
		return undefined;
	}
	if (reply?.status === "transcript" && typeof reply.text === "string") return reply.text;
	return reply?.status === "error" && reply.code === "no-speech" ? "" : undefined;
}
