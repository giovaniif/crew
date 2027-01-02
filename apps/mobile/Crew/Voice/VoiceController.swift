import Foundation
import Observation

@MainActor
struct VoiceTarget {
    var id: String
    var text: () -> String
    var setText: (String) -> Void
    var submit: () -> Void
}

@MainActor
@Observable
final class VoiceController {
    private(set) var dictating = false
    private(set) var mode = VoiceRules.Mode.off
    var error: String?
    private(set) var level: Float = 0
    private(set) var heard = ""

    @ObservationIgnored private let io: SpeechIO?
    @ObservationIgnored private var target: VoiceTarget?
    @ObservationIgnored private var want: Want = .none
    @ObservationIgnored private var base = ""
    @ObservationIgnored private var results: [VoiceRules.Heard] = []
    @ObservationIgnored private var from = VoiceRules.Mark()
    @ObservationIgnored private var hearing: Hearing?
    @ObservationIgnored private var closing: Hearing?
    @ObservationIgnored private var hostBroke = false
    @ObservationIgnored private var reader: HostReader?
    @ObservationIgnored private var items: [Item] = []
    @ObservationIgnored private var said = VoiceRules.Saying()
    @ObservationIgnored private var skipped: String?
    @ObservationIgnored private var speakingText = ""
    @ObservationIgnored private var silence: Task<Void, Never>?
    @ObservationIgnored private var stopCheck: Task<Void, Never>?
    @ObservationIgnored private var restarts = 0
    @ObservationIgnored private var runStarted = Date()
    @ObservationIgnored private var lastCue: String?
    @ObservationIgnored private var detachTimer: Task<Void, Never>?
    @ObservationIgnored private var recognitionAllowed = false
    @ObservationIgnored private var demoPhase: (VoiceRules.Phase, String)?

    private enum Want { case none, dictate, voice }

    private struct Hearing {
        let id: String
        var transcript = Transcript()
    }

    static let phoneVoice = -1
    static let hostVoices = 10
    private static let settled: Duration = .milliseconds(200)
    private static let unsettled: Duration = .seconds(6)
    private static let lastWords: Duration = .seconds(4)

    @ObservationIgnored var host: HostVoice?

    private var phrases: VoiceRules.Phrases { .of(host?.language ?? Locale.current.language.languageCode?.identifier ?? "en") }
    private var usesHost: Bool { host?.place != nil && !hostBroke }
    private var hostReader: Int? { usesHost && readerVoice != Self.phoneVoice ? readerVoice : nil }

    var readerVoice: Int {
        get { UserDefaults.standard.object(forKey: "voiceReader") as? Int ?? 0 }
        set { UserDefaults.standard.set(newValue, forKey: "voiceReader") }
    }

    private var usedLately: Bool {
        get { Date().timeIntervalSince1970 - UserDefaults.standard.double(forKey: "voiceUsed") < 12 * 3600 }
        set { UserDefaults.standard.set(newValue ? Date().timeIntervalSince1970 : 0, forKey: "voiceUsed") }
    }

    var voiceOn: Bool { mode.phase != .off }

    var rate: Float {
        get { Float(UserDefaults.standard.object(forKey: "voiceRate") as? Double ?? 1.0) }
        set { UserDefaults.standard.set(Double(newValue), forKey: "voiceRate") }
    }

    init(demo: Bool = false) {
        io = demo ? nil : SpeechIO()
        io?.onTranscript = { [weak self] text, final in self?.onHeard([VoiceRules.Heard(text: text, final: final)], live: false) }
        io?.onListenEnded = { [weak self] problem in self?.onListenEnded(problem) }
        io?.onSpoken = { [weak self] in self?.onSpoken() }
        io?.onInterrupted = { [weak self] in self?.turnOff() }
        io?.onLevel = { [weak self] level in
            guard let self else { return }
            self.level = self.level * 0.6 + level * 0.4
        }
    }

