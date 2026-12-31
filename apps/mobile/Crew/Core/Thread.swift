import Foundation

enum ToolState: String, Sendable { case running, ok, failed }
enum Asked: String, Sendable { case waiting, denied, unanswered }

struct ToolItem: Equatable, Sendable {
    var key: String
    var itemId: String
    var toolKind: String
    var title: String
    var detail: String
    var state: ToolState
    var asked: Asked?
    var output: String?
    var clipped = false
    var doneSeq: Int?
    var agent: String?
    var parent: String?
    var ms: Double?
}

struct ApprovalQuestion: Equatable, Sendable {
    struct Option: Equatable, Sendable {
        var label: String
        var description: String
    }
    var question: String
    var header: String
    var options: [Option]
    var many: Bool
    var secret: Bool
    var other: Bool

    init?(_ j: JSON) {
        guard let question = j["question"].string else { return nil }
        self.question = question
        header = j["header"].text
        options = j["options"].list.compactMap { o in o["label"].string.map { Option(label: $0, description: o["description"].text) } }
        many = j["multiSelect"].bool ?? false
        secret = j["secret"].bool ?? false
        other = j["other"].bool ?? true
    }

    func answer(picked: Set<String>, own: String) -> String {
        let own = own.trimmingCharacters(in: .whitespacesAndNewlines)
        if !many, !own.isEmpty { return own }
        return (options.map(\.label).filter(picked.contains) + (own.isEmpty ? [] : [own])).joined(separator: ", ")
    }
}

struct ApprovalItem: Equatable, Sendable {
    var key: String
    var requestId: String
    var approvalKind: String
    var title: String
    var detail: String
    var decision: Decision?
    var questions: [ApprovalQuestion] = []
    var answers: [String: String] = [:]
    var itemId: String?
    var unanswered = false
    var sending = false
    var askedAt: Double?
    var answeredAt: Double?

    var asked: Asked? {
        guard let decision else { return unanswered ? .unanswered : .waiting }
        return decision == .deny ? .denied : nil
    }
}

struct ConnectorItem: Equatable, Sendable {
    enum Outcome: String, Sendable { case connected, skipped }
    var key: String
    var requestId: String
    var service: String
    var reason: String
    var outcome: Outcome?
}

enum Item: Equatable, Identifiable, Sendable {
    case user(key: String, text: String, attachments: [Attachment], steered: Bool)
    case assistant(key: String, itemId: String, text: String, streaming: Bool)
    case reasoning(key: String, itemId: String, text: String, streaming: Bool)
    case turn(key: String, start: Double?, end: Double?, status: String)
    case tool(ToolItem)
    case artifact(key: String, reference: ArtifactReference, pendingEdit: Int?)
    case diff(key: String, files: [ChangedFile])
    case approval(ApprovalItem)
    case error(key: String, message: String)
    case note(key: String, text: String)
    case queued(key: String, reason: String)
    case connector(ConnectorItem)
    case taskResult(key: String, task: TaskMark, text: String)
    case taskReply(key: String, task: TaskMark, text: String, attachments: [Attachment])

    var id: String {
        switch self {
        case .user(let key, _, _, _), .assistant(let key, _, _, _), .reasoning(let key, _, _, _),
             .turn(let key, _, _, _), .artifact(let key, _, _), .diff(let key, _), .error(let key, _), .note(let key, _), .queued(let key, _),
             .taskResult(let key, _, _), .taskReply(let key, _, _, _):
            return key
        case .tool(let t): return t.key
        case .approval(let a): return a.key
        case .connector(let c): return c.key
        }
    }

    var startsTurn: Bool { if case .user(_, _, _, let steered) = self { return !steered }; return false }
}

enum ThreadReducer {
    static func turnStart(_ items: [Item]) -> Int {
        for i in stride(from: items.count - 1, through: 0, by: -1) where items[i].startsTurn { return i + 1 }
        return 0
    }

    static func inTurn(_ items: [Item], _ match: (Item) -> Bool) -> Int? {
        for i in stride(from: items.count - 1, through: 0, by: -1) {
            if items[i].startsTurn { return nil }
            if match(items[i]) { return i }
        }
        return nil
    }

    static func startedTool(_ items: [Item], _ itemId: String) -> Int? {
        var earlier = false
        for i in items.indices.reversed() {
            if case .tool(let t) = items[i], t.itemId == itemId, !earlier || t.agent != nil { return i }
            if items[i].startsTurn { earlier = true }
        }
        return nil
    }

    static func markAsked(_ items: inout [Item], from: Int, _ approval: ApprovalItem) {
        guard let itemId = approval.itemId else { return }
        for i in items.indices where i >= from {
            if case .tool(var t) = items[i], t.itemId == itemId {
                t.asked = approval.asked
                items[i] = .tool(t)
            }
        }
    }

