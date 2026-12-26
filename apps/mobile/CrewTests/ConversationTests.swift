import XCTest
@testable import Crew

final class MemoryCache: YardCache, @unchecked Sendable {
    var saved: [String: JSON] = [:]
    func read(_ name: String) -> JSON? { saved[name] }
    func write(_ name: String, _ value: JSON) { saved[name] = value }
    func clear() { saved = [:] }
}

@MainActor
final class ConversationTests: XCTestCase {
    private let url = URL(string: "https://yard.test")!
    private let home: JSON = [
        "op": "snapshot", "light": ["archived": 2], "hostName": "box",
        "sessions": [["id": "s1", "title": "Fix the build", "status": "idle", "updatedAt": 5], ["id": "s2", "title": "Docs", "updatedAt": 3]]
    ]

    private func connected(cache: YardCache? = nil) -> (Yard, FakeTransport) {
        let t = FakeTransport()
        let yard = Yard(host: url, transport: t, cache: cache)
        yard.start()
        t.say(home)
        return (yard, t)
    }

    private func said(_ text: String) -> JSON { ["type": "user_message", "text": .string(text)] }
    private func opens(_ t: FakeTransport, _ id: String) -> [JSON] { t.sent.filter { $0["op"] == "session.open" && $0["sessionId"] == .string(id) } }

    func testALightHostSendsOnlyWhatIsMissing() throws {
        let (yard, t) = connected()
        yard.view("s1")
        let first = try XCTUnwrap(opens(t, "s1").last)
        XCTAssertEqual(first["brief"], true)
        XCTAssertEqual(first["follow"], true)
        XCTAssertTrue(first["since"].isNull)
        t.say(["op": "history", "sessionId": "s1", "epoch": "e1", "startSeq": 10, "events": [said("one"), said("two")]])
        XCTAssertEqual(yard.threads["s1"]?.next, 12)

        yard.leave("s1")
        XCTAssertEqual(t.sent.last?["op"], "session.unfollow")
        yard.open("s1")
        XCTAssertEqual(opens(t, "s1").last?["since"].int, 12)
        XCTAssertEqual(opens(t, "s1").last?["epoch"], "e1")
        XCTAssertEqual(yard.items("s1").count, 2, "what was read stays on screen")
        t.say(["op": "history", "sessionId": "s1", "epoch": "e1", "startSeq": 10, "since": 12, "events": [said("three")]])
        XCTAssertEqual(yard.items("s1").count, 3)
        t.say(["op": "event", "sessionId": "s1", "seq": 13, "event": said("four")])
        XCTAssertEqual(yard.items("s1").count, 4)
    }

    func testAMissedEventAsksAgainOnce() {
        let (yard, t) = connected()
        yard.view("s1")
        t.say(["op": "history", "sessionId": "s1", "epoch": "e1", "startSeq": 0, "events": [said("one")]])
        let before = opens(t, "s1").count
        t.say(["op": "event", "sessionId": "s1", "seq": 3, "event": said("four")])
        t.say(["op": "event", "sessionId": "s1", "seq": 4, "event": said("five")])
        XCTAssertEqual(opens(t, "s1").count, before + 1)
        t.say(["op": "history", "sessionId": "s1", "epoch": "e1", "startSeq": 0, "since": 1, "events": [said("two"), said("three")]])
        XCTAssertEqual(yard.threads["s1"]?.next, 5)
        XCTAssertEqual(yard.items("s1").count, 5)
    }

    func testARestartedHostReplacesTheConversation() {
        let (yard, t) = connected()
        yard.view("s1")
        t.say(["op": "history", "sessionId": "s1", "epoch": "e1", "startSeq": 0, "events": [said("one"), said("two")]])
        t.say(["op": "history", "sessionId": "s1", "epoch": "e2", "startSeq": 0, "events": [said("new")]])
        XCTAssertEqual(yard.items("s1").count, 1)
    }

