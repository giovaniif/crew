import AVFoundation
import Speech

@MainActor
final class SpeechIO: NSObject, AVSpeechSynthesizerDelegate {
    var onTranscript: ((String, Bool) -> Void)?
    var onListenEnded: ((String?) -> Void)?
    var onSpoken: (() -> Void)?
    var onInterrupted: (() -> Void)?
    var onLevel: ((Float) -> Void)?

    private let engine = AVAudioEngine()
    private let player = AVAudioPlayerNode()
    private let writer = AVSpeechSynthesizer()
    private let fallback = AVSpeechSynthesizer()
    private let tap = TapBox()
    private var engineOn = false
    private var task: SFSpeechRecognitionTask?
    private var request: SFSpeechAudioBufferRecognitionRequest?
    private var listenGen = 0
    private var speechGen = 0
    private var scheduled = 0
    private var played = 0
    private var written = false
    private var speaking = false
    private var observers: [NSObjectProtocol] = []
    let playFormat = AVAudioFormat(commonFormat: .pcmFormatFloat32, sampleRate: 24_000, channels: 1, interleaved: false)!

    var isListening: Bool { task != nil || tap.stream != nil }
    var isSpeaking: Bool { speaking }

    override init() {
        super.init()
        fallback.delegate = self
        engine.attach(player)
        tap.onLevel = { [weak self] level in
            DispatchQueue.main.async { MainActor.assumeIsolated { self?.onLevel?(level) } }
        }
        let center = NotificationCenter.default
        observers.append(center.addObserver(forName: AVAudioSession.interruptionNotification, object: nil, queue: .main) { [weak self] note in
            guard let raw = note.userInfo?[AVAudioSessionInterruptionTypeKey] as? UInt, raw == AVAudioSession.InterruptionType.began.rawValue else { return }
            MainActor.assumeIsolated { self?.onInterrupted?() }
        })
        observers.append(center.addObserver(forName: .AVAudioEngineConfigurationChange, object: engine, queue: .main) { [weak self] _ in
            MainActor.assumeIsolated { self?.reconfigure() }
        })
    }

    static func authorizeRecognition() async -> String? {
        let speech = await withCheckedContinuation { (c: CheckedContinuation<SFSpeechRecognizerAuthorizationStatus, Never>) in
            SFSpeechRecognizer.requestAuthorization { c.resume(returning: $0) }
        }
        guard speech == .authorized else {
            return "Speech Recognition is off for Crew. Turn it on in Settings › Privacy & Security › Speech Recognition."
        }
        return nil
    }

    static func authorizeMicrophone() async -> String? {
        let mic = await withCheckedContinuation { (c: CheckedContinuation<Bool, Never>) in
            AVAudioApplication.requestRecordPermission { c.resume(returning: $0) }
        }
        guard mic else { return "The microphone is off for Crew. Turn it on in Settings › Privacy & Security › Microphone." }
        return nil
    }

    private func startEngine() throws {
        guard !engineOn else { return }
        let session = AVAudioSession.sharedInstance()
        try session.setCategory(.playAndRecord, mode: .default, options: [.defaultToSpeaker, .allowBluetoothHFP])
        try session.setActive(true)
        if !engine.inputNode.isVoiceProcessingEnabled { try? engine.inputNode.setVoiceProcessingEnabled(true) }
        let input = engine.inputNode
        let format = input.outputFormat(forBus: 0)
        guard format.sampleRate > 0, format.channelCount > 0 else { throw VoiceProblem("No microphone was found.") }
        input.removeTap(onBus: 0)
        let box = tap
        input.installTap(onBus: 0, bufferSize: 1024, format: format) { buffer, _ in box.feed(buffer) }
        engine.connect(player, to: engine.mainMixerNode, format: playFormat)
        engine.prepare()
        do { try engine.start() } catch {
            input.removeTap(onBus: 0)
            try? session.setActive(false, options: .notifyOthersOnDeactivation)
            throw error
        }
        engineOn = true
    }

    private func stopEngine() {
        guard engineOn else { return }
        engine.inputNode.removeTap(onBus: 0)
        player.stop()
        engine.stop()
        engineOn = false
        try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
    }

