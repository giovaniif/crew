import Foundation

enum RowState: String, Sendable {
    case working, approval, connector, unread, answered, failed, queued, idle, offline

    var needsOwner: Bool { self == .approval || self == .connector }

    var mood: MateMood {
        switch self {
        case .working: .working
        case .approval, .connector: .waiting
        case .queued: .thinking
        case .failed, .offline: .blocked
        case .answered, .unread: .done
        case .idle: .idle
        }
    }

    var label: String {
        switch self {
        case .working: "Working"
        case .approval: "Needs you"
        case .connector: "Needs a connector"
        case .unread: "Unread"
        case .answered: "Answered"
        case .failed: "Failed"
        case .queued: "Queued"
        case .idle: "Idle"
        case .offline: "Offline"
        }
    }

    var matePhrase: String {
        switch self {
        case .working: "Working…"
        case .approval, .connector: "Waiting for you"
        default: label
        }
    }
}

extension SessionMeta {
    private var unseen: Bool { seenAt.map { (turnEndedAt ?? 0) > $0 } ?? (lastTurn == "failed") }

    func rowState(online: Bool) -> RowState {
        guard online else { return .offline }
        switch status {
        case .running: return .working
        case .needsApproval: return .approval
        case .queued: return .queued
        case .idle, .error: break
        }
        if !background.isEmpty { return .working }
        if !asks.isEmpty { return .connector }
        if unread { return .unread }
        if status == .error { return .failed }
        guard unseen else { return .idle }
        switch lastTurn {
        case "completed": return .answered
        case "failed": return .failed
        default: return .idle
        }
    }
}

extension AgentInfo {
    func rowState(chat: SessionMeta?, tasks: [OpenTask], online: Bool) -> RowState {
        guard online else { return .offline }
        if asks || chat?.needsYou != nil || tasks.contains(where: \.state.needsOwner) { return .approval }
        let own = chat?.rowState(online: true) ?? .idle
        return own == .idle && !tasks.isEmpty ? .working : own
    }
}

extension Yard {
    func rowState(_ agent: AgentInfo) -> RowState {
        agent.rowState(chat: agent.chat.flatMap { sessions[$0] }, tasks: openTasks(agent), online: isAttached(agent.host))
    }

    func rowState(_ session: SessionMeta) -> RowState { session.rowState(online: isAttached(session.host)) }
}