    func attach(_ target: VoiceTarget, items: [Item]) {
        detachTimer?.cancel()
        self.items = items
        let cueKey = VoiceRules.cue(items)?.key
        prepare()
        let carried = self.target?.id == "" && target.id != "" && mode.phase == .waiting
        if self.target?.id != target.id, !carried {
            if voiceOn || dictating { turnOff() }
            lastCue = cueKey
        }
        if carried { lastCue = nil }
        self.target = target
        if let shown = demoPhase {
            demoPhase = nil
            mode = VoiceRules.Mode(phase: shown.0, after: .listen)
            heard = shown.1
            level = 0.55
        }
    }

    func detach(_ id: String) {
        guard target?.id == id else { return }
        detachTimer?.cancel()
        let grace: Duration = id == "" && mode.phase == .waiting ? .seconds(30) : .milliseconds(400)
        detachTimer = Task { [weak self] in
            try? await Task.sleep(for: grace)
            guard let self, !Task.isCancelled, self.target?.id == id else { return }
            self.turnOff()
            self.target = nil
        }
    }

    private func prepare() {
        guard let host, io != nil else { return }
        Task { [weak self] in
            await host.refresh()
            guard let self, self.host === host, self.usedLately else { return }
            host.warm()
        }
    }

    func observe(_ items: [Item], for id: String) {
        guard target?.id == id else { return }
        self.items = items
        let phrases = phrases
        let cue = VoiceRules.cue(items, phrases)
        if cue?.key != lastCue {
            lastCue = cue?.key
            if let cue, voiceOn { ended(cue.turn, cue.cue, phrases) }
            return
        }
        readAlong(phrases)
    }

    private func ended(_ turn: String, _ cue: VoiceRules.Cue, _ phrases: VoiceRules.Phrases) {
        guard cue.kind == .answer, hostReader != nil else { dispatch(.cue(cue)); return }
        if skipped == turn { dispatch(.rest("")); return }
        let saying = VoiceRules.saying(items, phrases)
        let before = said.turn == turn ? said.text : ""
        said = saying
        let rest = VoiceRules.unsaid(saying.text, after: before, whole: true)
        dispatch(.rest(rest.isEmpty && before.isEmpty ? cue.text : rest))
    }

    private func readAlong(_ phrases: VoiceRules.Phrases) {
        guard mode.phase == .waiting || mode.phase == .speaking && mode.after == .more, hostReader != nil else { return }
        let saying = VoiceRules.saying(items, phrases)
        guard skipped != saying.turn else { return }
        let text = VoiceRules.unsaid(saying.text, after: said.turn == saying.turn ? said.text : "", whole: false)
        guard !text.isEmpty else { return }
        said = saying
        dispatch(.saying(text))
    }

    private func startsFresh() {
        said = VoiceRules.saying(items, phrases)
        skipped = nil
    }

    func toggleDictation() {
        if dictating { stopDictation(); return }
        error = nil
        Task {
            guard await ready() else { return }
            if voiceOn { dispatch(.off) }
            begin()
            want = .dictate
            dictating = true
            listen()
        }
    }

    func stopDictation() {
        if want == .dictate { want = .none }
        dictating = false
        unlisten(abort: false)
        idleSoon()
    }

    private func begin() {
        hostBroke = false
        restarts = 0
        usedLately = true
    }

    func toggleVoice() {
        error = nil
        if voiceOn { dispatch(.off); return }
        Task {
            guard await ready() else { return }
            if dictating { stopDictation() }
            begin()
            heard = ""
            startsFresh()
            if usesHost { host?.warm() }
            io?.chime()
            dispatch(.on)
        }
    }

    func stopSpeaking() {
        skipped = said.turn
        dispatch(.stop)
    }

    func turnOff() {
        if voiceOn { dispatch(.off) }
        if dictating { stopDictation() }
        want = .none
        silence?.cancel()
        unlisten(abort: true)
        io?.shutdown()
        level = 0
    }