    private func reconfigure() {
        guard engineOn else { return }
        engineOn = false
        engine.inputNode.removeTap(onBus: 0)
        let wasListening = task != nil
        if speaking { hush(); onSpoken?() }
        do { try startEngine() } catch {
            let streaming = tap.stream != nil
            tap.stream = nil
            if streaming { onListenEnded?("The microphone stopped.") } else { endRun(gen: listenGen, problem: "The microphone stopped.") }
            return
        }
        if wasListening { endRun(gen: listenGen, problem: nil) }
    }

    func idle() {
        if !isListening, !speaking { stopEngine() }
    }

    func startStreaming(_ send: @escaping (String) -> Void) throws {
        try startEngine()
        tap.stream = MicStream { data in DispatchQueue.main.async { send(data) } }
    }

    func stopStreaming() { tap.stream = nil }

    nonisolated static func locale(for language: String?, preferred: [String] = Locale.preferredLanguages, supported: [String]) -> Locale {
        guard let language, Locale.current.language.languageCode?.identifier != language else { return .current }
        func speaks(_ id: String) -> Bool { Locale(identifier: id).language.languageCode?.identifier == language }
        if let mine = preferred.first(where: speaks) { return Locale(identifier: mine) }
        let common = ["pt": "pt-BR", "en": "en-US", "es": "es-ES", "fr": "fr-FR", "de": "de-DE", "zh": "zh-CN", "ar": "ar-SA"][language]
        let known = supported.filter(speaks).sorted()
        return Locale(identifier: known.first { $0.replacingOccurrences(of: "_", with: "-") == common } ?? known.first ?? language)
    }

    func startListening(language: String?) throws {
        let locale = Self.locale(for: language, supported: SFSpeechRecognizer.supportedLocales().map(\.identifier))
        guard task == nil else { return }
        guard let recognizer = SFSpeechRecognizer(locale: locale) ?? SFSpeechRecognizer(locale: Locale(identifier: "en-US")) else {
            throw VoiceProblem("Speech recognition doesn't support your language.")
        }
        guard recognizer.isAvailable else { throw VoiceProblem("Speech recognition isn't available right now. Check your connection.") }
        try startEngine()
        let request = SFSpeechAudioBufferRecognitionRequest()
        request.shouldReportPartialResults = true
        request.addsPunctuation = true
        request.taskHint = .dictation
        if recognizer.supportsOnDeviceRecognition { request.requiresOnDeviceRecognition = true }
        listenGen += 1
        let gen = listenGen
        self.request = request
        tap.request = request
        task = recognizer.recognitionTask(with: request) { [weak self] result, error in
            let text = result?.bestTranscription.formattedString
            let final = result?.isFinal ?? false
            let code = (error as NSError?).map { ($0.domain, $0.code, $0.localizedDescription) }
            DispatchQueue.main.async {
                MainActor.assumeIsolated { self?.recognized(gen: gen, text: text, final: final, error: code) }
            }
        }
    }

    private func recognized(gen: Int, text: String?, final: Bool, error: (String, Int, String)?) {
        guard gen == listenGen else { return }
        if let text, !text.isEmpty { onTranscript?(text, final) }
        if final { endRun(gen: gen, problem: nil); return }
        if let error { endRun(gen: gen, problem: Self.problem(error)) }
    }

    private func endRun(gen: Int, problem: String?) {
        guard gen == listenGen, task != nil else { return }
        listenGen += 1
        tap.request = nil
        request?.endAudio()
        task?.cancel()
        task = nil
        request = nil
        onListenEnded?(problem)
    }

    func stopListening(abort: Bool) {
        guard task != nil else { return }
        if abort {
            listenGen += 1
            tap.request = nil
            task?.cancel()
            task = nil
            request = nil
            return
        }
        tap.request = nil
        request?.endAudio()
        let gen = listenGen
        Task { [weak self] in
            try? await Task.sleep(for: .seconds(1.5))
            guard let self, self.listenGen == gen else { return }
            self.endRun(gen: gen, problem: nil)
        }
    }

    nonisolated static func problem(_ error: (String, Int, String)) -> String? {
        let (domain, code, text) = error
        if domain == "kAFAssistantErrorDomain" {
            switch code {
            case 203, 216, 301, 1101, 1107, 1110: return nil
            case 1700: return "Speech Recognition is off for Crew. Turn it on in Settings."
            default: break
            }
        }
        if domain == NSURLErrorDomain { return "Speech recognition needs a network connection." }
        if domain == "kLSRErrorDomain", code == 301 { return nil }
        return "Voice input stopped: \(text)"
    }

