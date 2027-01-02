import Foundation
import Observation

struct VoiceStatus: Equatable {
    struct Live: Equatable {
        var installed: Bool
        var languages: [String]
        var sizeMb: Int
        var progress: Double?
        var error: String?
    }

    var language: String
    var live: Live?

    init?(_ reply: JSON) {
        let voice = reply["voice"]
        guard voice.object != nil else { return nil }
        language = voice["language"].string ?? "auto"
        let live = voice["live"]
        guard live.object != nil else { return }
        let total = live["download"]["total"].double ?? 0
        self.live = Live(
            installed: live["installed"].bool ?? false,
            languages: live["languages"].list.compactMap(\.string),
            sizeMb: live["sizeMb"].int ?? 0,
            progress: live["download"].object == nil ? nil : total > 0 ? (live["download"]["received"].double ?? 0) / total : 0,
            error: live["error"].string
        )
    }

    var covered: Bool { language == "auto" || live?.languages.contains(language) == true }
    var hears: Bool { live?.installed == true && live?.progress == nil && covered }
}

@MainActor
@Observable
final class HostVoice {
    struct Place: Equatable {
        var host: String
        var language: String
    }

    private(set) var status: VoiceStatus?
    private(set) var place: Place?
    @ObservationIgnored var send: (JSON) -> Void = { _ in }
    @ObservationIgnored var ask: (JSON) async -> JSON = { _ in .null }
    @ObservationIgnored var others: () -> [String] = { [] }
    @ObservationIgnored private var lines: [String: (host: String, heard: (JSON) -> Void)] = [:]
    @ObservationIgnored private var checked: Date?
    @ObservationIgnored private var downloading = false
    private var lastLanguage: String?

    var language: String? {
        let known = place?.language ?? status?.language ?? lastLanguage
        return known == "auto" ? nil : known
    }

    func refresh(force: Bool = false) async {
        if !force, let checked, Date.now.timeIntervalSince(checked) < 60 { return }
        checked = .now
        var found: Place?
        for host in ["local"] + others() {
            let answer = VoiceStatus(await ask(Self.at(host, ["op": "voice.status"])))
            if host == "local" { downloading = answer?.live?.progress != nil }
            guard let answer else { continue }
            if host == "local" || answer.hears { status = answer }
            guard answer.hears else { continue }
            found = Place(host: host, language: answer.language)
            break
        }
        place = found
        if found == nil { checked = nil }
    }

    func download() async {
        _ = await ask(["op": "voice.model.get", "model": "live"])
        await watch()
    }

    func watch(every pause: Duration = .seconds(1.5)) async {
        repeat {
            await refresh(force: true)
            guard downloading else { return }
            try? await Task.sleep(for: pause)
        } while !Task.isCancelled
    }

    private static func at(_ host: String, _ message: [String: JSON]) -> JSON {
        .object(host == "local" ? message : message.merging(["host": .string(host)]) { $1 })
    }

    private func post(_ op: String, _ id: String, _ more: [String: JSON] = [:]) {
        guard let host = lines[id]?.host else { return }
        send(Self.at(host, more.merging(["op": .string(op), "id": .string(id)]) { $1 }))
    }

    private func begin(_ op: String, _ more: [String: JSON] = [:], _ heard: @escaping (JSON) -> Void) -> String? {
        guard let place else { return nil }
        let id = UUID().uuidString.lowercased()
        lines[id] = (place.host, heard)
        post(op, id, more)
        return id
    }

    private func close(_ op: String, _ id: String) {
        post(op, id)
        lines[id] = nil
    }

    func warm() {
        guard let place else { return }
        send(Self.at(place.host, ["op": "voice.live.warm", "speak": true]))
    }

    func listen(_ heard: @escaping (JSON) -> Void) -> String? { begin("voice.live.start", [:], heard) }
    func audio(_ id: String, _ data: String) { post("voice.live.audio", id, ["data": .string(data)]) }
    func finish(_ id: String) { post("voice.live.stop", id) }
    func cancel(_ id: String) { close("voice.live.cancel", id) }

    func speak(_ text: String, voice: Int, speed: Double, _ said: @escaping (JSON) -> Void) -> String? {
        let language = language ?? Locale.current.language.languageCode?.identifier ?? "en"
        return begin("voice.speak", ["text": .string(text), "language": .string(language), "voice": .number(Double(voice)), "speed": .number(speed)], said)
    }

    func unspeak(_ id: String) { close("voice.speak.cancel", id) }

    func take(_ msg: JSON) -> Bool {
        guard ["voice.live", "voice.audio"].contains(msg["op"].text) else { return false }
        let id = msg["id"].text
        let line = lines[id]
        if ["done", "spoken", "error"].contains(msg["kind"].text) { lines[id] = nil }
        line?.heard(msg)
        return true
    }

