import Foundation

enum FeedFilter: String, CaseIterable, Identifiable {
    case all, sessions, slack, agents

    var id: String { rawValue }
    var title: String {
        switch self {
        case .all: "All"
        case .sessions: "Sessions"
        case .slack: "Slack"
        case .agents: "Agents"
        }
    }
}

enum FeedRoute: Hashable {
    case session(String)
    case agent(String)
    case slack(team: String, channel: String)
}

enum FeedItem: Identifiable {
    case session(SessionMeta)
    case slack(SlackConversation)
    case agent(AgentInfo, chat: SessionMeta?)

    var id: FeedRoute {
        switch self {
        case .session(let session): .session(session.id)
        case .slack(let conversation): .slack(team: conversation.team, channel: conversation.channel)
        case .agent(let agent, let chat): chat.map { .session($0.id) } ?? .agent(agent.id)
        }
    }

    var filter: FeedFilter {
        switch self {
        case .session: .sessions
        case .slack: .slack
        case .agent: .agents
        }
    }

    var needsAttention: Bool {
        switch self {
        case .session(let session): session.status == .needsApproval || session.status == .error
        case .slack(let conversation): conversation.mentions > 0
        case .agent(let agent, let chat): agent.asks || chat?.status == .needsApproval
        }
    }

    var pinned: Bool {
        switch self {
        case .session(let session): session.pinned
        case .slack(let conversation): conversation.favorite
        case .agent(_, let chat): chat?.pinned == true
        }
    }

    var updatedAt: Double {
        switch self {
        case .session(let session): session.updatedAt
        case .slack(let conversation): (Double(conversation.lastTs) ?? 0) * 1000
        case .agent(_, let chat): chat?.updatedAt ?? 0
        }
    }

    var title: String {
        switch self {
        case .session(let session): session.displayTitle
        case .slack(let conversation): conversation.name
        case .agent(let agent, _): agent.name
        }
    }

    func matches(_ query: String) -> Bool {
        guard !query.isEmpty else { return true }
        if title.localizedStandardContains(query) { return true }
        switch self {
        case .session(let session): return session.projectName.localizedStandardContains(query)
        case .slack(let conversation): return SlackText.plain(conversation.preview).localizedStandardContains(query)
        case .agent(let agent, _): return agent.handle.localizedStandardContains(query) || agent.about.localizedStandardContains(query)
        }
    }

    static func mostRecentFirst(_ left: Self, _ right: Self) -> Bool {
        if left.updatedAt != right.updatedAt { return left.updatedAt > right.updatedAt }
        return left.title.localizedStandardCompare(right.title) == .orderedAscending
    }
}

extension Yard {
    var homeSessions: [SessionMeta] {
        let agentChats = Set(agents.compactMap(\.chat))
        return sessions.values.filter { $0.automation == nil && !agentChats.contains($0.id) && agentOf($0) == nil }
    }

    var homeFeed: [FeedItem] {
        homeSessions.filter { !$0.archived }.map(FeedItem.session)
            + slack.inbox.map(FeedItem.slack)
            + agents.map { .agent($0, chat: $0.chat.flatMap { sessions[$0] }) }
    }
}
