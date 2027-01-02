import XCTest
@testable import Crew

@MainActor
final class PresenceTests: XCTestCase {
    private func yard(_ patience: Duration = .milliseconds(200)) -> (Yard, FakeTransport) {
        let t = FakeTransport()
        let yard = Yard(host: URL(string: "https://yard.test")!, transport: t, patience: patience)
        yard.start()
        return (yard, t)
    }

    private let chat: JSON = ["id": "chat", "agent": "homelab", "status": "idle", "lastTurn": "completed", "turnEndedAt": 200, "seenAt": 0]

    private func snapshot(_ sessions: JSON...) -> JSON {
        ["op": "snapshot", "sessions": .array(sessions), "agents": [["id": "homelab", "name": "Homelab", "chat": "chat"]]]
    }

    func testAReloadThatConnectsInTimeNeverSaysOffline() async throws {
        let (yard, t) = yard()
        XCTAssertNil(yard.away)
        t.onClosed?("The connection dropped.")
        XCTAssertEqual(yard.link, .offline("The connection dropped."))
        XCTAssertNil(yard.away)
        t.say(snapshot())
        try await Task.sleep(for: .milliseconds(400))
        XCTAssertNil(yard.away)
    }

    func testALostHostIsReportedUntilItIsBackAndNotOnEveryRetry() async throws {
        let (yard, t) = yard()
        t.say(snapshot())
        t.onClosed?("The connection dropped.")
        try await Task.sleep(for: .milliseconds(400))
        XCTAssertEqual(yard.away, "The connection dropped.")
        yard.refresh()
        XCTAssertEqual(yard.link, .connecting)
        XCTAssertEqual(yard.away, "The connection dropped.", "trying again is not being back")
        t.say(snapshot())
        XCTAssertNil(yard.away)
    }

    func testASocketThatDiesInTheBackgroundIsNotReportedOnReturn() async throws {
        let (yard, t) = yard()
        t.say(snapshot())
        yard.sleep()
        t.onClosed?("The connection dropped.")
        try await Task.sleep(for: .milliseconds(400))
        XCTAssertNil(yard.away)
        yard.wake()
        XCTAssertNil(yard.away, "the wait starts when the app is back")
        try await Task.sleep(for: .milliseconds(400))
        XCTAssertNotNil(yard.away)
    }

    func testReadingAnAnswerIsToldToTheHostOnce() {
        let (yard, t) = yard()
        t.say(snapshot(chat))
        XCTAssertEqual(yard.mateEntries().first?.state, .answered)
        yard.see("chat", arriving: true)
        yard.see("chat", arriving: false)
        let told = t.sent.filter { $0["op"] == "session.seen" }
        XCTAssertEqual(told.count, 1)
        XCTAssertEqual(told.first?["turnEndedAt"], 200)
        XCTAssertEqual(yard.mateEntries().first?.state, .idle)
    }

    func testAnAnswerReadOnAnotherDeviceIsReadHere() {
        let (yard, t) = yard()
        t.say(snapshot(chat))
        t.say(["op": "session", "session": .object(chat.object!.merging(["seenAt": 200]) { $1 })])
        XCTAssertEqual(yard.mateEntries().first?.state, .idle)
    }

    func testMarkedUnreadStaysUntilTheChatIsOpenedAgain() {
        let (yard, t) = yard()
        t.say(snapshot(.object(chat.object!.merging(["seenAt": 200, "unread": true]) { $1 })))
        yard.see("chat", arriving: false)
        XCTAssertEqual(yard.mateEntries().first?.state, .unread)
        yard.see("chat", arriving: true)
        XCTAssertEqual(yard.mateEntries().first?.state, .idle)
    }

    func testAMatesCallIsAnsweredByLookingAtItsChat() {
        let (yard, t) = yard()
        t.say(snapshot(.object(chat.object!.merging(["needsYou": ["message": "Pick a plan", "at": 1]]) { $1 })))
        XCTAssertEqual(yard.mateEntries().first?.needsYou, true)
        yard.see("chat", arriving: true)
        XCTAssertEqual(t.sent.first { $0["op"] == "agent.seen" }?["agentId"], "homelab")
    }

    func testAHostOnAnOlderCrewIsNotAskedToRemember() {
        let (yard, t) = yard()
        var old = chat.object!
        old["seenAt"] = nil
        t.say(snapshot(.object(old)))
        yard.see("chat", arriving: true)
        XCTAssertFalse(t.sent.contains { $0["op"] == "session.seen" })
    }

    func testATaskOpensOnTopOfItsMatesChat() {
        let (yard, t) = yard()
        t.say(snapshot(chat, ["id": "task", "agent": "homelab", "task": [:]], ["id": "alone", "agent": "gone", "task": [:]]))
        let task = Place(opening: "task", from: yard.chatOfTask("task"))
        XCTAssertEqual(task.root, .session("chat"), "back leads to the chat")
        XCTAssertEqual(task.session, "task")
        let alone = Place(opening: "alone", from: yard.chatOfTask("alone"))
        XCTAssertEqual(alone.root, .session("alone"))
        XCTAssertTrue(alone.tasks.isEmpty)
        XCTAssertNil(yard.chatOfTask("chat"))
    }

    func testThePhoneGoesBackOneStepAtATime() async throws {
        let app = AppModel(arguments: ["-demo"])
        let yard = try XCTUnwrap(app.yard)
        let connected = expectation(description: "demo snapshot")
        yard.onConnected = { connected.fulfill() }
        await fulfillment(of: [connected], timeout: 5)
        app.selected = "t-install"
        XCTAssertEqual(app.steps, [.detail(.session("a2")), .task(TaskRoute(id: "t-install"))])
        app.steps.removeLast()
        XCTAssertEqual(app.selected, "a2")
        app.steps.removeLast()
        XCTAssertNil(app.selection)
        app.selection = .slack(team: "T01", channel: "C01")
        app.slackPath.append(.thread(team: "T01", channel: "C01", ts: "1"))
        app.steps.removeLast()
        XCTAssertEqual(app.steps, [.detail(.slack(team: "T01", channel: "C01"))])
    }
}