    func lost(host: String? = nil) {
        for (id, line) in lines where host == nil || line.host == host {
            _ = take(["op": "voice.live", "id": .string(id), "kind": "error", "message": "The connection to the host dropped."])
        }
        if host == nil || place?.host == host {
            lastLanguage = place?.language ?? status?.language ?? lastLanguage
            place = nil
            status = nil
            checked = nil
        }
    }
}

struct Transcript {
    private var segments: [Int: VoiceRules.Heard] = [:]

    mutating func hear(_ msg: JSON) -> Bool {
        let kind = msg["kind"].text
        guard kind == "partial" || kind == "final", let segment = msg["segment"].int else { return false }
        segments[segment] = VoiceRules.Heard(text: msg["text"].text, final: kind == "final")
        return true
    }

    var results: [VoiceRules.Heard] { segments.sorted { $0.key < $1.key }.map(\.value) }
}

struct Downsampler {
    static let rate = 16_000.0
    private let step: Double
    private var kept: [Float] = []
    private var at = 0.0

    init(from rate: Double) { step = rate / Self.rate }

    mutating func push(_ samples: UnsafeBufferPointer<Float>) -> [Float] {
        kept.append(contentsOf: samples)
        var out: [Float] = []
        out.reserveCapacity(Int(Double(kept.count) / step) + 1)
        while at + max(1, step) <= Double(kept.count) {
            let first = Int(at)
            let last = max(first + 1, Int(at + step))
            var sum: Float = 0
            for i in first..<last { sum += kept[i] }
            out.append(sum / Float(last - first))
            at += step
        }
        let used = min(kept.count, Int(at))
        kept.removeFirst(used)
        at -= Double(used)
        return out
    }
}

enum Pcm {
    static func encode(_ samples: [Float]) -> String {
        var data = Data(capacity: samples.count * 2)
        for sample in samples {
            let value = Int16((max(-1, min(1, sample)) * 32_767).rounded())
            withUnsafeBytes(of: value.littleEndian) { data.append(contentsOf: $0) }
        }
        return data.base64EncodedString()
    }

    static func decode(_ text: String) -> [Float] {
        guard let data = Data(base64Encoded: text) else { return [] }
        let bytes = [UInt8](data)
        return stride(from: 0, to: bytes.count - 1, by: 2).map { i in
            Float(Int16(bitPattern: UInt16(bytes[i]) | UInt16(bytes[i + 1]) << 8)) / 32_768
        }
    }
}

@MainActor
final class HostReader {
    private struct Line {
        let key: Int
        let text: String
        var id: String?
    }

    private let host: HostVoice
    private let voice: Int
    private let speed: Double
    private let play: ([Float]) -> Void
    private let caughtUp: (Bool) -> Void
    private let failed: (String) -> Void
    private var lines: [Line] = []
    private var made = 0
    private var over = false
    private var silence: Task<Void, Never>?

    init(host: HostVoice, voice: Int, speed: Double, play: @escaping ([Float]) -> Void, caughtUp: @escaping (Bool) -> Void, failed: @escaping (String) -> Void) {
        self.host = host
        self.voice = voice
        self.speed = speed
        self.play = play
        self.caughtUp = caughtUp
        self.failed = failed
    }

    func add(_ text: String) {
        guard !over else { return }
        caughtUp(false)
        let chunks = VoiceRules.readingChunks(text, opening: made == 0)
        let first = made
        for chunk in chunks {
            lines.append(Line(key: made, text: chunk))
            made += 1
        }
        for key in first..<made {
            let id = host.speak(lines.first { $0.key == key }?.text ?? "", voice: voice, speed: speed) { [weak self] in self?.said(key, $0) }
            guard let id else { return fail() }
            if let i = lines.firstIndex(where: { $0.key == key }) { lines[i].id = id }
        }
        if lines.isEmpty { caughtUp(true) } else { watch() }
    }

    func hush() {
        over = true
        silence?.cancel()
        for line in lines { if let id = line.id { host.unspeak(id) } }
        lines = []
    }

    private func watch() {
        silence?.cancel()
        silence = Task { [weak self] in
            try? await Task.sleep(for: .seconds(8))
            guard !Task.isCancelled else { return }
            self?.fail()
        }
    }

    private func fail() {
        guard !over else { return }
        let unread = lines.map(\.text).joined(separator: " ")
        hush()
        failed(unread)
    }

    private func said(_ key: Int, _ msg: JSON) {
        guard !over else { return }
        switch msg["kind"].text {
        case "audio":
            watch()
            play(Pcm.decode(msg["data"].text))
        case "spoken":
            lines.removeAll { $0.key == key }
            guard lines.isEmpty else { return }
            silence?.cancel()
            caughtUp(true)
        default:
            fail()
        }
    }
}