    func testEarlierMessagesAreAddedInFront() {
        let (yard, t) = connected()
        yard.view("s1")
        t.say(["op": "history", "sessionId": "s1", "epoch": "e1", "startSeq": 2, "events": [said("three")]])
        yard.loadEarlier("s1")
        XCTAssertEqual(t.sent.last?["before"].int, 2)
        XCTAssertEqual(yard.items("s1").count, 1)
        t.say(["op": "history", "sessionId": "s1", "epoch": "e1", "startSeq": 0, "before": 2, "events": [said("one"), said("two")]])
        XCTAssertEqual(yard.items("s1").map(\.id), ["e0", "e1", "e2"])
        XCTAssertFalse(yard.hasEarlier("s1"))
        t.say(["op": "event", "sessionId": "s1", "seq": 3, "event": said("four")])
        XCTAssertEqual(yard.items("s1").count, 4)
    }

    func testTheAppOpensFromWhatItSavedBeforeItConnects() {
        let cache = MemoryCache()
        let (yard, t) = connected(cache: cache)
        yard.view("s1")
        t.say(["op": "history", "sessionId": "s1", "epoch": "e1", "startSeq": 4, "events": [said("one")]])
        t.say(["op": "session", "session": ["id": "s1", "title": "Renamed", "updatedAt": 9]])
        yard.saveNow()

        let later = FakeTransport()
        let again = Yard(host: url, transport: later, cache: cache)
        again.start()
        XCTAssertTrue(again.ready)
        XCTAssertFalse(again.met)
        XCTAssertEqual(again.link, .connecting)
        XCTAssertEqual(again.sessions["s1"]?.title, "Renamed")
        again.view("s1")
        XCTAssertEqual(again.items("s1").count, 1)
        XCTAssertTrue(later.sent.isEmpty)
        later.say(home)
        XCTAssertEqual(opens(later, "s1").last?["since"].int, 5)
    }

    func testAnAlertNeverFiresForSavedSessions() {
        let cache = MemoryCache()
        cache.saved["home"] = ["op": "snapshot", "sessions": [["id": "s1", "status": "running"]]]
        let t = FakeTransport()
        let yard = Yard(host: url, transport: t, cache: cache)
        var alerts = 0
        yard.onAttention = { _ in alerts += 1 }
        yard.start()
        t.say(["op": "snapshot", "sessions": [["id": "s1", "status": "idle", "turnEndedAt": 9]]])
        XCTAssertEqual(alerts, 0)
    }

    func testASentMessageShowsAtOnceAndLeavesWhenTheHostHasIt() {
        let (yard, t) = connected()
        yard.view("s1")
        t.say(["op": "history", "sessionId": "s1", "epoch": "e1", "startSeq": 0, "events": [said("again")]])
        yard.sendMessage("s1", text: "again")
        XCTAssertEqual(yard.conversation("s1").outgoing.map(\.text), ["again"])
        t.say(["op": "event", "sessionId": "s1", "seq": 1, "event": said("again")])
        XCTAssertTrue(yard.conversation("s1").outgoing.isEmpty)
        yard.sendMessage("s1", text: "next")
        t.say(["op": "session", "session": ["id": "s1", "status": "running", "pending": [["id": "q1", "text": "next"]]]])
        XCTAssertTrue(yard.conversation("s1").outgoing.isEmpty, "the queue shows it now")
    }

    func testMessagesWrittenOfflineAreSentOnReconnect() {
        let (yard, t) = connected()
        yard.view("s1")
        t.say(["op": "history", "sessionId": "s1", "epoch": "e1", "startSeq": 0, "events": []])
        t.onClosed?("gone")
        t.sent = []
        yard.sendMessage("s1", text: "hello")
        XCTAssertTrue(t.sent.isEmpty)
        XCTAssertEqual(yard.conversation("s1").outgoing.first?.state, .waiting)
        t.say(home)
        XCTAssertEqual(t.sent.filter { $0["op"] == "session.send" }.map { $0["text"].text }, ["hello"])
    }

