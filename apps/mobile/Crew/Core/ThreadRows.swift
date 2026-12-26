import Foundation

enum ThreadRow: Identifiable {
    case item(Item)
    case tools(key: String, nodes: [ToolNode])
    case activity(key: String, entries: [ThreadActivity])

    var id: String {
        switch self {
        case .item(let it): it.id
        case .tools(let key, _): "tools-\(key)"
        case .activity(let key, _): "activity-\(key)"
        }
    }

    static func build(_ items: [Item], compactWork: Bool = false, keepTiming: Bool = false) -> [ThreadRow] {
        var children: [String: [ToolItem]] = [:]
        var agents = Set<String>()
        for it in items { if case .tool(let t) = it, t.agent != nil { agents.insert(t.itemId) } }
        for it in items {
            if case .tool(let t) = it, let p = t.parent, agents.contains(p) { children[p, default: []].append(t) }
        }
        func node(_ t: ToolItem) -> ToolNode { ToolNode(tool: t, children: (children[t.itemId] ?? []).map(node)) }

        var rows: [ThreadRow] = []
        var run: [ToolNode] = []
        var footer: Item?
        func flush() {
            if let first = run.first { rows.append(.tools(key: first.tool.key, nodes: run)) }
            run = []
        }
        func close() {
            flush()
            if let f = footer { rows.append(.item(f)) }
            footer = nil
        }
        for it in items {
            switch it {
            case .tool(let t):
                if let p = t.parent, agents.contains(p) { continue }
                run.append(node(t))
            case .turn(_, _, _, let status):
                close()
                if status != "running" { footer = it }
            default:
                if it.startsTurn { close() } else { flush() }
                rows.append(.item(it))
            }
        }
        close()
        return compactWork ? collapseActivity(rows, keepTiming: keepTiming) : rows
    }

    private static func collapseActivity(_ rows: [ThreadRow], keepTiming: Bool) -> [ThreadRow] {
        var result: [ThreadRow] = []
        var activity: [ThreadActivity] = []
        func flush() {
            if let first = activity.first { result.append(.activity(key: first.id, entries: activity)) }
            activity.removeAll(keepingCapacity: true)
        }
        for row in rows {
            switch row {
            case .tools(_, let nodes):
                activity.append(contentsOf: nodes.map(ThreadActivity.tool))
            case .item(.reasoning(let key, _, let text, let streaming)):
                activity.append(.thought(key: key, text: text, streaming: streaming))
            case .item(.diff(let key, let files)):
                activity.append(.diff(key: key, files: files))
            case .item(.turn(_, _, _, let status)):
                flush()
                if keepTiming || status == "failed" || status == "interrupted" { result.append(row) }
            case .item(.user):
                flush()
                result.append(row)
            default:
                result.append(row)
            }
        }
        flush()
        return result
    }
}

struct ToolNode: Identifiable {
    let tool: ToolItem
    let children: [ToolNode]
    var id: String { tool.key }
    var failed: Bool { tool.state == .failed || children.contains(where: \.failed) }
}

enum ThreadActivity: Identifiable {
    case tool(ToolNode)
    case thought(key: String, text: String, streaming: Bool)
    case diff(key: String, files: [ChangedFile])

    var failed: Bool {
        if case .tool(let node) = self { return node.failed }
        return false
    }

    var title: String {
        switch self {
        case .thought(_, _, let streaming): return streaming ? "Thinking" : "Thought"
        case .diff(_, let files): return files.count == 1 ? "1 file changed" : "\(files.count) files changed"
        case .tool(let node):
            let name = node.tool.title.trimmingCharacters(in: .whitespacesAndNewlines)
            let action = name.isEmpty ? node.tool.toolKind.capitalized : name
            return node.failed ? "\(action) · failed" : action
        }
    }

    var symbol: String {
        if failed { return "exclamationmark.triangle.fill" }
        switch self {
        case .thought: return "sparkles"
        case .diff: return "pencil.line"
        case .tool(let node):
            switch node.tool.toolKind {
            case "read": return "doc.text"
            case "search": return "magnifyingglass"
            case "command": return "terminal"
            case "edit", "write": return "pencil.line"
            default: return "wrench.and.screwdriver"
            }
        }
    }

    var id: String {
        switch self {
        case .tool(let node): node.id
        case .thought(let key, _, _), .diff(let key, _): key
        }
    }
}
