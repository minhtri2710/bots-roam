// The helper of the live mode, compiled like ./listen.ts and running only while the mode is on: it hears and speaks at once.
// It reads frames from its input (a letter, four bytes of length, the content) and prints one JSON object a line. It
// ends when its input does, which is also what a crash of the server does to it. It writes nothing to the disk.
export const LIVE_SWIFT = String.raw`
// live <locale> <voice> <locale of the voice>
// a <16-bit mono sound, 16 kHz>   more of what the microphone hears
// n <names, one a line>           words to expect
// f                               what was said until here is over: its last text comes as "final"
// s <number, a space, text>       speak it: comes back as "sound" pieces and one "said"
// q                               stop speaking, and forget what was still to be spoken
import AVFoundation
import Foundation
import Speech

let out = NSLock()
func tell(_ what: [String: Any]) {
	guard let line = try? JSONSerialization.data(withJSONObject: what) else { return }
	out.withLock { FileHandle.standardOutput.write(line + Data([10])) }
}
func fail(_ text: String) -> Never {
	FileHandle.standardError.write(Data((text + "\n").utf8))
	exit(1)
}

let args = CommandLine.arguments
guard args.count == 4 else { fail("usage: live <locale> <voice> <locale of the voice>") }

/// Speaks into memory, one text after the other. Used on the main thread only.
final class Talker: NSObject, AVSpeechSynthesizerDelegate {
	let synthesizer = AVSpeechSynthesizer()
	let voice = AVSpeechSynthesisVoice.speechVoices().first {
		$0.name == CommandLine.arguments[2] && $0.language.replacingOccurrences(of: "-", with: "_") == CommandLine.arguments[3]
	}
	var ids: [ObjectIdentifier: Int] = [:]
	override init() {
		super.init()
		synthesizer.delegate = self
	}
	func say(_ id: Int, _ text: String) {
		let utterance = AVSpeechUtterance(string: text)
		utterance.voice = voice
		ids[ObjectIdentifier(utterance)] = id
		synthesizer.write(utterance) { buffer in
			guard let sound = buffer as? AVAudioPCMBuffer, sound.frameLength > 0 else { return }
			let count = Int(sound.frameLength)
			var samples = [Int16](repeating: 0, count: count)
			if let whole = sound.int16ChannelData {
				for i in 0..<count { samples[i] = whole[0][i] }
			} else if let parts = sound.floatChannelData {
				for i in 0..<count { samples[i] = Int16(max(-1, min(1, parts[0][i])) * 32767) }
			} else {
				return
			}
			let bytes = samples.withUnsafeBytes { Data($0) }
			tell(["kind": "sound", "id": id, "rate": sound.format.sampleRate, "data": bytes.base64EncodedString()])
		}
	}
	func over(_ utterance: AVSpeechUtterance) {
		if let id = ids.removeValue(forKey: ObjectIdentifier(utterance)) { tell(["kind": "said", "id": id]) }
	}
	func speechSynthesizer(_ synthesizer: AVSpeechSynthesizer, didFinish utterance: AVSpeechUtterance) { over(utterance) }
	func speechSynthesizer(_ synthesizer: AVSpeechSynthesizer, didCancel utterance: AVSpeechUtterance) { over(utterance) }
}
let talker = Talker()

enum Asked: Sendable {
	case sound(Data)
	case names([String])
	case final
	case closed
	case quiet
}
let (asked, ask) = AsyncStream<Asked>.makeStream()

func read(_ count: Int) -> Data? {
	var all = Data()
	while all.count < count {
		guard let more = try? FileHandle.standardInput.read(upToCount: count - all.count), !more.isEmpty else { return nil }
		all.append(more)
	}
	return all
}
Thread.detachNewThread {
	while let head = read(5) {
		let length = head.dropFirst().reversed().reduce(0) { $0 << 8 | Int($1) }
		guard length <= 1 << 20, let content = length == 0 ? Data() : read(length) else { exit(1) }
		let text = String(decoding: content, as: UTF8.self)
		switch head[0] {
		case UInt8(ascii: "a"): ask.yield(.sound(content))
		case UInt8(ascii: "n"): ask.yield(.names(text.split(separator: "\n").map(String.init)))
		case UInt8(ascii: "f"): ask.yield(.final)
		case UInt8(ascii: "s"):
			let parts = text.split(separator: " ", maxSplits: 1)
			if parts.count == 2, let id = Int(parts[0]) { DispatchQueue.main.async { talker.say(id, String(parts[1])) } }
		case UInt8(ascii: "q"): DispatchQueue.main.async { _ = talker.synthesizer.stopSpeaking(at: .immediate) }
		default: exit(1)
		}
	}
	exit(0)
}

Task {
	do {
		guard let locale = await DictationTranscriber.supportedLocale(equivalentTo: Locale(identifier: args[1])) else {
			fail("macOS can't transcribe this language")
		}
		let transcriber = DictationTranscriber(
			locale: locale, contentHints: [], transcriptionOptions: [.punctuation], reportingOptions: [.volatileResults],
			attributeOptions: [])
		guard let format = await SpeechAnalyzer.bestAvailableAudioFormat(compatibleWith: [transcriber]),
			format.sampleRate == 16_000, format.commonFormat == .pcmFormatInt16
		else { fail("macOS has no speech model for this language yet") }
		let analyzer = SpeechAnalyzer(modules: [transcriber])
		try await analyzer.prepareToAnalyze(in: format)
		let (sounds, feed) = AsyncStream<AnalyzerInput>.makeStream()
		Task {
			do {
				for try await result in transcriber.results {
					tell(["kind": result.isFinal ? "text" : "part", "text": String(result.text.characters)])
				}
			} catch { fail(error.localizedDescription) }
		}
		try await analyzer.start(inputSequence: sounds)
		tell(["kind": "ready"])
		var fed = 0
		var heard = 0
		var open = 0
		func hear(_ bytes: Data) {
			let count = bytes.count / 2
			guard count > 0, let buffer = AVAudioPCMBuffer(pcmFormat: format, frameCapacity: AVAudioFrameCount(count))
			else { return }
			buffer.frameLength = AVAudioFrameCount(count)
			bytes.withUnsafeBytes { from in
				UnsafeMutableRawPointer(buffer.int16ChannelData![0]).copyMemory(from: from.baseAddress!, byteCount: count * 2)
			}
			feed.yield(AnalyzerInput(buffer: buffer))
			fed += count
		}
		for await one in asked {
			switch one {
			case .sound(let bytes): hear(bytes)
			case .names(let names):
				let context = AnalysisContext()
				context.contextualStrings[.general] = names
				try await analyzer.setContext(context)
			case .final:
				if fed > 0 {
					let through = CMTime(value: CMTimeValue(fed), timescale: 16_000)
					Task {
						do { try await analyzer.finalize(through: through) } catch { fail(error.localizedDescription) }
						ask.yield(.closed)
					}
					// It waits for sound that comes while it closes, and the microphone may have none to give.
					Task {
						for _ in 0..<50 {
							try? await Task.sleep(for: .milliseconds(100))
							ask.yield(.quiet)
						}
					}
					open += 1
				} else {
					tell(["kind": "final"])
				}
			case .closed:
				open -= 1
				tell(["kind": "final"])
			case .quiet:
				if open > 0 && heard == fed { hear(Data(count: 3_200)) }
				heard = fed
			}
		}
	} catch { fail(error.localizedDescription) }
}
RunLoop.main.run()
`;
