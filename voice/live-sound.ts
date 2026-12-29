// The microphone and the loudspeaker of the live mode. What is read plays through the page, as a browser can only take its
// own page's sound out of what the microphone hears.
import { PIECE_MS } from "./live-mode.ts";
import { RATE } from "./wav.ts";

export type LiveSound = {
	/** Opens the microphone; `onLost`: it was taken away. */
	readonly open: (onPiece: (sound: Float32Array) => void, onLost: () => void) => Promise<void>;
	readonly play: (sound: Uint8Array) => Promise<void>;
	/** How loud what plays is now, from 0 to 1. */
	readonly playing: () => number;
	/** How loud the microphone is now, from 0 to 1. */
	readonly hearing: () => number;
	readonly quiet: () => void;
	readonly close: () => void;
};

const loudness = (sound: Float32Array) =>
	Math.sqrt(sound.reduce((sum, sample) => sum + sample * sample, 0) / sound.length);

/** Makes pieces of a tenth of a second at `RATE` of sound that comes at `rate`. */
export function piecesOf(rate: number, onPiece: (sound: Float32Array) => void): (heard: Float32Array) => void {
	const size = (RATE * PIECE_MS) / 1_000;
	let piece = new Float32Array(size);
	let [at, sum, count, due] = [0, 0, 0, 0];
	return (heard) => {
		for (const sample of heard) {
			sum += sample;
			count++;
			due += RATE;
			if (due < rate) continue;
			due -= rate;
			piece[at++] = sum / count;
			[sum, count] = [0, 0];
			if (at < size) continue;
			onPiece(piece);
			[piece, at] = [new Float32Array(size), 0];
		}
	};
}

/** To be called in a press: browsers let a page sound only from there. */
export function liveSound(): LiveSound {
	const context = new AudioContext();
	// Closed before the browser let it sound, it refuses.
	context.resume().catch(() => {});
	const meter = context.createAnalyser();
	meter.fftSize = 2_048;
	meter.connect(context.destination);
	const samples = new Float32Array(meter.fftSize);
	let stream: MediaStream | undefined;
	let closed = false;
	let heard = 0;
	let now: { readonly source: AudioBufferSourceNode; readonly done: () => void } | undefined;
	const quiet = () => {
		const had = now;
		now = undefined;
		had?.source.stop();
		had?.done();
	};
	const close = () => {
		if (closed) return;
		closed = true;
		quiet();
		for (const track of stream?.getTracks() ?? []) track.stop();
		void context.close();
	};
	return {
		open: async (onPiece, onLost) => {
			stream = await navigator.mediaDevices.getUserMedia({
				audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true },
			});
			if (closed) {
				for (const track of stream.getTracks()) track.stop();
				return;
			}
			for (const track of stream.getTracks()) track.addEventListener("ended", onLost, { once: true });
			// An AudioWorklet would need a script of its own, which Pi's page takes from Pi's folder alone.
			const node = context.createScriptProcessor(2_048, 1, 1);
			const hear = piecesOf(context.sampleRate, onPiece);
			node.onaudioprocess = ({ inputBuffer }) => {
				if (closed) return;
				const sound = inputBuffer.getChannelData(0);
				heard = loudness(sound);
				hear(sound);
			};
			// It runs only on its way to the loudspeaker, and gives silence.
			node.connect(context.destination);
			context.createMediaStreamSource(stream).connect(node);
		},
		play: async (sound) => {
			const buffer = await context.decodeAudioData(new Uint8Array(sound).buffer);
			if (closed) return;
			quiet();
			await new Promise<void>((done) => {
				const source = context.createBufferSource();
				source.buffer = buffer;
				source.connect(meter);
				source.addEventListener("ended", () => {
					if (now?.source === source) now = undefined;
					done();
				});
				now = { source, done };
				source.start();
			});
		},
		playing: () => {
			if (now === undefined) return 0;
			meter.getFloatTimeDomainData(samples);
			return loudness(samples);
		},
		hearing: () => (closed ? 0 : heard),
		quiet,
		close,
	};
}
