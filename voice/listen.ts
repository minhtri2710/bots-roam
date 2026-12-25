// The helper that turns speech to text on this Mac, compiled there at first use (./speech.ts). In a string, as a plugin's
// server code can't find other files of its folder through the public API.
export const LISTEN_SWIFT = String.raw`
// listen check <locale>              prints installed, downloading, missing or unsupported
// listen download <locale>           gets macOS's model for the locale
// listen transcribe <locale> <file>  prints the words of an audio file
import AVFoundation
import Foundation
import Speech

func fail(_ text: String) -> Never {
	FileHandle.standardError.write(Data((text + "\n").utf8))
	exit(1)
}

/// What macOS transcribes a language with: SpeechTranscriber hears better but knows fewer languages, Vietnamese not among them.
struct Listener {
	let module: any SpeechModule
	let installed: Bool
	let words: @Sendable () async throws -> String

	init?(_ asked: Locale) async {
		func isIn(_ all: [Locale], _ one: Locale) -> Bool {
			all.contains { $0.identifier(.bcp47) == one.identifier(.bcp47) }
		}
		if SpeechTranscriber.isAvailable, let locale = await SpeechTranscriber.supportedLocale(equivalentTo: asked) {
			let transcriber = SpeechTranscriber(locale: locale, preset: .transcription)
			module = transcriber
			installed = isIn(await SpeechTranscriber.installedLocales, locale)
			words = { try await transcriber.results.reduce(into: "") { $0 += String($1.text.characters) } }
		} else if let locale = await DictationTranscriber.supportedLocale(equivalentTo: asked) {
			let transcriber = DictationTranscriber(locale: locale, preset: .longDictation)
			module = transcriber
			installed = isIn(await DictationTranscriber.installedLocales, locale)
			words = { try await transcriber.results.reduce(into: "") { $0 += String($1.text.characters) } }
		} else {
			return nil
		}
	}

	func transcribe(_ path: String) async throws -> String {
		let analyzer = SpeechAnalyzer(modules: [module])
		async let text = words()
		if let end = try await analyzer.analyzeSequence(from: AVAudioFile(forReading: URL(fileURLWithPath: path))) {
			try await analyzer.finalizeAndFinish(through: end)
		} else {
			await analyzer.cancelAndFinishNow()
		}
		return try await text
	}
}

let args = CommandLine.arguments
guard args.count == (args.dropFirst().first == "transcribe" ? 4 : 3) else { fail("usage: listen check|download|transcribe") }
// Without its server nobody waits for the words, and nobody else would remove the recording.
let server = getppid()
let end = DispatchSource.makeProcessSource(identifier: server, eventMask: .exit, queue: .global())
let abandon: @Sendable () -> Void = {
	if CommandLine.arguments[1] == "transcribe" { try? FileManager.default.removeItem(atPath: CommandLine.arguments[3]) }
	exit(1)
}
end.setEventHandler(handler: abandon)
end.resume()
if server == 1 || getppid() != server { abandon() }
do {
	let listener = await Listener(Locale(identifier: args[2]))
	switch args[1] {
	case "check":
		guard let listener else {
			print("unsupported")
			break
		}
		// The inventory's own "installed" means reserved by this program, so only its "downloading" is used.
		if listener.installed {
			print("installed")
		} else {
			print(await AssetInventory.status(forModules: [listener.module]) == .downloading ? "downloading" : "missing")
		}
	case "download":
		guard let listener else { fail("macOS can't transcribe this language") }
		try await AssetInventory.assetInstallationRequest(supporting: [listener.module])?.downloadAndInstall()
	case "transcribe":
		guard let listener, listener.installed else { fail("macOS has no speech model for this language yet") }
		print(try await listener.transcribe(args[3]))
	default: fail("usage: listen check|download|transcribe")
	}
} catch {
	fail(error.localizedDescription)
}
`;