    func testAMessageLostWithTheConnectionCanBeSentAgain() throws {
        let (yard, t) = connected()
        yard.view("s1")
        t.say(["op": "history", "sessionId": "s1", "epoch": "e1", "startSeq": 0, "events": []])
        yard.sendMessage("s1", text: "lost")
        yard.sendMessage("s1", text: "kept")
        t.onClosed?("gone")
        t.say(home)
        t.say(["op": "history", "sessionId": "s1", "epoch": "e1", "startSeq": 0, "since": 0, "events": [said("kept")]])
        let failed = try XCTUnwrap(yard.conversation("s1").outgoing.first)
        XCTAssertEqual(yard.conversation("s1").outgoing.map(\.text), ["lost"])
        XCTAssertEqual(failed.state, .failed)
        yard.retry("s1", failed)
        XCTAssertEqual(t.sent.last?["text"], "lost")
    }

    func testAConfirmedMessageIsNeverCalledUnsent() throws {
        let (yard, t) = connected()
        yard.view("s1")
        t.say(["op": "history", "sessionId": "s1", "epoch": "e1", "startSeq": 0, "events": [said("one"), ["type": "assistant_delta", "text": "x"], ["type": "assistant_delta", "text": "y"]]])
        yard.sendMessage("s1", text: "two")
        let ref = try XCTUnwrap(t.sent.last?["ref"])
        XCTAssertEqual(t.sent.last?["message"], ref)
        t.say(["op": "session.took", "ref": ref])
        XCTAssertEqual(yard.conversation("s1").outgoing.map(\.state), [.taken])
        t.onClosed?("gone")
        t.say(home)
        t.say(["op": "history", "sessionId": "s1", "epoch": "e2", "startSeq": 0, "events": [said("one"), said("zero\n\ntwo")]])
        XCTAssertTrue(yard.conversation("s1").outgoing.isEmpty)
    }

    func testARestartedHostStillRecognisesWhatArrived() {
        let (yard, t) = connected()
        yard.view("s1")
        t.say(["op": "history", "sessionId": "s1", "epoch": "e1", "startSeq": 0, "events": [said("yes"), ["type": "assistant_delta"], ["type": "assistant_delta"], ["type": "assistant_delta"]]])
        yard.sendMessage("s1", text: "yes")
        yard.sendMessage("s1", text: "never got there")
        t.onClosed?("gone")
        t.say(home)
        t.say(["op": "history", "sessionId": "s1", "epoch": "e2", "startSeq": 0, "events": [said("yes"), said("yes")]])
        XCTAssertEqual(yard.conversation("s1").outgoing.map(\.text), ["never got there"])
        XCTAssertEqual(yard.conversation("s1").outgoing.map(\.state), [.failed])
    }

    func testAnOldMessageOutsideTheNewPageDoesNotHideWhatArrived() {
        let (yard, t) = connected()
        yard.view("s1")
        t.say(["op": "history", "sessionId": "s1", "epoch": "e1", "startSeq": 0, "events": [said("yes"), said("a"), said("b")]])
        yard.sendMessage("s1", text: "yes")
        t.onClosed?("gone")
        t.say(home)
        t.say(["op": "history", "sessionId": "s1", "epoch": "e2", "startSeq": 2, "events": [said("b"), said("yes")]])
        XCTAssertTrue(yard.conversation("s1").outgoing.isEmpty)
    }

    func testAnAttachmentSentAloneIsRecognised() {
        let (yard, t) = connected()
        yard.view("s1")
        t.say(["op": "history", "sessionId": "s1", "epoch": "e1", "startSeq": 0, "events": []])
        let photo = { (id: String) in Attachment(["id": .string(id), "name": "x.png", "mime": "image/png"])! }
        yard.sendMessage("s1", text: "", attachments: [photo("a1")])
        yard.sendMessage("s1", text: "", attachments: [photo("a2")])
        t.say(["op": "event", "sessionId": "s1", "seq": 0, "event": ["type": "user_message", "text": "look", "attachments": [["id": "a1", "name": "x.png", "mime": "image/png"]]]])
        XCTAssertEqual(yard.conversation("s1").outgoing.map { $0.attachments.map(\.id) }, [["a2"]])
    }

    func testARemovedMessageStaysRemoved() throws {
        let cache = MemoryCache()
        let (yard, t) = connected(cache: cache)
        t.onClosed?("gone")
        yard.sendMessage("s2", text: "never mind")
        yard.saveNow()
        yard.discard("s2", try XCTUnwrap(yard.conversation("s2").outgoing.first))
        yard.saveNow()
        let again = Yard(host: url, transport: FakeTransport(), cache: cache)
        again.start()
        XCTAssertTrue(again.conversation("s2").outgoing.isEmpty)
    }

