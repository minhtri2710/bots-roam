// The one sound format a recording is sent in: mono at 16 kHz in 8-bit mu-law, made by the page and checked by the server.
// Half the size of plain samples, so that the longest recording fits one message of the page's link (1 MiB).
export const RATE = 16_000;
export const RECORDING_SECONDS = 60;
const HEAD = 44;
export const RECORDING_BYTES = HEAD + RECORDING_SECONDS * RATE;

const TEXTS = [
	[0, "RIFF"],
	[8, "WAVEfmt "],
	[36, "data"],
] as const;
/** The head's numbers besides the two lengths, by offset and size. */
const NUMBERS = [
	[16, 4, 16],
	[20, 2, 7],
	[22, 2, 1],
	[24, 4, RATE],
	[28, 4, RATE],
	[32, 2, 1],
	[34, 2, 8],
] as const;

/** G.711's code of a sample from -1 to 1: a sign, how large it is as a power of two, and four digits of it. */
function muLaw(sample: number): number {
	const size = Math.min(32_635, Math.round(Math.abs(sample) * 0x7fff)) + 132;
	const power = Math.floor(Math.log2(size)) - 7;
	return ~((sample < 0 ? 0x80 : 0) | (power << 4) | ((size >> (power + 3)) & 0x0f)) & 0xff;
}

export function wavOf(samples: Float32Array): Uint8Array<ArrayBuffer> {
	const kept = samples.subarray(0, RECORDING_SECONDS * RATE);
	const bytes = new Uint8Array(HEAD + kept.length);
	const view = new DataView(bytes.buffer);
	for (const [at, text] of TEXTS) bytes.set(new TextEncoder().encode(text), at);
	for (const [at, size, value] of NUMBERS)
		size === 2 ? view.setUint16(at, value, true) : view.setUint32(at, value, true);
	view.setUint32(4, bytes.length - 8, true);
	view.setUint32(40, bytes.length - HEAD, true);
	kept.forEach((sample, at) => {
		bytes[HEAD + at] = muLaw(sample);
	});
	return bytes;
}

/** What `wavOf` made, as plain 16-bit samples: Hex reads no mu-law. */
export function plainWav(recording: Uint8Array): Uint8Array<ArrayBuffer> {
	const codes = recording.subarray(HEAD);
	const bytes = new Uint8Array(HEAD + codes.length * 2);
	bytes.set(recording.subarray(0, HEAD));
	const view = new DataView(bytes.buffer);
	for (const [at, value] of [
		[20, 1],
		[32, 2],
		[34, 16],
	] as const)
		view.setUint16(at, value, true);
	view.setUint32(4, bytes.length - 8, true);
	view.setUint32(28, RATE * 2, true);
	view.setUint32(40, codes.length * 2, true);
	codes.forEach((code, at) => {
		const kept = ~code & 0xff;
		const size = ((((kept & 0x0f) << 3) + 132) << ((kept >> 4) & 7)) - 132;
		view.setInt16(HEAD + at * 2, kept & 0x80 ? -size : size, true);
	});
	return bytes;
}

/** Whether these bytes are exactly what `wavOf` makes: nothing else reaches macOS's audio code. */
export function isWav(bytes: Uint8Array): boolean {
	if (bytes.length < HEAD || bytes.length > RECORDING_BYTES) return false;
	const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
	return (
		TEXTS.every(([at, text]) => new TextDecoder().decode(bytes.subarray(at, at + text.length)) === text) &&
		NUMBERS.every(
			([at, size, value]) => (size === 2 ? view.getUint16(at, true) : view.getUint32(at, true)) === value,
		) &&
		view.getUint32(4, true) === bytes.length - 8 &&
		view.getUint32(40, true) === bytes.length - HEAD
	);
}
