import Foundation
import Observation

struct Outgoing: Identifiable, Equatable, Sendable {
    enum State: Equatable, Sendable { case waiting, sent(Int), taken, failed }
    let id: String
    let text: String
    let attachments: [Attachment]
    var after: Int?
    var state: State

    init(id: String = UUID().uuidString, text: String, attachments: [Attachment], after: Int?, state: State) {
        self.id = id
        self.text = text
        self.attachments = attachments
        self.after = after
        self.state = state
    }

    init?(saved: JSON) {
        guard let id = saved["id"].string else { return nil }
        self.init(id: id, text: saved["text"].text, attachments: saved["attachments"].list.compactMap(Attachment.init), after: saved["after"].int,
                  state: saved["waiting"].bool == true ? .waiting : .failed)
    }

    var saving: JSON? {
        guard state != .taken else { return nil }
        return ["id": .string(id), "text": .string(text), "attachments": .array(attachments.map(\.json)), "after": after.map { .number(Double($0)) } ?? .null, "waiting": .bool(state == .waiting)]
    }

    func isPart(of message: String, files: Set<String> = []) -> Bool {
        if text.isEmpty { return !attachments.isEmpty && attachments.allSatisfy { files.contains($0.id) } }
        return "\n\n\(message)\n\n".contains("\n\n\(text)\n\n")
    }
}

@MainActor
@Observable
final class Conversation {
    static let pageTurns = 8
    static let version: Double = 1

    var state = ThreadState() { didSet { version &+= 1 } }
    var loadingEarlier = false
    var outgoing: [Outgoing] = [] { didSet { version &+= 1 } }
    @ObservationIgnored var asking = false
    @ObservationIgnored var epoch: String?
    @ObservationIgnored var turns = Conversation.pageTurns
    @ObservationIgnored var readAt: Double = 0
    @ObservationIgnored private(set) var saved = 0
    @ObservationIgnored private var version = 0
    @ObservationIgnored private var built: (version: Int, keepTiming: Bool, rows: [ThreadRow])?

    var loaded: Bool { state.next != nil }

    init() {}

    init?(cached: JSON) {
        guard cached["version"].double == Self.version, let epoch = cached["epoch"].string, let start = cached["start"].int else { return nil }
        self.epoch = epoch
        readAt = cached["readAt"].double ?? 0
        state.history(cached["events"].list, start: start)
        state.pause()
        saved = version
    }

    func rows(keepTiming: Bool) -> [ThreadRow] {
        let items = state.items
        if let built, built.version == version, built.keepTiming == keepTiming { return built.rows }
        let rows = ThreadRow.build(items, compactWork: true, keepTiming: keepTiming)
        built = (version, keepTiming, rows)
        return rows
    }

    func forSaving() -> JSON? {
        guard let epoch, loaded, saved != version else { return nil }
        saved = version
        return [
            "version": .number(Self.version), "epoch": .string(epoch), "readAt": .number(readAt),
            "start": .number(Double(state.start)), "events": .array(state.log),
        ]
    }

    func add(_ text: String, _ attachments: [Attachment], connection: Int?, id: String = UUID().uuidString) -> Outgoing {
        let message = Outgoing(id: id, text: text, attachments: attachments, after: state.next, state: connection.map(Outgoing.State.sent) ?? .waiting)
        outgoing.append(message)
        return message
    }

    func replacePage(_ events: [JSON], start: Int) {
        let known = state.next == nil ? nil : Self.said(state.log.dropFirst(max(0, start - state.start)))
        state.history(events, start: start)
        guard !outgoing.isEmpty else { return }
        var fresh = Self.said(events[...])
        if let known {
            for (text, count) in known { fresh[text, default: 0] -= count }
        } else {
            fresh = events.last { $0["type"].string == "user_message" && $0["task"].isNull }.map { [$0["text"].text: 1] } ?? [:]
        }
        for (text, count) in fresh where count > 0 {
            for _ in 0..<count { drop(text) { _ in true } }
        }
        for i in outgoing.indices { outgoing[i].after = state.next }
    }

    private static func said(_ events: ArraySlice<JSON>) -> [String: Int] {
        Dictionary(events.filter { $0["type"].string == "user_message" && $0["task"].isNull }.map { ($0["text"].text, 1) }, uniquingKeysWith: +)
    }

    func arrived(_ message: JSON, seq: Int) {
        guard message["task"].isNull else { return }
        drop(message["text"].text, files: Set(message["attachments"].list.compactMap { $0["id"].string })) { $0.after.map { $0 <= seq } ?? true }
    }

    func queued(_ message: PendingMessage) { drop(message.text, files: Set(message.attachments.map(\.id))) { _ in true } }

    private func drop(_ text: String, files: Set<String> = [], where fits: (Outgoing) -> Bool) {
        guard !outgoing.isEmpty else { return }
        let text = text.trimmingCharacters(in: .whitespacesAndNewlines)
        if let i = outgoing.firstIndex(where: { $0.state != .waiting && !$0.text.isEmpty && $0.text == text && fits($0) }) {
            outgoing.remove(at: i)
        } else if outgoing.contains(where: { $0.state != .waiting && $0.isPart(of: text, files: files) && fits($0) }) {
            outgoing.removeAll { $0.state != .waiting && $0.isPart(of: text, files: files) && fits($0) }
        }
    }

    func took(_ id: String) {
        if let i = outgoing.firstIndex(where: { $0.id == id }) { outgoing[i].state = .taken }
    }

    func dropTaken() {
        if outgoing.contains(where: { $0.state == .taken }) { outgoing.removeAll { $0.state == .taken } }
    }

    func fail(_ id: String) -> Bool {
        guard let i = outgoing.firstIndex(where: { $0.id == id }) else { return false }
        outgoing[i].state = .failed
        return true
    }

    func failSent(before connection: Int = .max) {
        for i in outgoing.indices {
            if case .sent(let on) = outgoing[i].state, on < connection { outgoing[i].state = .failed }
        }
    }

    func releaseApprovals() {
        let released = ThreadReducer.releaseApprovals(state.items)
        if released != state.items { state.items = released }
    }
}