    func speak(_ text: String, rate: Float, language: String?) {
        hush()
        speechGen += 1
        let gen = speechGen
        speaking = true
        let utterance = Self.utterance(text, rate: rate, language: language)
        do { try startEngine() } catch {
            fallback.speak(utterance)
            return
        }
        scheduled = 0
        played = 0
        written = false
        let convert = SpeechConverter(to: playFormat)
        writer.write(utterance) { [weak self] buffer in
            guard let pcm = buffer as? AVAudioPCMBuffer else { return }
            let out = pcm.frameLength == 0 ? nil : convert.run(pcm)
            let done = pcm.frameLength == 0
            DispatchQueue.main.async {
                MainActor.assumeIsolated { self?.wrote(gen: gen, out, done: done) }
            }
        }
        Task { [weak self] in
            try? await Task.sleep(for: .seconds(4))
            guard let self, self.speechGen == gen, self.scheduled == 0, !self.written else { return }
            self.writer.stopSpeaking(at: .immediate)
            self.fallback.speak(Self.utterance(text, rate: rate, language: language))
        }
    }

    private static func utterance(_ text: String, rate: Float, language: String?) -> AVSpeechUtterance {
        let u = AVSpeechUtterance(string: text)
        u.voice = voice(for: language)
        u.rate = min(AVSpeechUtteranceMaximumSpeechRate, max(AVSpeechUtteranceMinimumSpeechRate, AVSpeechUtteranceDefaultSpeechRate * rate))
        return u
    }

    private static func voice(for language: String?) -> AVSpeechSynthesisVoice? {
        let voices = AVSpeechSynthesisVoice.speechVoices()
        let wanted = locale(for: language, supported: voices.map(\.language)).identifier.replacingOccurrences(of: "_", with: "-")
        let code = wanted.prefix(2)
        let near = voices.filter { $0.language.hasPrefix(code) && !$0.voiceTraits.contains(.isNoveltyVoice) }
        let best = near.max { a, b in
            (a.quality.rawValue, a.language == wanted ? 1 : 0) < (b.quality.rawValue, b.language == wanted ? 1 : 0)
        }
        guard let best, best.quality != .default else { return AVSpeechSynthesisVoice(language: wanted) ?? best }
        return best
    }

    func chime() {
        do { try startEngine() } catch { return }
        let rate = playFormat.sampleRate
        let samples = (0..<Int(rate * 0.25)).map { i -> Float in
            [(660.0, 0.0), (880.0, 0.09)].reduce(0) { sum, tone in
                let t = Double(i) / rate - tone.1
                guard t >= 0, t < 0.15 else { return sum }
                return sum + Float(sin(2 * .pi * tone.0 * t) * 0.08 * min(1, t / 0.015) * exp(-t * 30))
            }
        }
        guard let buffer = buffer(samples) else { return }
        player.scheduleBuffer(buffer)
        player.play()
    }

    private func buffer(_ samples: [Float]) -> AVAudioPCMBuffer? {
        guard !samples.isEmpty, let buffer = AVAudioPCMBuffer(pcmFormat: playFormat, frameCapacity: AVAudioFrameCount(samples.count)) else { return nil }
        buffer.frameLength = AVAudioFrameCount(samples.count)
        samples.withUnsafeBufferPointer { from in
            if let base = from.baseAddress { buffer.floatChannelData?[0].update(from: base, count: samples.count) }
        }
        return buffer
    }

    func startReading() throws {
        hush()
        try startEngine()
        speechGen += 1
        speaking = true
        scheduled = 0
        played = 0
        written = false
    }

    func read(_ samples: [Float]) {
        guard speaking, let buffer = buffer(samples) else { return }
        schedule(buffer, gen: speechGen)
    }

    func caughtUp(_ done: Bool) {
        written = done
        if done { finishIfPlayed(speechGen) }
    }

    private func wrote(gen: Int, _ buffer: AVAudioPCMBuffer?, done: Bool) {
        guard gen == speechGen, speaking else { return }
        if done {
            written = true
            Task { [weak self] in
                try? await Task.sleep(for: .milliseconds(400))
                self?.finishIfPlayed(gen)
            }
            return
        }
        written = false
        guard let buffer else { return }
        schedule(buffer, gen: gen)
    }

