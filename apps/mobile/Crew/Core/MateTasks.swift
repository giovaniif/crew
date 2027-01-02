import Foundation

struct TaskMark: Equatable, Sendable {
    let id: String
    let title: String
    let quote: String
    let from: String?
    let failed: Bool
    let asks: Bool

    init?(_ j: JSON) {
        guard let id = j["id"].string else { return nil }
        self.id = id
        title = j["title"].text
        quote = j["quote"].text
        from = j["from"].string.flatMap { $0.isEmpty ? nil : $0 }
        failed = j["failed"].bool ?? false
        asks = j["asks"].bool ?? false
    }

    var about: String { quote.isEmpty ? title : quote }
}

enum TaskState: Int, Sendable {
    case approval, connector, design, working, background, limit, line

    var needsOwner: Bool { rawValue <= TaskState.design.rawValue }

    var label: String {
        switch self {
        case .approval: "Needs approval"
        case .connector: "Needs a connector"
        case .design: "Asks for a design"
        case .working: "Working"
        case .background: "In background"
        case .limit: "Waiting for Claude’s limit"
        case .line: "Waiting in line"
        }
    }
}

struct OpenTask: Identifiable, Equatable, Sendable {
    let session: SessionMeta
    let state: TaskState

    init?(_ session: SessionMeta) {
        guard session.isTask, let state = session.taskState, state.needsOwner || !session.quiet else { return nil }
        self.session = session
        self.state = state
    }

    var id: String { session.id }
    var title: String { session.taskTitle }
    var stateText: String {
        guard state == .limit, let at = session.claudeResumeAt else { return state.label }
        return "Goes on at \(Date(timeIntervalSince1970: at / 1000).formatted(date: .omitted, time: .shortened))"
    }

    static func workingOn(_ tasks: [OpenTask]) -> String {
        tasks.count == 1 ? "Working on \(tasks[0].title)" : "Working on \(tasks.count) tasks"
    }

    static func connectors(_ tasks: [OpenTask], chat: SessionMeta?) -> [TaskConnectorAsk] {
        var asked = Set((chat?.asks ?? []).map { $0.service.lowercased() })
        return tasks.flatMap { task in
            task.session.asks.filter { asked.insert($0.service.lowercased()).inserted }.map { TaskConnectorAsk(session: task.session, ask: $0) }
        }
    }
}

struct TaskConnectorAsk: Identifiable, Equatable, Sendable {
    let session: SessionMeta
    let ask: ConnectorAsk

    var id: String { ask.requestId }
    var item: ConnectorItem { ConnectorItem(key: ask.requestId, requestId: ask.requestId, service: ask.service, reason: ask.reason) }
}

struct TaskReply: Equatable, Sendable {
    let task: TaskMark
    var sending = false
    var problem: String?
    private(set) var messageId = UUID().uuidString
    private var tried: String?

    init(_ task: TaskMark) { self.task = task }

    func trying(_ text: String, _ attachments: [Attachment]) -> TaskReply {
        var next = self
        let content = ([text] + attachments.map(\.id)).joined(separator: "\n")
        if let tried, tried != content { next.messageId = UUID().uuidString }
        next.tried = content
        next.sending = true
        next.problem = nil
        return next
    }

    func failed(_ problem: String) -> TaskReply {
        var next = self
        next.sending = false
        next.problem = problem
        return next
    }
}

extension ApprovalItem {
    init?(waiting j: JSON) {
        guard let id = j["requestId"].string, !id.isEmpty else { return nil }
        self.init(key: id, requestId: id, approvalKind: j["kind"].text, title: j["title"].text, detail: j["detail"].text)
        questions = j["questions"].list.compactMap(ApprovalQuestion.init)
        askedAt = j["at"].double
    }
}

extension SessionMeta {
    var taskState: TaskState? {
        if archived { return nil }
        if status == .needsApproval { return .approval }
        if !asks.isEmpty { return .connector }
        if needsDesign { return .design }
        if status == .running { return .working }
        if claudeResumeAt != nil { return .limit }
        if status == .queued || !pending.isEmpty { return .line }
        return background.isEmpty ? nil : .background
    }

    var taskTitle: String {
        guard let slackPlace, slackPlace.split(separator: "/", omittingEmptySubsequences: false).count > 2,
              let split = title.range(of: " · thread · "), split.lowerBound > title.startIndex else { return displayTitle }
        let topic = title[split.upperBound...].trimmingCharacters(in: .whitespaces)
        return topic.isEmpty ? displayTitle : SlackText.plain(topic)
    }
}

extension AgentInfo {
    static func bare(_ id: String) -> String { id.firstIndex(of: "~").map { String(id[id.index(after: $0)...]) } ?? id }
}

extension Yard {
    func openTasks(_ agent: AgentInfo) -> [OpenTask] {
        let mate = AgentInfo.bare(agent.id)
        return sessions.values
            .filter { $0.isTask && $0.host == agent.host && $0.agent.map(AgentInfo.bare) == mate }
            .compactMap(OpenTask.init)
            .sorted { ($0.state.rawValue, $0.session.createdAt, $0.id) < ($1.state.rawValue, $1.session.createdAt, $1.id) }
    }

    func chatOfTask(_ id: String) -> String? {
        guard let task = sessions[id], task.isTask, let chat = agentOf(task)?.chat, chat != id, sessions[chat] != nil else { return nil }
        return chat
    }

    func replyToTask(_ reply: TaskReply, text: String, attachments: [Attachment]) async -> String? {
        var msg: [String: JSON] = ["op": "task.reply", "sessionId": .string(reply.task.id), "text": .string(text), "message": .string(reply.messageId)]
        if !attachments.isEmpty { msg["attachments"] = JSON(attachments.map(\.id)) }
        let answer = await ask(.object(msg), timeout: 60)
        return answer["op"].string == "session.took" ? nil : answer["message"].string ?? "The task did not get your reply."
    }
}