    static func apply(_ items: inout [Item], _ ev: JSON, seq: Int) {
        let key = "e\(seq)"
        switch ev["type"].text {
        case "user_message":
            let attachments = ev["attachments"].list.compactMap(Attachment.init)
            if let task = TaskMark(ev["task"]) {
                items.append(.taskReply(key: key, task: task, text: ev["text"].text, attachments: attachments))
                break
            }
            items.append(.user(key: key, text: ev["text"].text, attachments: attachments, steered: ev["steered"].bool ?? false))
        case "reasoning_delta", "reasoning":
            let streaming = ev["type"].text == "reasoning_delta"
            let itemId = ev["itemId"].text, text = ev["text"].text
            if let i = inTurn(items, { if case .reasoning(_, let id, _, _) = $0 { return id == itemId }; return false }),
               case .reasoning(let k, let id, let cur, _) = items[i] {
                items[i] = .reasoning(key: k, itemId: id, text: streaming ? cur + text : (text.isEmpty ? cur : text), streaming: streaming)
            } else if !text.isEmpty {
                items.append(.reasoning(key: key, itemId: itemId, text: text, streaming: streaming))
            }
        case "assistant_delta", "assistant_message":
            if let task = TaskMark(ev["task"]) {
                items.append(.taskResult(key: key, task: task, text: ev["text"].text))
                break
            }
            let delta = ev["type"].text == "assistant_delta"
            let itemId = ev["itemId"].text, text = ev["text"].text
            if let i = inTurn(items, { if case .assistant(_, let id, _, _) = $0 { return id == itemId }; return false }),
               case .assistant(let k, let id, let cur, let streaming) = items[i] {
                items[i] = delta ? .assistant(key: k, itemId: id, text: cur + text, streaming: streaming) : .assistant(key: k, itemId: id, text: text, streaming: false)
            } else {
                items.append(.assistant(key: key, itemId: itemId, text: text, streaming: delta))
            }
        case "tool_started":
            var tool = ToolItem(key: key, itemId: ev["itemId"].text, toolKind: ev["kind"].text, title: ev["title"].text, detail: ev["detail"].text, state: .running)
            tool.agent = ev["agent"].string
            tool.parent = ev["parent"].string
            if tool.agent != nil, let i = items.firstIndex(where: { if case .tool(let t) = $0 { return t.agent != nil && t.itemId == tool.itemId }; return false }),
               case .tool(let old) = items[i] {
                tool.key = old.key
                if tool.detail.isEmpty { tool.detail = old.detail }
                items[i] = .tool(tool)
                return
            }
            let from = turnStart(items)
            for i in stride(from: items.count - 1, through: from, by: -1) {
                if case .approval(let a) = items[i], a.itemId == tool.itemId {
                    tool.asked = a.asked
                    break
                }
            }
            items.append(.tool(tool))
        case "tool_completed":
            let itemId = ev["itemId"].text
            guard let i = startedTool(items, itemId), case .tool(var t) = items[i] else { break }
            t.state = ev["ok"].bool == true ? .ok : .failed
            t.output = ev["output"].string
            t.clipped = ev["clipped"].bool ?? false
            t.doneSeq = seq
            if let ms = ev["ms"].double { t.ms = ms }
            items[i] = .tool(t)
        case "artifact":
            guard let reference = ArtifactReference(ev["artifact"]) else { break }
            let pending = ev["userEdit"].string.map { _ in seq }
            if let index = items.firstIndex(where: {
                if case .artifact(_, let current, _) = $0 {
                    return current.id == reference.id && current.sessionId == reference.sessionId
                }
                return false
            }), case .artifact(let originalKey, let previous, let pendingEdit) = items[index] {
                if reference.revision > previous.revision {
                    items[index] = .artifact(key: originalKey, reference: reference, pendingEdit: pending ?? pendingEdit)
                }
            } else {
                items.append(.artifact(key: key, reference: reference, pendingEdit: pending))
            }
        case "artifact_edits_sent":
            guard let number = ev["through"].double, let through = Int(exactly: number) else { break }
            for i in items.indices {
                if case .artifact(let key, let reference, let pending?) = items[i], pending <= through {
                    items[i] = .artifact(key: key, reference: reference, pendingEdit: nil)
                }
            }
        case "file_change":
            let files = ev["files"].list.compactMap(ChangedFile.init)
            if !files.isEmpty { items.append(.diff(key: key, files: files)) }
        case "approval_request":
            var a = ApprovalItem(key: key, requestId: ev["requestId"].text, approvalKind: ev["kind"].text, title: ev["title"].text, detail: ev["detail"].text)
            a.itemId = ev["itemId"].string
            a.questions = ev["questions"].list.compactMap(ApprovalQuestion.init)
            a.askedAt = ev["at"].double
            let from = turnStart(items)
            items.append(.approval(a))
            markAsked(&items, from: from, a)
        case "approval_resolved":
            let from = turnStart(items)
            var resolved: ApprovalItem?
            for i in items.indices where i >= from {
                if case .approval(var a) = items[i], a.requestId == ev["requestId"].text {
                    a.decision = Decision(rawValue: ev["decision"].text) ?? .deny
                    a.sending = false
                    a.answeredAt = ev["at"].double
                    a.answers = ev["answers"].object?.compactMapValues(\.string) ?? [:]
                    items[i] = .approval(a)
                    resolved = a
                }
            }
            if let resolved { markAsked(&items, from: from, resolved) }
        case "turn_started":
            items.append(.turn(key: key, start: ev["at"].double, end: nil, status: "running"))
        case "turn_completed":
            let status = ev["status"].text
            let open = items.lastIndex(where: { if case .turn = $0 { return true }; return false })
            var goesOn = Set<String>()
            if status == "completed" {
                for it in items { if case .tool(let t) = it, t.agent != nil, t.state == .running { goesOn.insert(t.itemId) } }
            }
            for i in items.indices {
                switch items[i] {
                case .turn(let k, let start, _, _) where i == open:
                    items[i] = .turn(key: k, start: start, end: ev["at"].double, status: status)
                case .assistant(let k, let id, let text, true):
                    items[i] = .assistant(key: k, itemId: id, text: text, streaming: false)
                case .reasoning(let k, let id, let text, true):
                    items[i] = .reasoning(key: k, itemId: id, text: text, streaming: false)
                case .tool(var t) where t.state == .running && !goesOn.contains(t.itemId) && !(t.parent.map { goesOn.contains($0) } ?? false):
                    t.state = .failed
                    if t.asked == .waiting { t.asked = .unanswered }
                    items[i] = .tool(t)
                case .approval(var a) where a.decision == nil:
                    a.unanswered = true
                    items[i] = .approval(a)
                default: break
                }
            }
        case "error":
            let message = ev["message"].text
            if case .error(_, let last)? = items.last, last == message { return }
            items.append(.error(key: key, message: message))
        case "note":
            items.append(.note(key: key, text: ev["text"].text))
        case "connector_request":
            items.append(.connector(ConnectorItem(key: key, requestId: ev["requestId"].text, service: ev["service"].text, reason: ev["reason"].text)))
        case "connector_resolved":
            for i in items.indices {
                if case .connector(var c) = items[i], c.requestId == ev["requestId"].text {
                    c.outcome = ConnectorItem.Outcome(rawValue: ev["outcome"].text) ?? .skipped
                    items[i] = .connector(c)
                }
            }
        case "queued":
            items.append(.queued(key: key, reason: ev["reason"].text))
        default:
            break
        }
    }