    private func schedule(_ buffer: AVAudioPCMBuffer, gen: Int) {
        guard engineOn else { return }
        scheduled += 1
        player.scheduleBuffer(buffer, completionCallbackType: .dataPlayedBack) { [weak self] _ in
            DispatchQueue.main.async {
                MainActor.assumeIsolated {
                    guard let self, self.speechGen == gen else { return }
                    self.played += 1
                    self.finishIfPlayed(gen)
                }
            }
        }
        if !player.isPlaying { player.play() }
    }

    private func finishIfPlayed(_ gen: Int) {
        guard gen == speechGen, speaking, written, played >= scheduled else { return }
        speaking = false
        onSpoken?()
    }

    func hush() {
        speechGen += 1
        speaking = false
        writer.stopSpeaking(at: .immediate)
        fallback.stopSpeaking(at: .immediate)
        if engineOn { player.stop() }
    }

    func shutdown() {
        stopStreaming()
        stopListening(abort: true)
        hush()
        stopEngine()
    }

    nonisolated func speechSynthesizer(_ synthesizer: AVSpeechSynthesizer, didFinish utterance: AVSpeechUtterance) {
        DispatchQueue.main.async {
            MainActor.assumeIsolated {
                guard self.speaking else { return }
                self.speaking = false
                self.onSpoken?()
            }
        }
    }
}

struct VoiceProblem: Error {
    let message: String
    init(_ message: String) { self.message = message }
}

private final class MicStream: @unchecked Sendable {
    private let send: (String) -> Void
    private var rate = 0.0
    private var down = Downsampler(from: Downsampler.rate)

    init(_ send: @escaping (String) -> Void) { self.send = send }

    func feed(_ buffer: AVAudioPCMBuffer) {
        guard let data = buffer.floatChannelData?[0], buffer.frameLength > 0 else { return }
        if rate != buffer.format.sampleRate {
            rate = buffer.format.sampleRate
            down = Downsampler(from: rate)
        }
        let samples = down.push(UnsafeBufferPointer(start: data, count: Int(buffer.frameLength)))
        if !samples.isEmpty { send(Pcm.encode(samples)) }
    }
}

private final class TapBox: @unchecked Sendable {
    private let lock = NSLock()
    private var _request: SFSpeechAudioBufferRecognitionRequest?
    private var _stream: MicStream?
    private var count = 0
    var onLevel: ((Float) -> Void)?

    var request: SFSpeechAudioBufferRecognitionRequest? {
        get { lock.lock(); defer { lock.unlock() }; return _request }
        set { lock.lock(); _request = newValue; lock.unlock() }
    }

    var stream: MicStream? {
        get { lock.lock(); defer { lock.unlock() }; return _stream }
        set { lock.lock(); _stream = newValue; lock.unlock() }
    }

    func feed(_ buffer: AVAudioPCMBuffer) {
        request?.append(buffer)
        stream?.feed(buffer)
        count += 1
        guard count % 3 == 0, let data = buffer.floatChannelData?[0], buffer.frameLength > 0 else { return }
        let n = Int(buffer.frameLength)
        var sum: Float = 0
        for i in stride(from: 0, to: n, by: 2) { sum += data[i] * data[i] }
        let rms = sqrt(sum / Float(max(1, n / 2)))
        let db = 20 * log10(max(rms, 0.000_01))
        onLevel?(min(1, max(0, (db + 55) / 45)))
    }
}

final class SpeechConverter: @unchecked Sendable {
    private let target: AVAudioFormat
    private var converter: AVAudioConverter?
    private var source: AVAudioFormat?

    init(to target: AVAudioFormat) { self.target = target }

    func run(_ input: AVAudioPCMBuffer) -> AVAudioPCMBuffer? {
        if source != input.format {
            source = input.format
            converter = AVAudioConverter(from: input.format, to: target)
        }
        guard let converter else { return nil }
        let ratio = target.sampleRate / input.format.sampleRate
        let capacity = AVAudioFrameCount(Double(input.frameLength) * ratio + 1024)
        guard let output = AVAudioPCMBuffer(pcmFormat: target, frameCapacity: capacity) else { return nil }
        var given = false
        var error: NSError?
        converter.convert(to: output, error: &error) { _, status in
            if given { status.pointee = .noDataNow; return nil }
            given = true
            status.pointee = .haveData
            return input
        }
        return error == nil && output.frameLength > 0 ? output : nil
    }
}