    func testLongHostAddressesDoNotShareAFolder() {
        let tail = String(repeating: "a", count: 230) + ".test"
        XCTAssertNotEqual(DiskCache.folders("https://one." + tail), DiskCache.folders("https://two." + tail))
        XCTAssertTrue(DiskCache.folders("https://one." + tail).allSatisfy { $0.count <= 200 })
    }

    func testAMessageQueuedBeforeADropIsNotOfferedAgain() {
        let (yard, t) = connected()
        yard.view("s1")
        t.say(["op": "history", "sessionId": "s1", "epoch": "e1", "startSeq": 0, "events": []])
        yard.sendMessage("s1", text: "later")
        t.onClosed?("gone")
        t.say(["op": "snapshot", "light": ["archived": 0], "sessions": [["id": "s1", "status": "running", "pending": [["id": "q", "text": "later"]]]]])
        XCTAssertTrue(yard.conversation("s1").outgoing.isEmpty)
    }

    func testARetryKeepsTheIdTheHostMayKnow() throws {
        let (yard, t) = connected()
        yard.sendMessage("s1", text: "go")
        let id = try XCTUnwrap(t.sent.last?["message"])
        t.say(["op": "error", "for": "session.send", "ref": id, "message": "no"])
        let failed = try XCTUnwrap(yard.conversation("s1").outgoing.first)
        XCTAssertEqual(failed.state, .failed)
        yard.retry("s1", failed)
        XCTAssertEqual(t.sent.last?["message"], id)
    }

    func testUnsentMessagesSurviveTheAppBeingClosed() {
        let cache = MemoryCache()
        let (yard, t) = connected(cache: cache)
        t.onClosed?("gone")
        yard.sendMessage("s2", text: "on my way", attachments: [Attachment(["id": "a1", "name": "x.png", "mime": "image/png"])!])
        yard.saveNow()
        let later = FakeTransport()
        let again = Yard(host: url, transport: later, cache: cache)
        again.start()
        XCTAssertEqual(again.conversation("s2").outgoing.first?.state, .waiting)
        later.say(home)
        let sent = later.sent.last { $0["op"] == "session.send" }
        XCTAssertEqual(sent?["text"], "on my way")
        XCTAssertEqual(sent?["attachments"], ["a1"])
    }

    func testAnApprovalLostWithTheConnectionCanBeAnsweredAgain() {
        let (yard, t) = connected()
        yard.view("s1")
        t.say(["op": "history", "sessionId": "s1", "epoch": "e1", "startSeq": 0, "events": [["type": "approval_request", "requestId": "r", "kind": "command", "title": "ls"]]])
        yard.approve("s1", requestId: "r", decision: .allow)
        t.onClosed?("gone")
        t.say(home)
        t.say(["op": "history", "sessionId": "s1", "epoch": "e1", "startSeq": 0, "since": 1, "events": []])
        t.sent = []
        yard.approve("s1", requestId: "r", decision: .allow)
        XCTAssertEqual(t.sent.map { $0["op"].text }, ["session.approve"])
    }

    func testTheSessionOnScreenStaysWhenItWasArchivedElsewhere() async throws {
        let (yard, t) = connected()
        yard.view("s1")
        t.onClosed?("gone")
        t.say(["op": "snapshot", "light": ["archived": 1], "sessions": [["id": "s2"]]])
        XCTAssertNotNil(yard.sessions["s1"])
        try await Task.sleep(for: .milliseconds(30))
        let ask = try XCTUnwrap(t.sent.last { $0["op"] == "session.archived" })
        t.say(["op": "session.archived", "ref": ask["ref"], "sessions": [["id": "s1", "archived": true]]])
        try await Task.sleep(for: .milliseconds(30))
        XCTAssertEqual(yard.sessions["s1"]?.archived, true)
    }

