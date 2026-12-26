import Foundation
import Observation

struct Outgoing: Identifiable, Equatable, Sendable {
    enum State: Equatable, Sendable { case waiting, sent(Int), failed }
    let id: String
    let text: String
    let attachments: [Attachment]
    let after: Int
    var state: State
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
        outgoing = cached["outgoing"].list.map {
            Outgoing(id: UUID().uuidString, text: $0["text"].text, attachments: [], after: $0["after"].int ?? 0, state: .failed)
        }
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
            "outgoing": .array(outgoing.filter { !$0.text.isEmpty }.map { ["text": .string($0.text), "after": .number(Double($0.after))] }),
        ]
    }

    func add(_ text: String, _ attachments: [Attachment], connection: Int?) {
        outgoing.append(Outgoing(id: UUID().uuidString, text: text, attachments: attachments, after: state.next ?? 0,
                                 state: connection.map(Outgoing.State.sent) ?? .waiting))
    }

    func arrived(_ text: String, seq: Int) {
        guard !outgoing.isEmpty else { return }
        let text = text.trimmingCharacters(in: .whitespacesAndNewlines)
        if let i = outgoing.firstIndex(where: { $0.after <= seq && $0.text == text }) { outgoing.remove(at: i) }
    }

    func queued(_ text: String) {
        let text = text.trimmingCharacters(in: .whitespacesAndNewlines)
        if let i = outgoing.firstIndex(where: { $0.text == text && $0.state != .waiting }) { outgoing.remove(at: i) }
    }

    func failSent(before connection: Int = .max) {
        for i in outgoing.indices {
            if case .sent(let on) = outgoing[i].state, on < connection { outgoing[i].state = .failed }
        }
    }
}