    static func deciding(_ items: [Item], requestId: String) -> [Item] {
        items.map {
            if case .approval(var a) = $0, a.requestId == requestId { a.sending = true; return .approval(a) }
            return $0
        }
    }

    static func releaseApprovals(_ items: [Item]) -> [Item] {
        items.map {
            if case .approval(var a) = $0, a.sending { a.sending = false; return .approval(a) }
            return $0
        }
    }
}

struct ThreadState: Equatable, Sendable {
    private(set) var next: Int?
    private(set) var start = 0
    private(set) var following = false
    private(set) var log: [JSON] = []
    private(set) var boards = BoardHistory()
    private var early: [Int: JSON] = [:]
    var items: [Item] = []

    static func == (a: ThreadState, b: ThreadState) -> Bool {
        a.start == b.start && a.next == b.next && a.following == b.following && a.items == b.items && a.boards == b.boards
    }

    mutating func history(_ events: [JSON], start: Int = 0) {
        self.start = start >= 0 && start <= Int.max - events.count ? start : 0
        items = []
        log = []
        boards = BoardHistory()
        next = self.start
        for ev in events { append(ev) }
        catchUp()
    }

    mutating func extend(_ events: [JSON], since: Int) {
        guard let next, since <= next else { return }
        for ev in events.dropFirst(next - since) { append(ev) }
        catchUp()
    }

    mutating func prepend(_ events: [JSON], start: Int) {
        guard next != nil, start >= 0, start + events.count == self.start else { return }
        let wasFollowing = following
        let waiting = early
        early = [:]
        history(events + log, start: start)
        early = waiting
        following = wasFollowing
    }

    mutating func pause() {
        following = false
        early = [:]
    }

    mutating func event(_ ev: JSON, seq: Int) {
        guard following, let n = next else { early[seq] = ev; return }
        if seq == n { append(ev) } else if seq > n { early[seq] = ev; following = false }
    }

    private mutating func catchUp() {
        while let n = next, let ev = early[n] { append(ev) }
        early = [:]
        following = true
    }

    private mutating func append(_ ev: JSON) {
        guard let seq = next else { return }
        ThreadReducer.apply(&items, ev, seq: seq)
        boards.record(ev)
        log.append(ev)
        next = seq + 1
        switch ev["type"].string {
        case "assistant_message": dropPieces("assistant_delta", ev["itemId"])
        case "reasoning" where !ev["text"].text.isEmpty: dropPieces("reasoning_delta", ev["itemId"])
        default: break
        }
    }

    private mutating func dropPieces(_ type: String, _ itemId: JSON) {
        var i = log.count - 2
        while i > 0, log[i]["type"].string == type, log[i]["itemId"] == itemId {
            let before = log[i - 1]
            guard before["type"].string == type, before["itemId"] == itemId else { return }
            log[i] = .null
            i -= 1
        }
    }
}
