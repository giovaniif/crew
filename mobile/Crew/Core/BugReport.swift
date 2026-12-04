import Foundation

enum BugReport {
    /// Same routing as the web reporter, including a renamed Fixer.
    static func recipient(in agents: [AgentInfo]) -> AgentInfo? {
        let named = agents.filter { $0.handle.lowercased() == "fixer" ||
            $0.name.trimmingCharacters(in: .whitespacesAndNewlines).lowercased() == "fixer" }
        if let mate = named.first(where: { $0.host == "local" }) ?? named.first { return mate }
        let described = agents.filter {
            "\($0.about) \($0.instructions)".range(of: "bug[- ]?(report|fix)", options: [.regularExpression, .caseInsensitive]) != nil
        }
        return described.first(where: { $0.host == "local" }) ?? described.first
    }

    static func message(note: String, page: String, at: Date) -> String {
        var sections = ["Bug report from the Crew app."]
        let text = note.trimmingCharacters(in: .whitespacesAndNewlines)
        if !text.isEmpty { sections.append(text) }
        sections.append("Page: \(page)\nPlatform: iOS\nSent: \(at.ISO8601Format())")
        return sections.joined(separator: "\n\n")
    }
}