    func sent() {
        heard = ""
        startsFresh()
        if voiceOn { dispatch(.sent); return }
        if want == .dictate { want = .none }
        dictating = false
        unlisten(abort: true)
        idleSoon()
    }

    func typed(_ text: String) {
        base = text
        from = VoiceRules.markEnd(results)
    }

    private func ready() async -> Bool {
        guard io != nil else { return true }
        if let problem = await SpeechIO.authorizeMicrophone() {
            error = problem
            return false
        }
        return usesHost ? true : await recognitionReady()
    }

    private func recognitionReady() async -> Bool {
        if recognitionAllowed { return true }
        if let problem = await SpeechIO.authorizeRecognition() {
            error = problem
            return false
        }
        recognitionAllowed = true
        return true
    }

    private func dispatch(_ input: VoiceRules.Input) {
        let step = VoiceRules.step(mode, input)
        mode = step.mode
        for effect in step.effects { run(effect) }
        if mode.phase == .off, !dictating { idleSoon() }
    }

    private func run(_ effect: VoiceRules.Effect) {
        switch effect {
        case .listen:
            want = .voice
            listen()
        case .unlisten:
            if want == .voice { want = .none }
            unlisten(abort: true)
            results = []
            from = VoiceRules.Mark()
        case .speak(let text):
            say(text)
        case .add(let text):
            guard let reader else { say(text); return }
            speakingText += " " + text
            reader.add(text)
        case .hush:
            speakingText = ""
            quiet()
        case .arm:
            silence?.cancel()
            let pause = hearing == nil ? VoiceRules.silence : results.allSatisfy(\.final) ? Self.settled : Self.unsettled
            silence = Task { [weak self] in
                try? await Task.sleep(for: pause)
                guard let self, !Task.isCancelled else { return }
                let hasText = !(self.target?.text().trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ?? true)
                self.dispatch(.silence(hasText: hasText))
            }
        case .disarm:
            silence?.cancel()
            silence = nil
        case .send:
            target?.submit()
        }
    }

    func sample() {
        guard !voiceOn, !dictating else { return }
        say(phrases.sample)
    }

    private func quiet() {
        reader?.hush()
        reader = nil
        io?.hush()
    }

    private func say(_ text: String) {
        quiet()
        speakingText = text
        guard let io else {
            Task { [weak self] in
                try? await Task.sleep(for: .seconds(1))
                self?.dispatch(.spoken)
            }
            return
        }
        guard let host, let voice = hostReader, (try? io.startReading()) != nil else {
            io.speak(text, rate: rate, language: host?.language)
            return
        }
        let reader = HostReader(
            host: host, voice: voice, speed: Double(rate),
            play: { [weak self] in self?.io?.read($0) },
            caughtUp: { [weak self] in self?.io?.caughtUp($0) },
            failed: { [weak self] in self?.readHere($0) }
        )
        self.reader = reader
        reader.add(text)
    }

    private func readHere(_ unread: String) {
        reader = nil
        speakingText = unread
        io?.speak(unread, rate: rate, language: host?.language)
    }

    private func onSpoken() {
        reader?.hush()
        reader = nil
        dispatch(.spoken)
        idleSoon()
    }

    private func listen() {
        guard let io, !io.isListening else { return }
        base = target?.text() ?? ""
        results = []
        from = VoiceRules.Mark()
        runStarted = Date()
        if let old = closing { host?.cancel(old.id); closing = nil }
        do {
            if usesHost, let host, let id = host.listen({ [weak self] in self?.hostHeard($0) }) {
                hearing = Hearing(id: id)
                try io.startStreaming { [weak host] in host?.audio(id, $0) }
            } else {
                try io.startListening(language: host?.language)
            }
        } catch {
            fail((error as? VoiceProblem)?.message ?? "Voice input could not start.")
        }
    }

