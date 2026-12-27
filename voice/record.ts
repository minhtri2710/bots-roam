// A recording by the page's microphone. The browser turns its own format into the one the server takes (./wav.ts).
import { RATE, wavOf } from "./wav.ts";

export type Recording = {
	/** Once it has stopped, also by itself: the microphone was taken away. */
	readonly ended: Promise<void>;
	/** Ends it: what was said, as a WAV. */
	readonly end: () => Promise<Uint8Array>;
	/** Ends it and drops what was said. */
	readonly discard: () => void;
};

/** Browsers give pages a microphone over https and on localhost only. */
export const hasMicrophone = () => isSecureContext && navigator.mediaDevices !== undefined;

export async function record(): Promise<Recording> {
	const stream = await navigator.mediaDevices.getUserMedia({
		audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true },
	});
	const release = () => {
		for (const track of stream.getTracks()) track.stop();
	};
	try {
		const recorder = new MediaRecorder(stream);
		const parts: Blob[] = [];
		recorder.addEventListener("dataavailable", ({ data }) => parts.push(data));
		const ended = new Promise<void>((resolve) => {
			recorder.addEventListener("stop", () => resolve(), { once: true });
		});
		recorder.start();
		const stop = () => {
			// It has stopped by itself when the microphone was taken away.
			if (recorder.state !== "inactive") recorder.stop();
			release();
		};
		return {
			ended,
			discard: stop,
			end: async () => {
				stop();
				await ended;
				const bytes = await new Blob(parts, { type: recorder.mimeType }).arrayBuffer();
				if (bytes.byteLength === 0) return wavOf(new Float32Array());
				// Decoding also brings it to the context's rate.
				const sound = await new OfflineAudioContext(1, 1, RATE).decodeAudioData(bytes);
				return wavOf(sound.getChannelData(0));
			},
		};
	} catch (error) {
		release();
		throw error;
	}
}
