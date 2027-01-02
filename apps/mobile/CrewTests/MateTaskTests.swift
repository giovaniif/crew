import XCTest
@testable import Crew

@MainActor
final class MateTaskTests: XCTestCase {
    private func task(_ id: String, _ more: [String: JSON] = [:]) -> JSON {
        let fields: [String: JSON] = ["id": .string(id), "title": .string(id), "agent": "homelab", "task": [:], "status": "idle", "createdAt": 1, "updatedAt": 1]
        return .object(fields.merging(more) { $1 })
    }

    private func pending(_ origin: JSON = nil) -> JSON { [["id": "q", "text": "x", "origin": origin]] }

    private func connected(_ sessions: [JSON], mate: JSON = ["id": "homelab", "name": "Homelab", "chat": "chat"], hosts: JSON = []) -> (Yard, FakeTransport) {
        let t = FakeTransport()
        let yard = Yard(host: URL(string: "https://yard.test")!, transport: t)
        yard.start()
        let chat: JSON = ["id": "chat", "agent": "homelab", "status": "idle", "lastTurn": "completed", "turnEndedAt": 1, "seenAt": 1]
        t.say(["op": "snapshot", "sessions": .array([chat] + sessions), "agents": [mate], "hosts": hosts])
        return (yard, t)
    }

    private func open(_ yard: Yard) -> [String] { yard.openTasks(yard.agents[0]).map { "\($0.id) \($0.state)" } }

    func testOpenTasksSayWhatTheyWaitForThoseThatNeedYouFirst() {
        let (yard, _) = connected([
            task("line", ["pending": pending()]), task("run", ["status": "running"]), task("ask", ["status": "needs_approval"]),
            task("limit", ["claudeResumeAt": 9]), task("done"), task("old", ["status": "running", "archived": true]),
            task("other", ["agent": "reviewer", "status": "running"]), task("plain", ["task": nil, "status": "running"]),
        ])
        XCTAssertEqual(open(yard), ["ask approval", "run working", "limit limit", "line line"])
    }

    func testAnAlertStaysOutUntilItNeedsYou() {
        let alert: JSON = ["kind": "slack", "watched": true]
        let (yard, t) = connected([
            task("alert", ["status": "running", "answering": [alert]]), task("later", ["pending": pending(alert)]),
            task("both", ["status": "running", "answering": [alert, ["kind": "slack"]]]),
        ])
        XCTAssertEqual(open(yard), ["both working"])
        t.say(["op": "session", "session": task("alert", ["status": "needs_approval", "answering": [alert]])])
        XCTAssertEqual(open(yard), ["alert approval", "both working"])
    }

    func testARemoteMateFindsItsTasksAndTheyLeaveTheSessionsList() {
        let (yard, _) = connected([task("dev~t", ["host": "dev", "status": "running"]), task("t", ["status": "running"])],
                                  mate: ["id": "dev~homelab", "name": "Homelab", "host": "dev"], hosts: [["id": "dev", "name": "Dev", "status": "connected"]])
        XCTAssertEqual(open(yard), ["dev~t working"])
        XCTAssertEqual(yard.sessions["dev~t"].flatMap { yard.agentOf($0) }?.id, "dev~homelab")
        XCTAssertFalse(yard.sessionTabSessions.contains { $0.id == "dev~t" })
    }

    func testTheHomeRowSaysWhatTheMateWorksOn() {
        func entry(_ tasks: JSON...) -> MateEntry { connected(tasks).0.mateEntries(now: 2)[0] }
        XCTAssertEqual(entry().line, "Idle")
        XCTAssertEqual(entry(task("Fix the login", ["status": "running"])).line, "Working on Fix the login")
        XCTAssertEqual(entry(task("Fix the login", ["status": "running"])).mood, .working)
        XCTAssertEqual(entry(task("a", ["status": "running"]), task("b", ["pending": pending()])).line, "Working on 2 tasks")
        let asking = entry(task("Deploy", ["status": "needs_approval"]))
        XCTAssertEqual(asking.line, "Needs approval · Deploy")
        XCTAssertTrue(asking.needsYou)
    }

    func testATasksApprovalIsNamedBeforeTheMatesOwnCall() throws {
        let (yard, _) = connected([task("Deploy", ["status": "needs_approval"])])
        let chat = try XCTUnwrap(SessionMeta(["id": "chat", "needsYou": ["message": "Pick a plan", "at": 1]]))
        func text(_ tasks: [OpenTask]) -> String { AgentStatus(yard.agents[0], chat: chat, tasks: tasks, now: 2, offline: nil).text }
        XCTAssertEqual(text(yard.openTasks(yard.agents[0])), "Needs approval · Deploy")
        XCTAssertEqual(text([]), "Needs you · Pick a plan")
    }