    private func unlisten(abort: Bool) {
        io?.stopStreaming()
        io?.stopListening(abort: abort)
        if abort, let closing { host?.cancel(closing.id) }
        if abort { closing = nil }
        guard let current = hearing else { return }
        hearing = nil
        if abort { host?.cancel(current.id); return }
        closing = current
        host?.finish(current.id)
        Task { [weak self] in
            try? await Task.sleep(for: Self.lastWords)
            guard let self, self.closing?.id == current.id else { return }
            self.closing = nil
            self.host?.cancel(current.id)
        }
    }

    private func hostHeard(_ msg: JSON) {
        let id = msg["id"].text
        let current = hearing?.id == id
        guard current || closing?.id == id else { return }
        switch msg["kind"].text {
        case "error":
            if current { hearWithoutHost() } else { closing = nil }
        case "done":
            if current {
                hearing = nil
                io?.stopStreaming()
                onListenEnded(nil)
            } else { closing = nil }
        default:
            var heard = (current ? hearing : closing)?.transcript ?? Transcript()
            guard heard.hear(msg) else { return }
            if current { hearing?.transcript = heard } else { closing?.transcript = heard }
            onHeard(heard.results, live: true)
        }
    }

    private func hearWithoutHost() {
        hearing = nil
        hostBroke = true
        io?.stopStreaming()
        Task { [weak self] in
            guard let self else { return }
            guard await self.recognitionReady() else {
                self.fail(self.error ?? "Voice input could not start.")
                return
            }
            if self.want != .none { self.listen() }
        }
    }

    private func fail(_ problem: String) {
        error = problem
        if want == .voice { dispatch(.failed) }
        want = .none
        dictating = false
        unlisten(abort: true)
        idleSoon()
    }

    private func idleSoon() {
        Task { [weak self] in
            try? await Task.sleep(for: .milliseconds(300))
            guard let self, self.mode.phase == .off, !self.dictating else { return }
            self.io?.idle()
            self.level = 0
        }
    }

    private func onHeard(_ list: [VoiceRules.Heard], live: Bool) {
        results = list
        let settled = list.allSatisfy(\.final)
        let spoken = VoiceRules.heardText(list, from: from)
        guard !spoken.isEmpty else { return }
        if want == .voice, mode.phase == .speaking {
            if VoiceRules.isEcho(spoken, speaking: speakingText) {
                if !live || settled { from = VoiceRules.markEnd(list) }
                return
            }
            if VoiceRules.isStopWord(spoken) {
                stopWord(after: settled ? .zero : .milliseconds(900))
                return
            }
            if live, !settled, !spoken.contains(where: \.isWhitespace) { return }
            base = target?.text() ?? ""
            skipped = said.turn
            dispatch(.heard)
        } else if want == .voice {
            guard mode.phase == .listening else { return }
            dispatch(.heard)
        }
        if want == .voice { heard = spoken }
        target?.setText(VoiceRules.joinDictation(base, spoken))
    }

    private func stopWord(after wait: Duration) {
        stopCheck?.cancel()
        let mark = VoiceRules.markEnd(results)
        stopCheck = Task { [weak self] in
            try? await Task.sleep(for: wait)
            guard let self, !Task.isCancelled, VoiceRules.markEnd(self.results) == mark, self.mode.phase == .speaking else { return }
            self.from = mark
            self.stopSpeaking()
        }
    }

    private func onListenEnded(_ problem: String?) {
        if let problem { fail(problem); return }
        guard want != .none else {
            dictating = false
            idleSoon()
            return
        }
        restarts = Date().timeIntervalSince(runStarted) < 1.5 ? restarts + 1 : 0
        if restarts > 5 { fail("Voice input keeps stopping. Try again."); return }
        Task { [weak self] in
            try? await Task.sleep(for: .milliseconds(200))
            guard let self, self.want != .none else { return }
            if self.want == .voice, self.mode.phase != .listening, self.mode.phase != .speaking { return }
            self.listen()
        }
    }

    func demo(_ phase: VoiceRules.Phase, heard: String) {
        demoPhase = (phase, heard)
    }
}
