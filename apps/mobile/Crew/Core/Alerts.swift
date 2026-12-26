import Foundation

enum AlertDetail: String, CaseIterable, Identifiable, Sendable {
    case nothing, names, preview

    var id: String { rawValue }

    var title: String {
        switch self {
        case .nothing: "Nothing"
        case .names: "Name"
        case .preview: "Name and message"
        }
    }
}

enum AlertText {
    static func label(_ session: SessionMeta) -> String? {
        switch session.status {
        case .needsApproval:
            switch session.waitingKind {
            case "question": return "Has a question"
            case "command": return "Wants to run a command"
            case "edit": return "Wants to edit files"
            default: return "Needs your approval"
            }
        case .error: return "Stopped unexpectedly"
        default:
            if session.lastTurn == "interrupted" { return nil }
            return session.lastTurn == "failed" ? "Couldn’t finish" : "Reply ready"
        }
    }
}

struct AlertRefusal: Equatable, Sendable {
    var text: String
    var unsure = false
}

enum AlertAction: Equatable, Sendable {
    static let replyCategory = "REPLY"
    static let approvalCategory = "APPROVAL"

    case reply(String)
    case decide(Decision, request: String, seal: String)

    init?(identifier: String, text: String?, request: String?, seal: String?) {
        switch identifier {
        case "reply":
            guard let text = text?.trimmingCharacters(in: .whitespacesAndNewlines), !text.isEmpty else { return nil }
            self = .reply(text)
        case "allow", "deny":
            guard let request, let seal else { return nil }
            self = .decide(identifier == "allow" ? .allow : .deny, request: request, seal: seal)
        default: return nil
        }
    }

    var failure: String {
        switch self {
        case .reply: "Reply not sent"
        case .decide(let decision, _, _): decision == .deny ? "Not denied" : "Not allowed"
        }
    }
}