    func testAnOlderRemoteHostStillPagesBack() {
        let (yard, t) = connected()
        t.say(["op": "hosts", "hosts": [["id": "h", "name": "h", "status": "connected"]]])
        t.say(["op": "host.snapshot", "hostId": "h", "sessions": [["id": "h~a", "host": "h"]]])
        yard.view("h~a")
        t.say(["op": "history", "sessionId": "h~a", "startSeq": 4, "events": [said("late")]])
        yard.loadEarlier("h~a")
        XCTAssertEqual(opens(t, "h~a").last?["recentTurns"].int, 16)
    }

    func testStreamedPiecesAreGroupedWithoutLosingAny() async throws {
        let t = FakeTransport()
        let yard = Yard(host: url, transport: t, eventPause: .milliseconds(30))
        yard.start()
        t.say(home)
        yard.view("s1")
        t.say(["op": "history", "sessionId": "s1", "epoch": "e1", "startSeq": 0, "events": []])
        for (i, piece) in ["a", "b", "c"].enumerated() {
            t.say(["op": "event", "sessionId": "s1", "seq": .number(Double(i)), "event": ["type": "assistant_delta", "itemId": "m", "text": .string(piece)]])
        }
        guard case .assistant(_, _, "a", true)? = yard.items("s1").last else { return XCTFail("the first piece shows at once") }
        try await Task.sleep(for: .milliseconds(120))
        guard case .assistant(_, _, "abc", true)? = yard.items("s1").last else { return XCTFail("\(yard.items("s1"))") }
    }

    func testArchivedSessionsLoadWhenAsked() async throws {
        let (yard, t) = connected()
        XCTAssertEqual(yard.archivedCount, 2)
        async let load: Void = yard.loadArchived()
        try await Task.sleep(for: .milliseconds(30))
        let ref = try XCTUnwrap(t.sent.last?["ref"].string)
        XCTAssertEqual(t.sent.last?["op"], "session.archived")
        t.say(["op": "session.archived", "ref": .string(ref), "sessions": [["id": "old", "archived": true, "title": "Old"]]])
        await load
        XCTAssertEqual(yard.feed.archived.map(\.id), ["old"])
        XCTAssertEqual(yard.sessionTabSessions.map(\.id), ["s1", "s2"])
    }

    func testAnArchiveThatDidNotLoadCanBeAskedForAgain() async throws {
        let (yard, t) = connected()
        async let load: Void = yard.loadArchived()
        try await Task.sleep(for: .milliseconds(30))
        t.say(["op": "error", "for": "session.archived", "ref": t.sent.last?["ref"] ?? .null, "message": "busy"])
        await load
        XCTAssertTrue(yard.archivedFailed)
        XCTAssertFalse(yard.archivedLoaded)
    }

    func testAMatesOldLocalChatStaysAmongTheSessions() {
        let (yard, t) = connected()
        t.say(["op": "agents", "agents": [["id": "m1", "name": "Rev", "chat": "s2", "previous": ["s1"]]]])
        XCTAssertEqual(yard.sessionTabSessions.map(\.id), ["s1"])
    }

    func testAQuestionIsAnsweredWithWords() throws {
        let (yard, t) = connected()
        yard.view("s1")
        t.say(["op": "history", "sessionId": "s1", "epoch": "e1", "startSeq": 0, "events": [
            ["type": "approval_request", "requestId": "r", "kind": "question", "title": "Which?", "questions": [
                ["question": "Which?", "header": "Pick", "multiSelect": false, "options": [["label": "A"], ["label": "B"]]]
            ]]
        ]])
        guard case .approval(let card)? = yard.items("s1").last, let question = card.questions.first else { return XCTFail() }
        XCTAssertEqual(question.answer(picked: ["B"], own: ""), "B")
        XCTAssertEqual(question.answer(picked: ["B"], own: " neither "), "neither")
        yard.approve("s1", requestId: "r", decision: .allow, answers: ["Which?": "B"])
        XCTAssertEqual(t.sent.last?["answers"]["Which?"], "B")
    }
}

