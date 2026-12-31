import Foundation

struct DemoTasks {
    static let chat = "a2"

    let now: Double

    private func at(_ minutes: Double) -> JSON { .number(now - minutes * 60_000) }

    static func mark(_ task: JSON, _ more: [String: JSON] = [:]) -> JSON {
        let fields: [String: JSON] = ["id": task["id"], "title": task["title"], "quote": task["task"]["ask"]]
        return .object(fields.merging(more) { $1 })
    }

    private func task(_ id: String, _ title: String, _ status: String, _ started: Double, _ more: [String: JSON] = [:]) -> JSON {
        let fields: [String: JSON] = [
            "id": .string(id), "title": .string(title), "engine": "codex", "model": "gpt-5.6", "effort": "medium",
            "status": .string(status), "cwd": "/home/you/.yard/agents/docs", "host": "local", "permission": "acceptEdits",
            "account": "default", "agent": "docs", "task": ["ask": .string(title)], "pending": [],
            "createdAt": at(started), "updatedAt": at(1),
        ]
        return .object(fields.merging(more) { $1 })
    }

    private var asking: JSON {
        ["requestId": "t-notes-ask", "kind": "command", "title": "gh release edit v0.39.0 --notes-file NOTES.md",
         "detail": "Replaces the notes of release v0.39.0", "at": at(2)]
    }

    var sessions: [JSON] {
        [
            task("t-changelog", "Update the changelog", "idle", 30, ["lastTurn": "completed"]),
            task("t-faq", "Translate the FAQ", "idle", 28, ["lastTurn": "failed"]),
            task("t-install", "Rewrite the install guide", "running", 9),
            task("t-notes", "Publish the release notes", "needs_approval", 8, ["waiting": [asking]]),
            task("t-links", "Check every link in the docs", "idle", 7, ["pending": [["id": "q-links", "text": "Check every link in the docs"]]]),
            task("t-shots", "Add screenshots to the README", "idle", 6, ["pending": [["id": "q-shots", "text": "Add screenshots to the README"]]]),
        ]
    }

    var histories: [String: [JSON]] {
        let done = task("t-changelog", "Update the changelog", "idle", 30)
        let failed = task("t-faq", "Translate the FAQ", "idle", 28)
        return [
            Self.chat: [
                ["type": "user_message", "text": "Rewrite the install guide and publish the release notes.", "at": at(9)],
                ["type": "turn_started", "at": at(9)],
                ["type": "assistant_message", "itemId": "docs-1", "text": "On it. I started a task for each."],
                ["type": "turn_completed", "status": "completed", "at": at(8)],
                ["type": "assistant_message", "itemId": "docs-2", "text": "I couldn't finish this: the FAQ page moved. Where is it now?",
                 "task": Self.mark(failed, ["failed": true])],
                ["type": "assistant_message", "itemId": "docs-3", "text": "The changelog covers **0.39.0** now, grouped by what people notice.",
                 "task": Self.mark(done)],
            ],
            "t-install": [
                ["type": "user_message", "text": "Rewrite the install guide", "at": at(9)],
                ["type": "turn_started", "at": at(9)],
                ["type": "tool_started", "itemId": "guide-read", "kind": "read", "title": "Read docs/INSTALL.md"],
                ["type": "tool_completed", "itemId": "guide-read", "ok": true],
            ],
            "t-notes": [
                ["type": "user_message", "text": "Publish the release notes", "at": at(8)],
                ["type": "turn_started", "at": at(8)],
                .object(["type": "approval_request"].merging(asking.object ?? [:]) { $1 }),
            ],
        ]
    }
}
