import XCTest
@testable import Switchyard

@MainActor
final class HomeFeedTests: XCTestCase {
    func testFeedIncludesEachKindWithoutDuplicatingAgentChatsOrAutomationRuns() {
        let transport = FakeTransport()
        let yard = Yard(host: URL(string: "https://yard.test")!, transport: transport)
        yard.start()
        transport.say([
            "op": "snapshot",
            "sessions": [
                ["id": "s1", "title": "Session", "updatedAt": 6_000, "status": "needs_approval"],
                ["id": "old", "title": "Archived", "archived": true],
                ["id": "a1", "title": "Agent chat", "updatedAt": 5_000],
                ["id": "r1", "title": "Automation run", "automation": "run1"]
            ],
            "agents": [
                ["id": "reviewer", "name": "Reviewer", "chat": "a1"],
                ["id": "idle", "name": "Idle"]
            ],
            "slack": ["me": ["step": "ready", "userId": "UME"]],
            "slackInbox": [
                ["team": "T", "id": "C", "kind": "channel", "name": "#ios",
                 "lastTs": "7.0", "unread": 2, "mentions": 1, "favorite": true, "preview": "Thanks!"],
                ["team": "T", "id": "D", "name": "Ana", "lastTs": "4.0", "unread": 1]
            ]
        ])

        let feed = yard.homeFeed.sorted(by: FeedItem.mostRecentFirst)
        XCTAssertEqual(feed.map(\.title), ["#ios", "Session", "Reviewer", "Ana", "Idle"])
        XCTAssertEqual(feed.map(\.filter), [.slack, .sessions, .agents, .slack, .agents])
        XCTAssertEqual(feed.filter(\.needsAttention).map(\.title), ["#ios", "Session"])
        XCTAssertEqual(feed.filter(\.pinned).map(\.title), ["#ios"])
        XCTAssertEqual(feed[2].id, .session("a1"))
        XCTAssertEqual(feed[4].id, .agent("idle"))
        XCTAssertTrue(yard.homeSessions.contains { $0.id == "old" })
    }

    func testRecentProjectsGroupWorktreesAndRecoverOldSavedPaths() {
        let repo = "/home/me/www/switchyard"
        let worktree = "/home/me/.yard/wt/switchyard/yard-first"
        let transport = FakeTransport()
        let yard = Yard(host: URL(string: "https://yard.test")!, transport: transport)
        yard.start()
        transport.say([
            "op": "snapshot",
            "sessions": [
                ["id": "first", "repo": .string(repo), "cwd": .string(worktree), "updatedAt": 3],
                ["id": "second", "repo": .string(repo), "cwd": "/home/me/.yard/wt/switchyard/yard-second", "updatedAt": 2],
                ["id": "old", "cwd": "/home/me/.yard/wt/switchyard/yard-old", "updatedAt": 4],
                ["id": "notes", "cwd": "/home/me/notes", "updatedAt": 1]
            ]
        ])

        let recent = yard.recentProjects(host: "local")
        XCTAssertEqual(recent.map(\.name), ["switchyard", "notes"])
        XCTAssertEqual(recent.map(\.sessionCount), [2, 1])
        XCTAssertTrue(recent[0].isRepository)
        XCTAssertEqual(yard.projectPath(for: worktree, host: "local"), repo)
        XCTAssertNil(yard.projectPath(for: "/home/me/.yard/wt/switchyard/missing", host: "local"))
        XCTAssertEqual(yard.sessions["old"]?.projectName, "switchyard")
    }
}