@MainActor
final class AlertTests: XCTestCase {
    func testOnlyWorthwhileRepliesAlert() {
        let t = FakeTransport()
        let yard = Yard(host: URL(string: "https://yard.test")!, transport: t)
        var alerts: [String] = []
        yard.onAttention = { alerts.append($0.id) }
        yard.start()
        t.say(["op": "snapshot", "sessions": [["id": "quick", "status": "idle"], ["id": "mine", "status": "idle"], ["id": "job", "status": "running", "automation": "a"]]])
        func run(_ id: String, then status: String = "idle", lastTurn: String = "completed", automation: JSON = .null) {
            t.say(["op": "session", "session": ["id": .string(id), "status": "running", "automation": automation]])
            t.say(["op": "session", "session": ["id": .string(id), "status": .string(status), "lastTurn": .string(lastTurn), "automation": automation]])
        }
        run("quick")
        XCTAssertEqual(alerts, [])
        yard.sendMessage("mine", text: "go")
        run("mine")
        run("job", automation: "a")
        XCTAssertEqual(alerts, ["mine"])
        run("job", lastTurn: "failed", automation: "a")
        run("quick", then: "needs_approval")
        XCTAssertEqual(alerts, ["mine", "job", "quick"])
    }

    func testARemoteHostIsQuietWhenTheAppMeetsIt() {
        let cache = MemoryCache()
        cache.saved["home"] = ["op": "snapshot", "hosts": [["id": "h"]], "sessions": [["id": "h~a", "host": "h", "status": "running"]]]
        let t = FakeTransport()
        let yard = Yard(host: URL(string: "https://yard.test")!, transport: t, cache: cache)
        var alerts = 0
        yard.onAttention = { _ in alerts += 1 }
        yard.start()
        t.say(["op": "snapshot", "hosts": [["id": "h"]], "sessions": []])
        func say(_ status: JSON) { t.say(["op": "host.snapshot", "hostId": "h", "sessions": [["id": "h~a", "status": status]]]) }
        say("idle")
        XCTAssertEqual(alerts, 0)
        say("needs_approval")
        XCTAssertEqual(alerts, 1)
    }

    func testAlertsNameWhatHappened() throws {
        func label(_ fields: [String: JSON]) throws -> String? {
            AlertText.label(try XCTUnwrap(SessionMeta(.object(fields.merging(["id": "s"]) { a, _ in a }))))
        }
        XCTAssertEqual(try label(["status": "needs_approval", "waiting": [["kind": "command"]]]), "Wants to run a command")
        XCTAssertEqual(try label(["status": "needs_approval", "waiting": [["kind": "question"]]]), "Has a question")
        XCTAssertEqual(try label(["status": "idle", "lastTurn": "completed"]), "Reply ready")
        XCTAssertNil(try label(["status": "idle", "lastTurn": "interrupted"]))
    }

    func testAlertButtonsBecomeActions() {
        XCTAssertEqual(AlertAction(identifier: "reply", text: " ok ", request: nil, seal: nil), .reply("ok"))
        XCTAssertNil(AlertAction(identifier: "reply", text: "  ", request: nil, seal: nil))
        XCTAssertEqual(AlertAction(identifier: "allow", text: nil, request: "r1", seal: "x"), .decide(.allow, request: "r1", seal: "x"))
        XCTAssertNil(AlertAction(identifier: "deny", text: nil, request: "r1", seal: nil))
    }

    func testAReplyFromAnAlertWaitsForTheHostToTakeIt() async throws {
        let t = FakeTransport()
        let yard = Yard(host: URL(string: "https://yard.test")!, transport: t)
        yard.start()
        t.say(["op": "snapshot", "sessions": [["id": "s1"]]])
        async let refusal = yard.reply(to: "s1", text: "yes")
        try await Task.sleep(for: .milliseconds(30))
        t.say(["op": "session.took", "ref": t.sent.last?["ref"] ?? .null])
        let sent = await refusal
        XCTAssertNil(sent)
        async let decision = yard.decide("s1", requestId: "r", seal: "x", .allow)
        try await Task.sleep(for: .milliseconds(30))
        t.say(["op": "error", "for": "session.approve", "message": "no such request", "ref": t.sent.last?["ref"] ?? .null])
        let refused = await decision
        XCTAssertEqual(refused, AlertRefusal(text: "no such request"))
    }
}