    func testTheSameServiceIsAskedForOnce() throws {
        func wants(_ service: String) -> JSON { ["needsConnector": [["requestId": .string("r-\(service)"), "service": .string(service), "reason": "Read the ticket"]]] }
        let (yard, _) = connected([task("a", wants("Linear").object!), task("b", wants("linear").object!), task("c", wants("Sentry").object!)])
        let tasks = yard.openTasks(yard.agents[0])
        XCTAssertEqual(OpenTask.connectors(tasks, chat: nil).map(\.id), ["r-Linear", "r-Sentry"])
        XCTAssertEqual(OpenTask.connectors(tasks, chat: nil).first?.item.reason, "Read the ticket")
        let chat = try XCTUnwrap(SessionMeta(["id": "chat", "needsConnector": [["requestId": "r", "service": "Linear"]]]))
        XCTAssertEqual(OpenTask.connectors(tasks, chat: chat).map(\.id), ["r-Sentry"])
    }

    func testASlackTaskIsNamedByItsTopic() throws {
        let slack = try XCTUnwrap(SessionMeta(["id": "s", "title": "#ops · thread · *Disk* is full", "slackPlace": "T/C/1.1"]))
        XCTAssertEqual(slack.taskTitle, "Disk is full")
        let plain = try XCTUnwrap(SessionMeta(["id": "s", "title": "Fix · thread · x"]))
        XCTAssertEqual(plain.taskTitle, "Fix · thread · x")
    }

    func testResultsAndRepliesKeepTheirTaskAndLeaveTheTurnAlone() {
        let mark: JSON = ["id": "t", "title": "Fix the login", "quote": "Can you fix the login?", "failed": true]
        var state = ThreadState()
        state.history([
            ["type": "user_message", "text": "Hi"], ["type": "turn_started", "at": 1],
            ["type": "assistant_message", "itemId": "a", "text": "Hello"], ["type": "turn_completed", "status": "completed", "at": 2],
            ["type": "assistant_message", "itemId": "task-1", "text": "I couldn't finish this.", "task": mark],
            ["type": "user_message", "text": "Try again", "steered": true, "task": mark],
        ])
        guard state.items.count == 5, case .taskResult(_, let task, let text) = state.items[3], case .taskReply(_, _, let said, _) = state.items[4] else {
            return XCTFail("\(state.items)")
        }
        XCTAssertEqual(task.about, "Can you fix the login?")
        XCTAssertTrue(task.failed)
        XCTAssertEqual(text, "I couldn't finish this.")
        XCTAssertEqual(said, "Try again")
        XCTAssertEqual(VoiceRules.cue(state.items)?.cue.text, "Hello", "voice reads the chat's own answer")
    }

    func testAnApprovalIsAnsweredFromTheChat() throws {
        let asks: [String: JSON] = ["status": "needs_approval", "waiting": [["requestId": "r1", "kind": "command", "title": "make deploy"]]]
        let (yard, t) = connected([task("ask", asks)])
        XCTAssertEqual(yard.openTasks(yard.agents[0]).first?.session.waiting.first?.title, "make deploy")
        yard.answerTask("ask", requestId: "r1", decision: .allow)
        yard.answerTask("ask", requestId: "r1", decision: .deny)
        let sent = t.sent.filter { $0["op"] == "session.approve" }
        XCTAssertEqual(sent.count, 1, "one tap, one answer")
        XCTAssertEqual(sent.first?["sessionId"], "ask")
        XCTAssertEqual(sent.first?["decision"], "allow")
        XCTAssertTrue(yard.answered.contains(Yard.answerKey("ask", "r1")))
        t.say(["op": "error", "for": "session.approve", "message": "no"])
        XCTAssertTrue(yard.answered.isEmpty, "a refused answer can be sent again")
    }

    func testAReplyGoesToItsTaskOnceAndSaysWhenItFails() async throws {
        let (yard, t) = connected([task("t")])
        let mark = try XCTUnwrap(TaskMark(["id": "t", "title": "Fix the login"]))
        let first = TaskReply(mark).trying("Try again", [])
        async let refused = yard.replyToTask(first, text: "Try again", attachments: [])
        try await Task.sleep(for: .milliseconds(20))
        let sent = try XCTUnwrap(t.sent.last)
        XCTAssertEqual(sent["op"], "task.reply")
        XCTAssertEqual(sent["sessionId"], "t")
        XCTAssertEqual(sent["message"], .string(first.messageId))
        t.say(["op": "error", "message": "no such task", "ref": sent["ref"]])
        let problem = await refused
        XCTAssertEqual(problem, "no such task")

        let again = first.failed("no such task").trying("Try again", [])
        XCTAssertEqual(again.messageId, first.messageId, "the host drops a reply it already took")
        XCTAssertNotEqual(again.trying("Something else", []).messageId, first.messageId)
        async let taken = yard.replyToTask(again, text: "Try again", attachments: [])
        try await Task.sleep(for: .milliseconds(20))
        t.say(["op": "session.took", "sessionId": "t", "ref": t.sent.last!["ref"]])
        let none = await taken
        XCTAssertNil(none)
    }
}
